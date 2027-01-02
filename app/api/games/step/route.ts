import { NextResponse } from 'next/server';
import { STEP_GAMES, type StepGame } from '@/lib/games';
import { requireUser } from '@/lib/player';
import { gamesAvailable, settingsFor } from '@/lib/store/profile';
import { gameIsPlayable } from '@/lib/store/settings';
import {
  cashOut, currentStep, openStep, takeStep, type StepRefusal, type StepView,
} from '@/lib/store/step-games';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const isStepGame = (game: unknown): game is StepGame => STEP_GAMES.includes(game as StepGame);

/** The round left open on this game, if there is one. */
export async function GET(request: Request) {
  const gate = await requireUser();
  if (!gate.ok) return NextResponse.json(gate.refusal, { status: gate.status });
  const game = new URL(request.url).searchParams.get('game');
  if (!isStepGame(game)) return bad('Unknown game.');
  return NextResponse.json({ round: await currentStep(gate.user.id, game) });
}

/** Mines and Chicken Run: open a round, take a tile, or cash out. */
export async function POST(request: Request) {
  const gate = await requireUser();
  if (!gate.ok) return NextResponse.json(gate.refusal, { status: gate.status });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return bad('Malformed body.');
  }
  const { game, op } = body;
  const userId = gate.user.id;
  if (!isStepGame(game)) return bad('Unknown game.');

  // Only a new round is refused when a game is off or a player has excluded
  // themselves. One already staked can always be finished.
  if (op === 'open') {
    if (!(await gameIsPlayable(game)) || !gamesAvailable(await settingsFor(userId))) {
      return NextResponse.json(
        { ok: false, error: 'game-unavailable', detail: 'This game is switched off right now. Nothing has been staked.' },
        { status: 503 },
      );
    }
    const idempotencyKey = String(body.idempotencyKey ?? '');
    if (!idempotencyKey) return bad('Missing idempotency key.');
    return respond(
      await openStep({ userId, game, bet: Number(body.bet), traps: Number(body.traps), idempotencyKey }),
    );
  }
  if (op === 'step') {
    return respond(await takeStep({ userId, game, at: Number(body.at), tile: Number(body.tile) }));
  }
  if (op === 'cashout') return respond(await cashOut(userId, game));
  return bad('Unknown operation.');
}

function respond(result: StepView | StepRefusal) {
  if (!('ok' in result)) return NextResponse.json(result);
  if (result.error === 'rate-limited') {
    return NextResponse.json(result, {
      status: 429,
      headers: { 'Retry-After': String(result.retryAfter ?? 30) },
    });
  }
  return NextResponse.json(result, { status: 400 });
}

function bad(detail: string) {
  return NextResponse.json({ ok: false, error: 'invalid-request', detail }, { status: 400 });
}
