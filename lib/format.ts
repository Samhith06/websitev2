/**
 * Two formatters, written once and never inlined (UI Spec §0), plus the
 * multiplier — which is always derived from bet and payout, never stored as
 * typed, so it can never disagree with the two figures beside it.
 */

/** Money. No decimals except where cents actually matter. */
export function money(amount: number, currency = 'USD'): string {
  const hasCents = Math.abs(amount % 1) > 0.0001;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(amount);
}

/** Coins. Thousands separators, never decimals. */
export function coins(amount: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(amount));
}

/** "1,250 MC" — the tight form used where space is short. */
export function mc(amount: number): string {
  return `${coins(amount)} MC`;
}

/** Derived, never typed. */
export function multiplier(bet: number, payout: number): number {
  if (!bet) return 0;
  return payout / bet;
}

export function formatMultiplier(bet: number, payout: number): string {
  const m = multiplier(bet, payout);
  if (m >= 100) return `${m.toFixed(0)}×`;
  if (m >= 10) return `${m.toFixed(1)}×`;
  return `${m.toFixed(2)}×`;
}

/**
 * A raw multiplier that is already a number (paytables, game results).
 *
 * Shown at full stored precision with trailing zeros trimmed, never rounded to
 * a shorter figure: a player comparing 14.97× against 15.0× is comparing the
 * paytable they were promised against one they were not, and on the tables
 * where the top tier is 482× the extra ".00" is noise, so it goes.
 */
export function mult(m: number): string {
  if (m === 0) return '0×';
  const fixed = m.toFixed(2);
  return `${fixed.replace(/\.?0+$/, '')}×`;
}

export function compact(n: number): string {
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
}

/**
 * Razed usernames are stored whole and masked at render time: only the first
 * character is shown and everything after is replaced.
 *
 * One letter puts as little of a casino handle as possible next to a wager
 * figure; members find themselves through the "your position" card on the
 * leaderboard, which shows them their own name. The tail is padded to at least
 * three stars so a short name cannot be read off its own mask.
 *
 * Applying it to a name that was already masked under the old four-character
 * rule ("Kaid*******") gives the same result as masking the real name, which is
 * how boards frozen before the change are brought into line.
 *
 * Masking is applied server-side, never in the browser.
 */
export function maskUsername(name: string): string {
  return `${name.slice(0, 1)}${'*'.repeat(Math.max(3, name.length - 1))}`;
}

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th, 21st. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

const UTC: Intl.DateTimeFormatOptions = { timeZone: 'UTC' };

export function dateShort(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', { ...UTC, day: 'numeric', month: 'short', year: 'numeric' });
}

export function dateRange(fromIso: string, toIso: string): string {
  const from = new Date(fromIso);
  const to = new Date(toIso);
  const sameMonth = from.getUTCMonth() === to.getUTCMonth();
  const f = from.toLocaleDateString('en-GB', { ...UTC, day: 'numeric', month: sameMonth ? undefined : 'short' });
  const t = to.toLocaleDateString('en-GB', { ...UTC, day: 'numeric', month: 'short' });
  return `${f} – ${t}`;
}

/**
 * Whether a window is exactly one calendar month in UTC.
 *
 * A board's window is stored as two instants, and the end is the last second
 * of its final day, so "September" arrives as 1 Sep 00:00:00 → 30 Sep 23:59:59
 * rather than as a month at all. This recognises that shape, which is what
 * lets a whole month keep its name while a fortnight is shown as its dates.
 */
export function isWholeCalendarMonth(fromIso: string, toIso: string): boolean {
  const from = new Date(fromIso);
  const to = new Date(toIso);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return false;
  if (from.getUTCDate() !== 1) return false;
  if (from.getUTCHours() || from.getUTCMinutes() || from.getUTCSeconds()) return false;

  const nextMonth = Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1);
  return to.getTime() >= nextMonth - 1000 && to.getTime() < nextMonth;
}

/** A milestone cycle as people say it: "November 2026", or "Lifetime". */
export function cycleLabel(cycle: string): string {
  if (!/^\d{4}-\d{2}$/.test(cycle)) return 'Lifetime';
  return new Date(`${cycle}-01T00:00:00Z`).toLocaleDateString('en-GB', {
    ...UTC,
    month: 'long',
    year: 'numeric',
  });
}

/**
 * What to call a leaderboard window.
 *
 * Boards are usually calendar months and read best as "September 2026", but the
 * window is a decision rather than a clock — a two-week promo, a month that
 * opens on the 5th — and naming a fortnight after the month it starts in would
 * label a board with a period it does not cover. So the month name is used only
 * when the window really is that whole month, and every other window is shown
 * as the dates people actually competed over.
 */
export function periodLabel(fromIso: string, toIso: string): string {
  const from = new Date(fromIso);
  const to = new Date(toIso);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return '';

  if (isWholeCalendarMonth(fromIso, toIso)) {
    return from.toLocaleString('en-GB', { ...UTC, month: 'long', year: 'numeric' });
  }

  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  const sameMonth = sameYear && from.getUTCMonth() === to.getUTCMonth();
  const start = from.toLocaleDateString('en-GB', {
    ...UTC,
    day: 'numeric',
    ...(sameMonth ? {} : { month: 'short' }),
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const end = to.toLocaleDateString('en-GB', {
    ...UTC, day: 'numeric', month: 'short', year: 'numeric',
  });
  return `${start} – ${end}`;
}

export function dateTime(iso: string): string {
  return `${new Date(iso).toLocaleString('en-GB', {
    ...UTC, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  })} UTC`;
}

/** "4 minutes ago" — the leaderboard's credibility lives in this string. */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const seconds = Math.round((now.getTime() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** 8_100 → "2h 15m". Used by the ledger's aggregated watch rows. */
export function duration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h === 0) return `${m}m`;
  return `${h}h ${m}m`;
}

/** mm:ss for clip durations. */
export function clipLength(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * A figure we do not have yet. Renders as an em dash rather than zero, because
 * "0" is a claim and an unknown is not.
 */
export function maybe(
  value: number | null | undefined,
  format: (n: number) => string = coins,
): string {
  return value === null || value === undefined ? '—' : format(value);
}

/**
 * An RTP, at the precision it actually has.
 *
 * `toFixed(0)` turned blackjack's 99.5% into "100% RTP", which is a claim no
 * game can make. This rounds down to a tenth and trims a trailing zero, so 0.99
 * reads "99%" and 0.995 reads "99.5%".
 */
export function rtpLabel(rtp: number): string {
  const pct = Math.floor(rtp * 1000) / 10;
  return `${String(pct).replace(/\.0$/, '')}%`;
}
