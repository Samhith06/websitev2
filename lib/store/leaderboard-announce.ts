import 'server-only';
import { one, rows, write } from '@/lib/db';
import { ordinal, periodLabel, money } from '@/lib/format';
import { fetchRazedLeaderboard, toBoardRows } from '@/lib/razed';
import type { LeaderboardRow } from '@/lib/types';
import { fetchKickLiveStatus } from '@/lib/kick-api';
import { channel } from '@/lib/mock';
import { currentPeriod, prizeForRank, type StoredPeriod } from './periods';
import { streamWentLive } from './presence';

/**
 * Leaderboard updates for a Discord channel, through a webhook.
 *
 * After each Razed sync the top places are compared with the order last
 * announced, and one message lists every climb. The first look at a board only
 * records the order, so a deploy or a new month cannot flood the channel.
 *
 * The full standings go out twice: every day at 9pm UK time, and when Matty goes
 * live. Both are checked once a minute by the scheduler.
 *
 * Names are masked exactly as on the public board. With no webhook configured all
 * of this does nothing, and it never asks Razed.
 */

/** Places watched: the paid places, but at least this many. */
const MIN_TRACKED = 10;

const SITE_BOARD = 'https://mattyspins.com/leaderboard';
const ACCENT = 0x1f8bff;
const MEDALS = ['🥇', '🥈', '🥉'];

/** Real names are only ever used as keys, never written to a message. */
type Snapshot = { order: string[]; names: string[] };
type Ranked = LeaderboardRow & { key: string };

/** `Kime***` would turn bold in Discord, so its markdown is escaped. */
const md = (text: string) => text.replace(/[\\*_~`|>]/g, (c) => `\\${c}`);

function joinNames(names: string[]) {
  const bold = names.map((name) => `**${md(name)}**`);
  return bold.length <= 1
    ? bold.join('')
    : `${bold.slice(0, -1).join(', ')} and ${bold[bold.length - 1]}`;
}

export { ordinal };

const dollars = (amount: number) => money(Math.round(amount));

/** One line per player who climbed past someone, best new place first. */
export function overtakeLines(previous: Snapshot, after: Ranked[]): string[] {
  const before = previous.order;
  const oldRank = new Map(before.map((key, index) => [key, index]));
  const newRank = new Map(after.map((row, index) => [row.key, index]));
  const lines: string[] = [];

  after.forEach((row, index) => {
    const was = oldRank.get(row.key) ?? Infinity;
    if (index >= was) return;
    // Everyone who was ahead of them before and is behind them now.
    const passed = before.filter(
      (key, position) => position < was && (newRank.get(key) ?? Infinity) > index,
    );
    if (!passed.length) return;
    const names = passed.map((key) => previous.names[before.indexOf(key)] ?? 'someone');
    lines.push(
      `📈 **${md(row.maskedUsername)}** just passed ${joinNames(names)} and is now **${ordinal(row.rank)}** with ${dollars(row.wagered)} wagered.`,
    );
  });
  return lines;
}

/** Discord caps a message at 2000 characters. */
export function chunkLines(heading: string, lines: string[]): string[] {
  const chunks: string[] = [];
  let chunk = heading;
  for (const line of lines) {
    if (chunk.length + line.length + 1 > 1900) {
      chunks.push(chunk);
      chunk = '';
    }
    chunk += `${chunk ? '\n' : ''}${line}`;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

const unix = (date: Date) => Math.floor(date.getTime() / 1000);

/** The standings card. `<t:…>` shows each reader their own time zone. */
export function standingsMessage(
  label: string,
  endsAt: Date,
  top: LeaderboardRow[],
  now: Date,
  content?: string,
) {
  return {
    ...(content ? { content } : {}),
    embeds: [
      {
        title: `📊 Live Leaderboard — Top ${top.length}`,
        url: SITE_BOARD,
        color: ACCENT,
        description: `**${md(label)}** · updated <t:${unix(now)}:f> · ends <t:${unix(endsAt)}:R>`,
        fields: top.map((row) => ({
          name: `${MEDALS[row.rank - 1] ?? `#${row.rank}`} ${md(row.maskedUsername)}`,
          value: `${dollars(row.wagered)}${row.prize ? `\n🏆 ${money(row.prize)}` : ''}`,
          inline: true,
        })),
        footer: { text: 'MattySpins Leaderboard' },
        timestamp: now.toISOString(),
      },
    ],
  };
}

async function post(url: string, message: string | Record<string, unknown>) {
  const body = typeof message === 'string' ? { content: message } : message;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // Mentions off, so nothing in a message can ever ping anybody.
    body: JSON.stringify({ ...body, allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Discord webhook returned ${response.status}`);
}

