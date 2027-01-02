import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { hasDatabase } from '@/lib/db';
import { postDueStandings } from '@/lib/store/leaderboard-announce';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Posts the standings to Discord when they are due: 9pm UK time, and when a
 * stream starts. The scheduler calls this every minute and it usually has
 * nothing to do.
 */
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: 'no-secret' }, { status: 503 });
  if (!authorised(request, secret)) {
    return NextResponse.json({ ok: false, error: 'unauthorised' }, { status: 401 });
  }
  if (!hasDatabase()) {
    return NextResponse.json({ ok: false, error: 'no-database' }, { status: 503 });
  }
  return NextResponse.json({ ok: true, ...(await postDueStandings()) });
}

function authorised(request: Request, secret: string): boolean {
  const header = request.headers.get('authorization') ?? '';
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (supplied.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(secret));
}
