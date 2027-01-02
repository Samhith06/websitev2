import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { staffRole } from '@/lib/admin-gate';
import { botAuthorizeUrl, kickAppConfigured } from '@/lib/store/kick-bot';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Owner only: start connecting the Kick account the site chats as. */
export async function GET() {
  if ((await staffRole()) !== 'owner') {
    return NextResponse.json({ ok: false, error: 'unauthorised' }, { status: 403 });
  }
  if (!kickAppConfigured()) {
    return NextResponse.json(
      { ok: false, detail: 'KICK_CLIENT_ID and KICK_CLIENT_SECRET are not set.' },
      { status: 503 },
    );
  }

  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');

  const response = NextResponse.redirect(botAuthorizeUrl(state, challenge));
  // Ties the answer to this browser, so nobody can hand an owner a link that
  // connects a stranger's account.
  response.cookies.set('ms_kick_bot', `${state}.${verifier}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/kick/bot',
    maxAge: 600,
  });
  return response;
}