async function readState<T>(key: string): Promise<T | null> {
  const row = await one<{ value: T }>('SELECT value FROM settings WHERE key = $1', [key]);
  return row?.value ?? null;
}

async function saveState(key: string, value: unknown) {
  await write(
    `INSERT INTO settings (key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, 'leaderboard-announce', now())
     ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}

/** Only a real Discord webhook, so a mistyped variable cannot send data elsewhere. */
function webhookUrl(): string | null {
  const url = process.env.DISCORD_LEADERBOARD_WEBHOOK_URL?.trim();
  return url && /^https:\/\/(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks\//.test(url) ? url : null;
}

/** 9pm where Matty is, summer and winter, which a fixed UTC hour would miss. */
const DAILY_HOUR_UK = 21;

const ukClock = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/London',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

export function ukTime(now: Date): { day: string; hour: number } {
  const part = Object.fromEntries(ukClock.formatToParts(now).map((p) => [p.type, p.value]));
  return { day: `${part.year}-${part.month}-${part.day}`, hour: Number(part.hour) };
}

/** The open monthly board and its top places, or null when there is none to post. */
async function openBoard(now: Date): Promise<StoredPeriod | null> {
  const period = await currentPeriod('monthly');
  const running =
    period &&
    period.status === 'open' &&
    now >= new Date(period.startsAt) &&
    now < new Date(period.endsAt);
  return running ? period : null;
}

/** Null is a failed read, which is not the same as an empty board. */
async function topPlaces(period: StoredPeriod): Promise<Ranked[] | null> {
  const places = Math.max(MIN_TRACKED, ...period.tiers.map((tier) => tier.rankTo));
  const feed = await fetchRazedLeaderboard({
    from: period.startsAt.slice(0, 10),
    to: period.endsAt.slice(0, 10),
    top: places,
    revalidate: 0,
  });
  if (!feed.ok) return null;
  return toBoardRows(feed.rows, (rank) => prizeForRank(period.tiers, rank), { reveal: true })
    .slice(0, places)
    .map((row) => ({ ...row, key: (row.username ?? row.maskedUsername).toLowerCase() }));
}

async function announceClimbs(url: string, period: StoredPeriod, label: string, top: Ranked[]) {
  const key = `leaderboard-announce:${period.id}`;
  const before = await readState<Snapshot>(key);
  const lines = before ? overtakeLines(before, top) : [];

  if (lines.length) {
    for (const chunk of chunkLines(`🏁 **${md(label)}** leaderboard update`, lines)) {
      await post(url, chunk);
    }
  }

  // Only remembered once posted, so a failed post is retried on the next run.
  await saveState(key, {
    order: top.map((row) => row.key),
    names: top.map((row) => row.maskedUsername),
  } satisfies Snapshot);
  return lines.length;
}

/** Post the current standings. False when nobody has wagered yet. */
async function postStandings(url: string, period: StoredPeriod, now: Date, content?: string) {
  const top = await topPlaces(period);
  if (!top) throw new Error('Razed did not answer');
  const wagering = top.filter((row) => row.wagered > 0);
  if (!wagering.length) return false;
  const label = periodLabel(period.startsAt, period.endsAt);
  await post(url, standingsMessage(label, new Date(period.endsAt), wagering, now, content));
  return true;
}

/**
 * Take a post before sending it, so two servers overlapping during a deploy
 * cannot both send it. Returns false if it is already taken. A post that then
 * fails is given back with `release`, and the next minute tries again.
 */
async function claim(key: string, value: string): Promise<boolean> {
  const taken = await rows<{ key: string }>(
    `INSERT INTO settings (key, value, updated_by, updated_at)
     VALUES ($1, jsonb_build_object('for', $2::text), 'leaderboard-announce', now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
      WHERE settings.value->>'for' IS DISTINCT FROM $2::text
     RETURNING key`,
    [key, value],
  );
  return taken.length > 0;
}

const release = (key: string) => write('DELETE FROM settings WHERE key = $1', [key]);

async function postDaily(url: string, period: StoredPeriod, now: Date): Promise<boolean> {
  const { day, hour } = ukTime(now);
  if (hour < DAILY_HOUR_UK) return false;
  const key = 'leaderboard-post:daily';
  // An empty board stays claimed, so it is not asked about all evening.
  if (!(await claim(key, day))) return false;
  try {
    return await postStandings(url, period, now);
  } catch (error) {
    await release(key);
    throw error;
  }
}

/** A stream back within this long is the same stream, and is not announced again. */
const SAME_STREAM_MS = 30 * 60_000;

/**
 * The standings when a stream starts.
 *
 * Kick's webhook opens the stream session. If it did not arrive, asking Kick
 * directly opens one. `lastSeen` is kept up to date while the stream runs, so a
 * dropped connection that opens a second session is recognised as the same
 * stream, and a server restarted halfway through does not announce it late.
 */
async function postGoLive(url: string, period: StoredPeriod, now: Date): Promise<boolean> {
  const session = await openSession();
  if (!session) return false;

  const key = 'leaderboard-live:seen';
  const seen = await readState<{ at: string }>(key);
  const sameStream = seen && now.getTime() - new Date(seen.at).getTime() < SAME_STREAM_MS;
  const justStarted = now.getTime() - session.started_at.getTime() < SAME_STREAM_MS;

  let posted = false;
  const claimKey = 'leaderboard-post:live';
  if (!sameStream && justStarted && (await claim(claimKey, session.id))) {
    try {
      const title = session.title ? `\n${md(session.title)}` : '';
      posted = await postStandings(
        url,
        period,
        now,
        `🔴 **Matty is live now!**${title}\nhttps://kick.com/${channel}`,
      );
    } catch (error) {
      await release(claimKey);
      throw error;
    }
  }
  await saveState(key, { at: now.toISOString() });
  return posted;
}

