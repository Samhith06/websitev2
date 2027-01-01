import 'server-only';
import { rows } from '@/lib/db';

/**
 * The Hall of Fame: the biggest hits on slots viewers called on stream.
 *
 * Razed's feed carries a username and a wagered figure and nothing else, so
 * viewers' own wins cannot be read from it. What the site does record is every
 * bonus hunt: who asked for the slot with !sr, the bet and what it paid. The
 * page fills itself in from that.
 */

/** Each club runs up to the next one's floor, so a win shows only in its highest. */
export const CLUBS = [
  { key: 'mega', title: 'Mega wins', min: 10_000, max: null },
  { key: '2000', title: 'The 2,000× club', min: 2_000, max: 10_000 },
  { key: '1000', title: 'The 1,000× club', min: 1_000, max: 2_000 },
  { key: '500', title: 'The 500× club', min: 500, max: 1_000 },
] as const;

export type ClubWin = {
  id: number;
  /** The Kick name of the viewer who called the slot. */
  kickName: string;
  slotName: string;
  imageUrl: string | null;
  bet: number;
  payout: number;
  wonAt: string;
};

/**
 * The newest wins in one club. A bonus nobody called is left out, so every win
 * has a name on it.
 *
 * The picture is the catalog's current one first, so art staff add or replace
 * there reaches old wins too, then the copy the hunt kept, then any catalog
 * slot with the same name. Names typed by hand in a hunt rarely have the
 * punctuation, so "dragons den" finds Dragon's Den: `slots.key` starts with the
 * name in letters and digits only.
 */
export async function clubWins(min: number, max: number | null, limit = 30): Promise<ClubWin[]> {
  const found = await rows<{
    id: string;
    requested_by: string;
    slot_name: string;
    image_url: string | null;
    bet: string;
    payout: string;
    won_at: Date;
  }>(
    `SELECT b.id::text, b.requested_by, b.slot_name, b.bet::text, b.payout::text,
            COALESCE(b.opened_at, b.created_at) AS won_at,
            COALESCE(s.image_url, b.image_url, (
              SELECT n.image_url FROM slots n
               WHERE n.image_url IS NOT NULL AND k.name <> '' AND n.key LIKE k.name || '|%'
               ORDER BY n.id LIMIT 1)) AS image_url
       FROM hunt_bonuses b
      CROSS JOIN LATERAL (
            SELECT regexp_replace(lower(b.slot_name), '[^a-z0-9]', '', 'g') AS name) k
       LEFT JOIN slots s ON s.id = b.slot_id
      WHERE COALESCE(trim(b.requested_by), '') <> ''
        AND b.payout >= b.bet * $1
        AND ($2::numeric IS NULL OR b.payout < b.bet * $2::numeric)
      ORDER BY won_at DESC, b.id DESC
      LIMIT $3`,
    [min, max, limit],
  );
  return found.map((r) => ({
    id: Number(r.id),
    kickName: r.requested_by,
    slotName: r.slot_name,
    imageUrl: r.image_url,
    bet: Number(r.bet),
    payout: Number(r.payout),
    wonAt: r.won_at.toISOString(),
  }));
}
