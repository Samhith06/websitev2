import 'server-only';
import type { PoolClient } from 'pg';
import { one, tx } from '@/lib/db';
import { trapOrder } from '@/lib/fairness';
import {
  LIMITS, STEP_TILES, maxSteps, stepMultiplier, capPayout, validTraps, type StepGame,
} from '@/lib/games';
import { InsufficientCoins, apply } from './coins';
import { ROUNDS_PER_MINUTE, roundsInLastMinute, tooManyRounds } from './limits';
import { label, livePair, type Round } from './play';
import { limitsFor } from './settings';

/**
 * Mines and Chicken Run, one decision at a time.
 *
 * The stake comes out when the round opens and everything owed goes back in one
 * movement when it ends. The traps are rebuilt from the seeds on each request
 * and only sent to the browser once the round is over, so the response never
 * holds an answer the player has not earned.
 */

export type StepView = {
  game: StepGame;
  phase: 'idle' | 'playing' | 'won' | 'lost';
  bet: number;
  traps: number;
  /** Tiles taken, in order. On a loss the last one is the trap. */
  picks: number[];
  multiplier: number;
  /** What cashing out now pays, or what the finished round paid. */
  payout: number;
  /** Every trap on the board, and only once the round has ended. */
  reveal: number[] | null;
  balance: number;
  nonce: number;
  /** The history row, on the response that ended the round. */
  settled: Round | null;
};

export type StepRefusal = { ok: false; error: string; detail: string; retryAfter?: number };

type Row = {
  id: string;
  seed_pair_id: string;
  nonce: number;
  bet: number;
  traps: number;
  picks: number[];
  payout: number | null;
  settled_at: Date | null;
};

type Seeds = { server_seed: string; server_seed_hash: string; client_seed: string };

const ROW = 'id::text, seed_pair_id::text, nonce, bet, traps, picks, payout, settled_at';

const refuse = (error: string, detail: string): StepRefusal => ({ ok: false, error, detail });

async function balanceOf(client: PoolClient, userId: number): Promise<number> {
  const { rows } = await client.query<{ balance: number }>(
    'SELECT balance FROM coin_balances WHERE user_id = $1',
    [userId],
  );
  return rows[0]?.balance ?? 0;
}

async function seedsFor(client: PoolClient, pairId: string): Promise<Seeds> {
  const { rows } = await client.query<Seeds>(
    'SELECT server_seed, server_seed_hash, client_seed FROM seed_pairs WHERE id = $1',
    [pairId],
  );
  return rows[0];
}

const trapsOf = (game: StepGame, row: Row, seeds: Seeds) =>
  trapOrder(seeds.server_seed, seeds.client_seed, row.nonce, game).slice(0, row.traps);

async function view(
  client: PoolClient,
  userId: number,
  game: StepGame,
  row: Row,
  settled: Round | null = null,
): Promise<StepView> {
  const over = row.settled_at !== null;
  const reveal = over ? trapsOf(game, row, await seedsFor(client, row.seed_pair_id)) : null;
  const hit = reveal !== null && reveal.includes(row.picks[row.picks.length - 1]);
  const multiplier = hit ? 0 : stepMultiplier(game, row.traps, row.picks.length);

  return {
    game,
    phase: !over ? 'playing' : hit ? 'lost' : 'won',
    bet: row.bet,
    traps: row.traps,
    picks: row.picks,
    multiplier,
    payout: over ? (row.payout ?? 0) : row.picks.length ? capPayout(row.bet, multiplier) : 0,
    reveal,
    balance: await balanceOf(client, userId),
    nonce: row.nonce,
    settled,
  };
}

/* -------------------------------------------------------------------------- */

export async function openStep(input: {
  userId: number;
  game: StepGame;
  bet: number;
  traps: number;
  idempotencyKey: string;
}): Promise<StepView | StepRefusal> {
  const { userId, game, bet, traps } = input;

  if (!Number.isInteger(bet)) return refuse('invalid-request', 'Bet must be a whole number of coins.');
  if (!validTraps(game, traps)) {
    return refuse('invalid-request', game === 'mines' ? 'Pick between 1 and 24 mines.' : 'Unknown difficulty.');
  }
  const limits = await limitsFor(game, LIMITS);
  if (bet < limits.minBet) return refuse('bet-below-minimum', `Minimum bet is ${limits.minBet} MC.`);
  if (bet > limits.maxBet) return refuse('bet-above-maximum', `Maximum bet is ${limits.maxBet} MC.`);

  try {
    return await tx<StepView | StepRefusal>(async (client) => {
      const pair = await livePair(client, userId, true);

      const { rows: replay } = await client.query<Row>(
        `SELECT ${ROW} FROM step_rounds WHERE user_id = $1 AND idempotency_key = $2`,
        [userId, input.idempotencyKey],
      );
      if (replay[0]) return view(client, userId, game, replay[0]);

      const { rows: open } = await client.query<Row>(
        `SELECT ${ROW} FROM step_rounds WHERE user_id = $1 AND game = $2 AND settled_at IS NULL`,
        [userId, game],
      );
      if (open[0]) return refuse('round-open', 'You already have a round open. Finish that one first.');

      if ((await roundsInLastMinute(client, userId)) >= ROUNDS_PER_MINUTE) return tooManyRounds();
      if (bet > (await balanceOf(client, userId))) {
        return refuse('insufficient-coins', 'Not enough coins for that bet.');
      }

      const { rows: created } = await client.query<Row>(
        `INSERT INTO step_rounds (user_id, game, seed_pair_id, nonce, bet, traps, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING ${ROW}`,
        [userId, game, pair.id, pair.nonce, bet, traps, input.idempotencyKey],
      );
      await client.query('UPDATE seed_pairs SET nonce = nonce + 1 WHERE id = $1', [pair.id]);
      await apply(client, {
        userId,
        delta: -bet,
        kind: 'game',
        reason: `${label(game)} — stake`,
        refType: 'step_round',
        refId: created[0].id,
      });
      return view(client, userId, game, created[0]);
    });
  } catch (error) {
    if (error instanceof InsufficientCoins) {
      return refuse('insufficient-coins', 'Not enough coins for that bet.');
    }
    throw error;
  }
}

