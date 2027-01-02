import { createHash } from 'node:crypto';
import { one, tx } from '@/lib/db';

export const owner = '1435983820968169482';
export function enabled() {
  return process.env.DISCORD_CLAIMS_ENABLED === 'true' &&
    /^[a-f0-9]{64}$/.test(process.env.DISCORD_CLAIMS_KEY || '');
}
export function allowed(id: string) {
  const list = process.env.DISCORD_CLAIMS_AUDIENCE || '';
  return list === 'all' || list.split(',').some(v => v.trim() === id);
}

let cached: { expires: number; id: string; start: number } | undefined;
let inflight: Promise<typeof cached> | undefined;
async function live() {
  if (cached && cached.expires > Date.now()) return cached;
  if (!inflight) inflight = (async () => {
    const response = await fetch('https://kick.com/api/v2/channels/mattyspinss', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) throw Error('Stream check failed');
    const data = await response.json();
    const stream = data.livestream;
    if (data.slug !== 'mattyspinss' || String(data.user_id) !== '87944781' ||
        String(data.chatroom?.id) !== '86456563') throw Error('Wrong stream');
    if (!stream || stream.is_live === false) return undefined;
    const id = String(stream.id), start = Date.parse(stream.created_at);
    if (!/^[1-9][0-9]{0,18}$/.test(id) || !Number.isFinite(start)) return undefined;
    cached = { id, start, expires: Date.now() + 5000 };
    return cached;
  })().finally(() => { inflight = undefined; });
  return inflight;
}

// Only invoked by the signed Kick handler. A request is never proof of a win.
export async function captureClaim(payload: unknown) {
  if (!enabled()) return;
  const e = payload as {
    broadcaster?: { user_id?: number }; sender?: { user_id?: number; username?: string; is_anonymous?: boolean };
    content?: string; message_id?: string; created_at?: string;
  };
  const kick = String(e?.sender?.user_id);
  const name = e?.sender?.username;
  if (String(e?.broadcaster?.user_id) !== '87944781' || !/^[1-9]\d{0,18}$/.test(kick) ||
      e.sender?.is_anonymous !== false || typeof name !== 'string' || !/^[\w-]{1,50}$/.test(name) ||
      typeof e.content !== 'string' || e.content.trim().toLowerCase() !== '!claim' ||
      typeof e.message_id !== 'string' || !e.message_id || e.message_id.length > 128) return;
  const sent = Date.parse(e.created_at || '');
  if (!Number.isFinite(sent) || Math.abs(Date.now() - sent) > 300000 || sent > Date.now()+10000) return;
  const id = createHash('sha256').update(e.message_id).digest('hex').slice(0,40);
  const player = await one<{discord_id:string}>(`
    SELECT u.discord_id FROM users u JOIN kick_links k ON k.user_id=u.id
    WHERE u.status='active' AND k.kick_user_id=$1 AND k.verified_at IS NOT NULL`,[kick]);
  if (!player || !/^\d{17,20}$/.test(player.discord_id) || !allowed(player.discord_id)) return;
  const stream = await live();
  if (!stream || sent < stream.start) return;
  await tx(async client => {
    const { rows } = await client.query(`
      SELECT u.id FROM users u JOIN kick_links k ON u.id=k.user_id
      WHERE u.discord_id=$1 AND u.status='active' AND k.kick_user_id=$2
      AND k.verified_at IS NOT NULL FOR UPDATE OF u,k`, [player.discord_id,kick]);
    if (!rows.length) return;
    await client.query(`
      INSERT INTO discord_giveaway_claims(id,user_id,discord_id,kick_id,kick_name,stream_id,sent_at)
      SELECT $1,$2,$3,$4,$5,$6,$7 WHERE NOT EXISTS (
        SELECT 1 FROM discord_giveaway_claims WHERE kick_id=$4 AND received_at>now()-interval '20 seconds'
      ) AND (SELECT count(*) FROM discord_giveaway_claims WHERE kick_id=$4 AND stream_id=$6
          AND status='pending') < 10 ON CONFLICT(id) DO NOTHING`,
      [id,rows[0].id,player.discord_id,kick,name,stream.id,new Date(sent)]);
  });
}
