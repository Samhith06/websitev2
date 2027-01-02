import Link from 'next/link';
import { chatBoardIsStopped } from '@/lib/store/settings';

/**
 * The two leaderboards, side by side at the top of each. With the chat
 * leaderboard stopped there is only one, so there is nothing to switch.
 */
export async function LeaderboardTabs({ on }: { on: 'wager' | 'chat' }) {
  if (await chatBoardIsStopped()) return null;
  return (
    <nav className="tabs" aria-label="Leaderboards">
      <Link href="/leaderboard" className={on === 'wager' ? 'on' : undefined} aria-current={on === 'wager' ? 'page' : undefined}>
        Razed leaderboard
      </Link>
      <Link
        href="/leaderboard/chat"
        className={on === 'chat' ? 'on' : undefined}
        aria-current={on === 'chat' ? 'page' : undefined}
      >
        Chat leaderboard
      </Link>
    </nav>
  );
}
