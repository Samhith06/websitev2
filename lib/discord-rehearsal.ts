import { one } from '@/lib/db';
import { createHash } from 'node:crypto';

export const tester = { discordId: '787157731923722240', kickId: '186122', name: 'wizzing' };

export function windowForTest(now = Date.now()) {
  const key = process.env.DISCORD_TEST_WAGER_KEY;
  const end = Date.parse(process.env.DISCORD_TEST_WAGER_UNTIL || '');
  const start = end - 86400000;
  if (!key || !/^[a-f0-9]{64}$/.test(key) || !(now >= start && now < end)) return null;
  return { key, start, end };
}

// Called only after the site's signature and duplicate checks.
export async function captureTestClaim(payload: unknown) {
  const window = windowForTest();
  if (!window) return;
  const event = payload as {
    broadcaster?: { user_id?: number }; sender?: { user_id?: number; username?: string; is_anonymous?: boolean };
    content?: string; message_id?: string; created_at?: string;
  };
  if (event?.broadcaster?.user_id !== 87944781 || String(event.sender?.user_id) !== tester.kickId ||
      event.sender?.is_anonymous !== false || event.sender.username?.toLowerCase() !== tester.name ||
      event.content?.trim().toLowerCase() !== '!claim' || typeof event.message_id !== 'string' ||
      !event.message_id || event.message_id.length > 128) return;
  const sent = Date.parse(event.created_at || '');
  if (!(sent >= window.start && sent <= Date.now() && Date.now() - sent <= 300000)) return;
  const response = await fetch('https://kick.com/api/v2/channels/mattyspinss', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) throw Error('Live check unavailable');
  const info = await response.json();
  const stream = info.livestream;
  if (info.slug !== 'mattyspinss' || String(info.user_id) !== '87944781' ||
      String(info.chatroom?.id) !== '86456563' || !stream || stream.is_live === false ||
      !/^[1-9][0-9]{0,18}$/.test(String(stream.id)) || !(Date.parse(stream.created_at) <= sent) ||
      Date.now() >= window.end) return;
  const id = createHash('sha256').update(event.message_id).digest('hex').slice(0,40);
  await one(
    `INSERT INTO discord_rehearsal(message_id,stream_id,sent_at)
     SELECT $1,$2,$3 FROM users u JOIN kick_links k ON k.user_id=u.id
     WHERE u.discord_id=$4 AND u.status='active' AND k.kick_user_id=$5
       AND lower(k.kick_username)=$6 AND k.verified_at IS NOT NULL
     ON CONFLICT (message_id) DO NOTHING RETURNING message_id`,
    [id, String(stream.id), new Date(sent), tester.discordId, tester.kickId, tester.name],
  );
}
