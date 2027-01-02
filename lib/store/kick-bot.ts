import 'server-only';
import { one, tx, write } from '@/lib/db';
import { broadcasterId } from '@/lib/kick-events';
import { channel } from '@/lib/mock';

/**
 * Posting in Kick chat.
 *
 * Kick only accepts chat messages from an account that has approved
 * `chat:write`, so an owner connects one once from /admin/settings. It can be
 * any Kick account: messages appear in Matty's chat under that account's name.
 * Until one is connected the site stays quiet and logs what it would have said.
 */

const AUTHORIZE_ENDPOINT = 'https://id.kick.com/oauth/authorize';
const TOKEN_ENDPOINT = 'https://id.kick.com/oauth/token';
const API = 'https://api.kick.com/public/v1';

/** Kick's cap on one chat message. */
const MAX_LENGTH = 500;

export const kickAppConfigured = () =>
  Boolean(process.env.KICK_CLIENT_ID && process.env.KICK_CLIENT_SECRET);

/** Must be listed, exactly, as a redirect URL on the Kick developer app. */
export function botRedirectUrl(): string {
  return new URL('/api/kick/bot/callback', process.env.AUTH_URL || 'http://localhost:3000').toString();
}

export function botAuthorizeUrl(state: string, challenge: string): string {
  const url = new URL(AUTHORIZE_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: process.env.KICK_CLIENT_ID ?? '',
    redirect_uri: botRedirectUrl(),
    response_type: 'code',
    scope: 'user:read chat:write',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  return url.toString();
}

type Tokens = { access: string; refresh: string | null; expiresAt: Date };

async function requestTokens(params: Record<string, string>): Promise<Tokens> {
  const response = await fetch(TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.KICK_CLIENT_ID ?? '',
      client_secret: process.env.KICK_CLIENT_SECRET ?? '',
      ...params,
    }),
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Kick refused the token request (${response.status})`);
  const body = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!body.access_token) throw new Error('Kick returned no access token');
  return {
    access: body.access_token,
    refresh: body.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (Number(body.expires_in) || 3600) * 1000),
  };
}

/** Finish the approval: swap the code for tokens and remember whose they are. */
export async function connectBot(code: string, verifier: string): Promise<string> {
  const tokens = await requestTokens({
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: botRedirectUrl(),
  });
  const response = await fetch(`${API}/users`, {
    headers: { Authorization: `Bearer ${tokens.access}`, accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  });
  const body = (await response.json().catch(() => null)) as {
    data?: Array<{ user_id?: number | string; name?: string }>;
  } | null;
  const me = body?.data?.[0];
  if (!response.ok || !me?.user_id) throw new Error(`Kick did not say whose account it is (${response.status})`);

  const username = me.name ?? String(me.user_id);
  await write(
    `INSERT INTO kick_bot (id, kick_user_id, kick_username, access_token, refresh_token, expires_at)
     VALUES (1, $1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE
       SET kick_user_id = $1, kick_username = $2, access_token = $3, refresh_token = $4,
           expires_at = $5, connected_at = now()`,
    [String(me.user_id), username, tokens.access, tokens.refresh, tokens.expiresAt],
  );
  return username;
}

export const disconnectBot = () => write('DELETE FROM kick_bot');

/** The connected account's name for the admin screen. Never the tokens. */
export async function connectedBot(): Promise<string | null> {
  const row = await one<{ kick_username: string }>('SELECT kick_username FROM kick_bot');
  return row?.kick_username ?? null;
}

/**
 * A token that still works. Kick replaces the refresh token each time it is
 * used, so the row stays locked while that happens: two refreshes at once would
 * leave one of them holding a dead token.
 */
async function usableToken(): Promise<string | null> {
  return tx(async (client) => {
    const { rows } = await client.query<{
      access_token: string;
      refresh_token: string | null;
      expires_at: Date;
    }>('SELECT access_token, refresh_token, expires_at FROM kick_bot FOR UPDATE');
    const bot = rows[0];
    if (!bot) return null;
    if (bot.expires_at.getTime() > Date.now() + 60_000) return bot.access_token;
    if (!bot.refresh_token) return null;

    const next = await requestTokens({ grant_type: 'refresh_token', refresh_token: bot.refresh_token });
    await client.query(
      'UPDATE kick_bot SET access_token = $1, refresh_token = $2, expires_at = $3',
      [next.access, next.refresh ?? bot.refresh_token, next.expiresAt],
    );
    return next.access;
  });
}

/** Say something in Matty's chat. Never throws: a lost reply must not undo what it is about. */
export async function sendChat(content: string): Promise<boolean> {
  try {
    const token = await usableToken();
    if (!token) {
      console.warn(`[kick-bot] no working Kick account connected, so this was not sent: ${content}`);
      return false;
    }
    const broadcaster = await broadcasterId(channel);
    if (!broadcaster.ok) throw new Error(broadcaster.detail);

    const response = await fetch(`${API}/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        type: 'user',
        broadcaster_user_id: broadcaster.id,
        content: content.slice(0, MAX_LENGTH),
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      throw new Error(`${response.status} ${(await response.text().catch(() => '')).slice(0, 200)}`);
    }
    return true;
  } catch (error) {
    console.error('[kick-bot] chat message failed', error);
    return false;
  }
}
