import { captureClaim, enabled as publicClaims } from '@/lib/discord-claims';
import { captureTestClaim } from '@/lib/discord-rehearsal';
import { NextResponse } from 'next/server';
import { hasDatabase, write } from '@/lib/db';
import {
  findVerificationCode, parseBan, parseChatMessage, parseLivestreamStatus, parseSubscription,
  verifySignature,
} from '@/lib/kick';
import {
  applyChatBadges, freezeUser, redeemVerificationCode, refreshKickUsername, setSubState, unfreezeUser,
  userIdByKickId,
} from '@/lib/store/accounts';
import { openWindow, streamWentLive, streamWentOffline } from '@/lib/store/presence';
import { parseHuntCommand } from '@/lib/hunt-commands';
import { canUseAddCommand, parseAddCommand } from '@/lib/add-command';
import { canUseMarblesCommand, MARBLES_PRIZE, marblesSignUpReply, parseMarblesCommand } from '@/lib/marbles-command';
import { grantFromChat } from '@/lib/store/chat-grants';
import { sendChat } from '@/lib/store/kick-bot';
import { submitGuess, submitRequest } from '@/lib/store/hunts';
import { liveCard, submitBingoRequest } from '@/lib/store/bingo';
import { liveGame, submitKothRequest } from '@/lib/store/koth';
import { liveRaid, submitRaidRequest } from '@/lib/store/raid';
import { liveBattle, submitBattleRequest } from '@/lib/store/battle';
import { liveTourney, submitTourneyRequest } from '@/lib/store/tourney';
import { countChatMessage } from '@/lib/store/chat-board';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The one endpoint Kick talks to.
 *
 * Three rules, in order of how much damage getting them wrong would do:
 *
 *   1. **Verify the signature first.** An unsigned request could carry any
 *      viewer's verification code and hand their account to whoever sent it.
 *      A delivery that cannot be verified is refused and nothing is read from
 *      it — not even to log.
 *
 *   2. **De-duplicate on message id.** Kick retries. A retried chat message
 *      must not open a second window or pay a second time.
 *
 *   3. **Answer fast.** Kick expects a prompt 200. The work here is a handful
 *      of indexed statements; when it grows past that it moves to a queue and
 *      this becomes an enqueue.
 */
