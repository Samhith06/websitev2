import { timingSafeEqual } from 'node:crypto';
import { one, rows } from '@/lib/db';
import { tester, windowForTest } from '@/lib/discord-rehearsal';
import { lookup } from './lookup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function reply(status: number, body: object = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: Request) {
  const window = windowForTest();
  if (!window) return reply(404);
  const actual = Buffer.from(req.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + window.key);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return reply(403);
  if (Number(req.headers.get('content-length')) > 1024) return reply(413);
  const q = await req.json().catch(() => null);
  const since = new Date(window.start);
  try {
    if (q?.action === 'bind') {
      if (!/^ext-test-[a-f0-9]{40}$/.test(q.winnerId) ||
          ![q.channelId,q.messageId].every(v => typeof v === 'string' && /^\d{17,20}$/.test(v))) return reply(400);
      const bound = await one(
        `UPDATE discord_rehearsal AS d SET channel_id=$2,post_id=$3
         WHERE message_id=$1 AND sent_at >= $4 AND post_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM discord_rehearsal prior
             WHERE prior.stream_id=d.stream_id AND prior.channel_id<>$2)
         RETURNING message_id`,
        [q.winnerId.slice(9), q.channelId, q.messageId, since],
      );
      return reply(bound ? 200 : 409);
    }
    if (q?.action !== 'pending') return reply(400);
    const pending = await rows<{message_id:string; stream_id:string; sent_at:Date; channel_id:string|null}>(
      `SELECT d.message_id,d.stream_id,d.sent_at,
        (SELECT p.channel_id FROM discord_rehearsal p WHERE p.stream_id=d.stream_id
         AND p.channel_id IS NOT NULL LIMIT 1) AS channel_id
       FROM discord_rehearsal d WHERE d.post_id IS NULL AND d.sent_at >= $1
       ORDER BY d.sent_at LIMIT 10`, [since],
    );
    if (!pending.length) return reply(200, {claims: []});
    const tier = await one<{month:string; suggested_coins:number|null; identity_ok:boolean}>(
      lookup, [tester.discordId, tester.kickId],
    );
    if (!tier?.identity_ok) return reply(409);
    return reply(200, { claims: pending.map(r => ({
      winnerId: 'ext-test-' + r.message_id, streamId: r.stream_id, wonAt: r.sent_at,
      discordId: tester.discordId, kickId: tester.kickId, kickUsername: tester.name,
      source: 'external', channelId: r.channel_id, period: tier.month, suggestedCoins: tier.suggested_coins,
    })) });
  } catch { return reply(503); }
}
