import 'server-only';

/**
 * BonusHunt.gg, as a source of slot data.
 *
 * The public slot-updates feed is the one behind their "New Slots" page. It needs no key and lists every game each tracked casino added
 * in the last week — name, provider, art, a play link and which casinos carry
 * it. That is a rolling window, not a whole catalog, so the sync accumulates
 * into `slots` rather than mirroring it: a slot that ages out of the feed is
 * still a slot.
 *
 * As of January 2027 they answer that feed with a 403 that refuses automated
 * bulk collection without a licence. Do not work around it: ask them.
 *
 * The keyed API (`BT_API_KEY`, issued at bonushunt.gg/api) reads the account
 * holder's own hunts, and each bonus carries its slot's art. That is where the
 * catalog's missing pictures come from — see `fetchOwnHuntSlots`.
 */

const FEED = 'https://bonushunt.gg/api/public/slots/updates';

/**
 * A ceiling on pages per sync. The window is about a thousand games at 48 a
 * page, so this is headroom rather than a limit anybody should reach — it
 * exists so a feed that kept answering `hasMore: true` could not turn one
 * scheduled sync into an unbounded crawl of somebody else's API.
 */
const MAX_PAGES = 60;

export type FeedSlot = {
  name: string;
  provider: string;
  imageUrl: string | null;
  playUrl: string | null;
  casinos: string[];
  bonusBuy: boolean | null;
  addedAt: string;
};

type FeedItem = {
  slotName?: unknown;
  provider?: unknown;
  image?: unknown;
  url?: unknown;
  casinos?: unknown;
  bonusBuy?: unknown;
  addedAt?: unknown;
};

type FeedPage = { items?: FeedItem[]; hasMore?: boolean };

export type FeedResult =
  | { ok: true; slots: FeedSlot[]; pages: number; truncated: boolean }
  | { ok: false; detail: string };

function toSlot(item: FeedItem): FeedSlot | null {
  const name = typeof item.slotName === 'string' ? item.slotName.trim() : '';
  if (!name) return null;
  const provider = typeof item.provider === 'string' ? item.provider.trim() : '';
  const addedAt =
    typeof item.addedAt === 'string' && !Number.isNaN(Date.parse(item.addedAt))
      ? item.addedAt
      : new Date().toISOString();
  return {
    name,
    provider: provider === 'N/A' ? '' : provider,
    imageUrl: pictureOrNull(item.image),
    playUrl: httpsOrNull(item.url),
    casinos: Array.isArray(item.casinos)
      ? item.casinos.filter((c): c is string => typeof c === 'string')
      : [],
    bonusBuy: typeof item.bonusBuy === 'boolean' ? item.bonusBuy : null,
    addedAt,
  };
}

/** Art and links end up in `src` and `href` on our pages, so only https. */
function httpsOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/**
 * A picture link. 1win.com refuses some networks, and its links only
 * wrap a picture that is open to everyone on another host, so use that one.
 */
export function pictureOrNull(value: unknown): string | null {
  const url = httpsOrNull(value);
  const inner = url?.match(/^https:\/\/1win\.com\/.*\/plain\/(https:\/\/[^@]+)/)?.[1];
  return inner ? httpsOrNull(inner) : url;
}

/** Walks the feed a page at a time. A failure anywhere returns nothing. */
export async function fetchSlotFeed(): Promise<FeedResult> {
  const slots: FeedSlot[] = [];
  let offset = 0;

  for (let page = 0; page < MAX_PAGES; page++) {
    let body: FeedPage;
    try {
      const response = await fetch(`${FEED}?tab=added&offset=${offset}`, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        return { ok: false, detail: `BonusHunt answered ${response.status} on page ${page + 1}.` };
      }
      body = (await response.json()) as FeedPage;
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      return { ok: false, detail: `BonusHunt could not be reached: ${reason}` };
    }

    const items = Array.isArray(body.items) ? body.items : [];
    for (const item of items) {
      const slot = toSlot(item);
      if (slot) slots.push(slot);
    }

    if (!body.hasMore || items.length === 0) {
      return { ok: true, slots, pages: page + 1, truncated: false };
    }
    offset += items.length;
  }

  return { ok: true, slots, pages: MAX_PAGES, truncated: true };
}

/* -------------------------------------------------------------------------- */
/* Matty's own hunts                                                          */
/* -------------------------------------------------------------------------- */

const HUNTS = 'https://bonushunt.gg/api/public/hunts';
const HUNTS_PER_PAGE = 100;
/** Five thousand hunts, and half of the hundred requests a minute the key allows. */
const MAX_HUNT_PAGES = 50;

export type HuntSlot = { name: string; provider: string; imageUrl: string };

export type HuntSlotsResult =
  | { ok: true; slots: HuntSlot[]; hunts: number }
  | { ok: false; detail: string };

const HUNT_ERRORS: Record<number, string> = {
  401: 'BonusHunt did not accept the key. Check BT_API_KEY, or make a new one at bonushunt.gg/api.',
  429: 'BonusHunt says too many requests. Wait a minute and try again.',
};

/** Every slot with a picture in the key holder's own hunts, newest hunt first. */
export async function fetchOwnHuntSlots(): Promise<HuntSlotsResult> {
  const key = process.env.BT_API_KEY?.trim();
  if (!key) return { ok: false, detail: 'BT_API_KEY is not set. Make a key at bonushunt.gg/api and add it.' };

  const slots: HuntSlot[] = [];
  let hunts = 0;
  for (let page = 0; page < MAX_HUNT_PAGES; page++) {
    let body: { hunts?: unknown; pagination?: { hasMore?: unknown } };
    try {
      const response = await fetch(`${HUNTS}?limit=${HUNTS_PER_PAGE}&offset=${hunts}`, {
        headers: { accept: 'application/json', authorization: `Bearer ${key}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        return { ok: false, detail: HUNT_ERRORS[response.status] ?? `BonusHunt answered ${response.status}.` };
      }
      body = await response.json();
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      return { ok: false, detail: `BonusHunt could not be reached: ${reason}` };
    }

    const found = Array.isArray(body.hunts) ? body.hunts : [];
    for (const hunt of found) {
      for (const bonus of Array.isArray(hunt?.bonuses) ? hunt.bonuses : []) {
        const name = typeof bonus?.slotName === 'string' ? bonus.slotName.trim() : '';
        // "Hacksaw (Neutron)" is Hacksaw: the bracket names who carries the game.
        const provider = typeof bonus?.provider === 'string' ? bonus.provider.replace(/\s*\(.*\)\s*$/, '').trim() : '';
        const imageUrl = pictureOrNull(bonus?.slotImage);
        // Their stand-in for a slot they have no art for.
        if (!name || !imageUrl || imageUrl.includes('/noimage.')) continue;
        slots.push({ name, provider: provider === 'N/A' ? '' : provider, imageUrl });
      }
    }
    hunts += found.length;
    if (body.pagination?.hasMore !== true || found.length === 0) break;
  }
  return { ok: true, slots, hunts };
}