/**
 * Take one tile.
 *
 * `at` is how many tiles the browser believes are already taken. A second tap
 * on the same button, or a retried request, arrives with a stale count and
 * gets the current round back instead of an extra step nobody asked for.
 */
export async function takeStep(input: {
  userId: number;
  game: StepGame;
  at: number;
  tile?: number;
}): Promise<StepView | StepRefusal> {
  const { userId, game } = input;
  return tx<StepView | StepRefusal>(async (client) => {
    const row = await lockOpen(client, userId, game);
    if (!row) return refuse('no-round', 'There is no round open. Place a bet to start one.');
    if (input.at !== row.picks.length) return view(client, userId, game, row);

    // The chicken has no choice of lane: it is always the next one.
    const tile = game === 'chicken' ? row.picks.length : Number(input.tile);
    if (!Number.isInteger(tile) || tile < 0 || tile >= STEP_TILES[game]) {
      return refuse('invalid-request', 'That tile is not on the board.');
    }
    if (row.picks.includes(tile)) return view(client, userId, game, row);

    row.picks = [...row.picks, tile];
    const hit = trapsOf(game, row, await seedsFor(client, row.seed_pair_id)).includes(tile);
    if (hit) return finish(client, userId, game, row, 0);

    // Nothing left to win: every safe tile is taken, or the payout is at the
    // per-round cap and going on could only lose it. Cashed out for them.
    const payout = capPayout(row.bet, stepMultiplier(game, row.traps, row.picks.length));
    if (row.picks.length === maxSteps(game, row.traps) || payout >= LIMITS.maxWinPerRound) {
      return finish(client, userId, game, row, payout);
    }

    await client.query('UPDATE step_rounds SET picks = $2 WHERE id = $1', [
      row.id, JSON.stringify(row.picks),
    ]);
    return view(client, userId, game, row);
  });
}

export async function cashOut(userId: number, game: StepGame): Promise<StepView | StepRefusal> {
  return tx<StepView | StepRefusal>(async (client) => {
    const row = await lockOpen(client, userId, game);
    if (!row) return refuse('no-round', 'That round has already finished.');
    if (row.picks.length === 0) {
      return refuse('invalid-request', 'Take at least one step before cashing out.');
    }
    const payout = capPayout(row.bet, stepMultiplier(game, row.traps, row.picks.length));
    return finish(client, userId, game, row, payout);
  });
}

/** The open round, or the last one played so a reload shows how it ended. */
export async function currentStep(userId: number, game: StepGame): Promise<StepView | null> {
  const row = await one<Row>(
    `SELECT ${ROW} FROM step_rounds WHERE user_id = $1 AND game = $2 AND settled_at IS NULL`,
    [userId, game],
  );
  return row ? tx((client) => view(client, userId, game, row)) : null;
}

/* -------------------------------------------------------------------------- */

async function lockOpen(client: PoolClient, userId: number, game: StepGame): Promise<Row | null> {
  const { rows } = await client.query<Row>(
    `SELECT ${ROW} FROM step_rounds
      WHERE user_id = $1 AND game = $2 AND settled_at IS NULL FOR UPDATE`,
    [userId, game],
  );
  return rows[0] ?? null;
}

/** Pay it, close it, and write the history row every other game writes. */
async function finish(
  client: PoolClient,
  userId: number,
  game: StepGame,
  row: Row,
  payout: number,
): Promise<StepView> {
  const seeds = await seedsFor(client, row.seed_pair_id);
  const traps = trapsOf(game, row, seeds);
  const multiplier = payout > 0 ? stepMultiplier(game, row.traps, row.picks.length) : 0;

  if (payout > 0) {
    await apply(client, {
      userId,
      delta: payout,
      kind: 'game',
      reason: `${label(game)} — win`,
      refType: 'step_round',
      refId: row.id,
      multiplier,
    });
  }
  const { rows: closed } = await client.query<Row>(
    `UPDATE step_rounds SET picks = $2, payout = $3, settled_at = now()
      WHERE id = $1 RETURNING ${ROW}`,
    [row.id, JSON.stringify(row.picks), payout],
  );
  const { rows: logged } = await client.query<{ id: string; created_at: Date; outcome: unknown }>(
    `INSERT INTO game_rounds
       (user_id, game, seed_pair_id, nonce, bet, multiplier, payout, outcome, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id::text, created_at, outcome`,
    [
      userId, game, row.seed_pair_id, row.nonce, row.bet, multiplier, payout,
      JSON.stringify({ traps, picks: row.picks }), `step-${row.id}`,
    ],
  );

  return view(client, userId, game, closed[0], {
    id: logged[0].id,
    game,
    bet: row.bet,
    multiplier,
    payout,
    nonce: row.nonce,
    serverSeedHash: seeds.server_seed_hash,
    clientSeed: seeds.client_seed,
    outcome: logged[0].outcome,
    createdAt: logged[0].created_at.toISOString(),
  });
}