type Session = { id: string; started_at: Date; title: string | null };

async function openSession(): Promise<Session | null> {
  const find = () =>
    one<Session>(
      'SELECT id::text, started_at, title FROM stream_sessions WHERE ended_at IS NULL LIMIT 1',
    );
  const open = await find();
  if (open) return open;
  const kick = await fetchKickLiveStatus();
  if (!kick.isLive) return null;
  await streamWentLive(kick.title);
  return find();
}

/** Called after each sync. Returns how many climbs were posted. */
export async function announceLeaderboard(now = new Date()): Promise<number> {
  const url = webhookUrl();
  const period = url && (await openBoard(now));
  if (!url || !period) return 0;

  const top = await topPlaces(period);
  // A failed read must not look like everyone dropped out.
  if (!top) return 0;
  try {
    return await announceClimbs(url, period, periodLabel(period.startsAt, period.endsAt), top);
  } catch (error) {
    console.error('[leaderboard-announce]', error);
    return 0;
  }
}

export type StandingsPosts = { daily: boolean; live: boolean };

/** Called every minute. Each post fails on its own, so one cannot block the other. */
export async function postDueStandings(now = new Date()): Promise<StandingsPosts> {
  const url = webhookUrl();
  const period = url && (await openBoard(now));
  if (!url || !period) return { daily: false, live: false };

  const [live, daily] = await Promise.allSettled([
    postGoLive(url, period, now),
    postDaily(url, period, now),
  ]);
  for (const outcome of [live, daily]) {
    if (outcome.status === 'rejected') console.error('[leaderboard-announce]', outcome.reason);
  }
  return {
    daily: daily.status === 'fulfilled' && daily.value,
    live: live.status === 'fulfilled' && live.value,
  };
}