export async function POST(request: Request) {
  const raw = await request.text();

  const signature = await verifySignature(request.headers, raw);
  if (!signature.ok) {
    // 'no-key' is our problem, not the sender's, so it gets a 503 — Kick will
    // retry it, and a 401 would make it give up on a delivery that was fine.
    const status = signature.reason === 'no-key' ? 503 : 401;
    console.warn(`[kick] refused a delivery: ${signature.reason} — ${signature.detail}`);
    return NextResponse.json({ ok: false, error: signature.reason }, { status });
  }

  if (!hasDatabase()) {
    // Nothing can be recorded, so tell Kick to retry rather than swallowing it.
    return NextResponse.json({ ok: false, error: 'no-database' }, { status: 503 });
  }

  const messageId = request.headers.get('kick-event-message-id') ?? '';
  const eventType = request.headers.get('kick-event-type') ?? 'unknown';

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: 'malformed' }, { status: 400 });
  }

  // The insert is the de-duplication: a repeat conflicts and returns nothing.
  const first = await write<{ message_id: string }>(
    `INSERT INTO kick_events (message_id, event_type) VALUES ($1, $2)
     ON CONFLICT (message_id) DO NOTHING
     RETURNING message_id`,
    [messageId, eventType],
  );
  if (messageId && first.length === 0) {
    return NextResponse.json({ ok: true, duplicate: true });
  }

  try {
    await handle(eventType, payload, messageId);
  } catch (error) {
    console.error(`[kick] ${eventType} failed`, error);
    // Let Kick retry, and drop the de-dupe row so the retry is not swallowed.
    if (messageId) {
      await write('DELETE FROM kick_events WHERE message_id = $1', [messageId]).catch(() => {});
    }
    return NextResponse.json({ ok: false, error: 'handler-failed' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

async function handle(eventType: string, payload: unknown, messageId: string): Promise<void> {
  switch (eventType) {
    case 'chat.message.sent':
      return onChatMessage(payload, messageId);
    case 'livestream.status.updated':
      return onStreamStatus(payload);
    case 'channel.subscription.new':
    case 'channel.subscription.renewal':
    case 'channel.subscription.gifts':
      return onSubscription(payload);
    case 'moderation.banned':
      return onBanned(payload);
    default:
      console.log(`[kick] ignoring ${eventType}`);
  }
}

/**
 * A chat message does one of two things: it links an account, or it opens a
 * presence window for one that is already linked. It never does both — a
 * message carrying a code is the linking message, and earning starts at the
 * next one.
 */
async function onChatMessage(payload: unknown, messageId: string): Promise<void> {
  const message = parseChatMessage(payload);
  if (!message) {
    console.warn('[kick] chat.message.sent did not match a shape we recognise');
    return;
  }

  if (message.content.trim().toLowerCase() === '!claim') {
    if (publicClaims()) await captureClaim(payload);
    else await captureTestClaim(payload).catch(() => console.warn('[discord] rehearsal failed'));
  }

  await onHuntCommand(message);
  await onAddCommand(message, messageId);
  await onMarblesCommand(message, messageId);

  const code = findVerificationCode(message.content);
  if (code) {
    const outcome = await redeemVerificationCode({
      code,
      kickUserId: message.senderId,
      kickUsername: message.senderUsername,
    });
    if (outcome.ok) {
      console.log(`[kick] linked ${message.senderUsername} to user ${outcome.userId}`);
      await applyChatBadges(outcome.userId, message);
      return;
    }
    console.log(`[kick] code ${code} from ${message.senderUsername} refused: ${outcome.reason}`);
    return;
  }

  // Only a verified link can earn. An unlinked chatter is simply somebody the
  // site does not know yet, so there is nothing to open a window against.
  const userId = await userIdByKickId(message.senderId);
  if (!userId) return;

  await refreshKickUsername(message.senderId, message.senderUsername);
  await applyChatBadges(userId, message);
  await openWindow(userId, 'chat');
  await onChatPoint(userId, message);
}

/**
 * The weekly chat leaderboard. Like the hunt commands, a failure is logged
 * and swallowed: a retried delivery would reopen the window for nothing.
 */
async function onChatPoint(userId: number, message: { senderUsername: string; content: string }) {
  try {
    await countChatMessage(userId, message.content);
  } catch (error) {
    console.error(`[kick] chat point for ${message.senderUsername} failed`, error);
  }
}

/**
 * `!sr` and `!gtb` for the bonus hunt, and `!sr` for slot bingo, king of the
 * hill, the boss raid, the team battle and the slot tournament. Any chatter
 * can use them — a linked account is only needed to be paid.
 *
 * A failure here is logged and swallowed rather than thrown: the message still
 * has to open a presence window, and a thrown error would make Kick retry the
 * whole delivery for the sake of a slot suggestion.
 */
async function onHuntCommand(message: { senderId: string; senderUsername: string; content: string }) {
  const command = parseHuntCommand(message.content);
  if (!command) return;
  try {
    const sender = { kickUserId: message.senderId, kickUsername: message.senderUsername };
    const outcome =
      command.kind === 'guess'
        ? await submitGuess({ ...sender, amount: command.amount })
        : await onSlotRequest({ ...sender, query: command.slot });
    console.log(
      `[kick] ${command.kind} from ${message.senderUsername}: ${outcome.ok ? outcome.detail : `refused (${outcome.reason})`}`,
    );
  } catch (error) {
    console.error(`[kick] ${command.kind} from ${message.senderUsername} failed`, error);
  }
}

/**
 * `!add @name 500` — only the chatters on the allow-list in
 * `lib/add-command.ts` can use it; from anyone else it is ignored without a
 * word. Logged and swallowed on failure like the hunt commands, and the
 * message id makes a retried delivery a no-op rather than a second payment.
 */
async function onAddCommand(
  message: { senderUsername: string; content: string },
  messageId: string,
) {
  if (!canUseAddCommand(message.senderUsername)) return;
  const command = parseAddCommand(message.content);
  if (!command) {
    if (/^\s*!add\b/i.test(message.content)) {
      console.log(`[kick] !add from ${message.senderUsername} did not parse: ${message.content.slice(0, 80)}`);
    }
    return;
  }
  try {
    const outcome = await grantFromChat({
      giverUsername: message.senderUsername,
      targetUsername: command.username,
      amount: command.amount,
      command: '!add',
      messageId,
    });
    console.log(
      `[kick] !add from ${message.senderUsername}: ${outcome.ok ? outcome.detail : `refused (${outcome.reason}, ${command.username})`}`,
    );
  } catch (error) {
    console.error(`[kick] !add from ${message.senderUsername} failed`, error);
  }
}

/**
 * `!marbles @name` pays a marbles winner. Same rules as `!add`: an allow-list,
 * silence for everyone else, and one payment per message. A winner who has not
 * linked their Kick account is told in chat how to.
 */
async function onMarblesCommand(
  message: { senderUsername: string; content: string },
  messageId: string,
) {
  if (!canUseMarblesCommand(message.senderUsername)) return;
  const winner = parseMarblesCommand(message.content);
  if (!winner) return;
  try {
    const outcome = await grantFromChat({
      giverUsername: message.senderUsername,
      targetUsername: winner,
      amount: MARBLES_PRIZE,
      command: '!marbles',
      messageId,
    });
    console.log(
      `[kick] !marbles from ${message.senderUsername}: ${outcome.ok ? outcome.detail : `refused (${outcome.reason}, ${winner})`}`,
    );
    if (!outcome.ok && outcome.reason === 'not-linked') {
      await sendChat(marblesSignUpReply(winner));
    }
  } catch (error) {
    console.error(`[kick] !marbles from ${message.senderUsername} failed`, error);
  }
}

/**
 * Where `!sr` goes: to whichever of slot bingo, king of the hill, the boss
 * raid, the team battle or the slot tournament is running (at most one ever
 * is), else to the bonus hunt.
 */
async function onSlotRequest(input: { kickUserId: string; kickUsername: string; query: string }) {
  if (await liveTourney()) return submitTourneyRequest(input);
  if (await liveBattle()) return submitBattleRequest(input);
  if (await liveRaid()) return submitRaidRequest(input);
  if (await liveGame()) return submitKothRequest(input);
  if (await liveCard()) return submitBingoRequest(input);
  return submitRequest(input);
}

async function onStreamStatus(payload: unknown): Promise<void> {
  const status = parseLivestreamStatus(payload);
  if (!status) {
    console.warn('[kick] livestream.status.updated did not match a shape we recognise');
    return;
  }
  if (status.live) await streamWentLive(status.title);
  else await streamWentOffline();
}

async function onSubscription(payload: unknown): Promise<void> {
  const event = parseSubscription(payload);
  if (!event) return;

  for (const user of event.users) {
    const userId = await userIdByKickId(user.id);
    if (!userId) continue;
    await setSubState({
      userId,
      subActiveUntil: event.expiresAt ? new Date(event.expiresAt) : new Date(Date.now() + 30 * 86_400_000),
      source: 'webhook',
    });
  }
}

/** A chat ban freezes accrual for its duration. Coins already held are kept. */
async function onBanned(payload: unknown): Promise<void> {
  const ban = parseBan(payload);
  if (!ban) return;
  const userId = await userIdByKickId(ban.user.id);
  if (!userId) return;

  if (ban.expiresAt && new Date(ban.expiresAt).getTime() <= Date.now()) {
    await unfreezeUser(userId);
    return;
  }
  await freezeUser(userId, ban.reason, ban.expiresAt ? new Date(ban.expiresAt) : null);
  await write('DELETE FROM presence_windows WHERE user_id = $1', [userId]);
}
