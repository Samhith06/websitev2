import { NextResponse, type NextRequest } from 'next/server';
import { auth } from '@/auth';
import { staffRole } from '@/lib/admin-gate';
import { record as audit } from '@/lib/store/audit';
import { connectBot } from '@/lib/store/kick-bot';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Kick sends the owner back here after they approve, or do not. */
export async function GET(request: NextRequest) {
  const done = (result: 'connected' | 'cancelled' | 'failed') => {
    const response = NextResponse.redirect(
      new URL(`/admin/settings?kick=${result}`, process.env.AUTH_URL || request.nextUrl.origin),
    );
    response.cookies.delete({ name: 'ms_kick_bot', path: '/api/kick/bot' });
    return response;
  };

  if ((await staffRole()) !== 'owner') {
    return NextResponse.json({ ok: false, error: 'unauthorised' }, { status: 403 });
  }

  const [state, verifier] = (request.cookies.get('ms_kick_bot')?.value ?? '').split('.');
  const code = request.nextUrl.searchParams.get('code');
  if (!code || !state || !verifier || request.nextUrl.searchParams.get('state') !== state) {
    return done('cancelled');
  }

  try {
    const username = await connectBot(code, verifier);
    const session = await auth();
    await audit({
      actor: session?.user?.discordUsername ?? 'owner',
      action: 'kick.bot_connected',
      target: username,
      detail: {},
    });
    return done('connected');
  } catch (error) {
    console.error('[kick-bot] connect failed', error);
    return done('failed');
  }
}
