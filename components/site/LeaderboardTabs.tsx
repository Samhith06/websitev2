import Link from 'next/link';
import { chatBoardIsStopped } from '@/lib/store/settings';

/**
 * The two leaderboards and the Hall of Fame, side by side at the top of each.
 * The chat tab is left out while the owner has the chat leaderboard stopped.
 */
export async function LeaderboardTabs({ on }: { on: 'wager' | 'chat' | 'fame' }) {
  const chatStopped = await chatBoardIsStopped();
  return (
    <nav className="tabs" aria-label="Leaderboards">
      <Link href="/leaderboard" className={on === 'wager' ? 'on' : undefined} aria-current={on === 'wager' ? 'page' : undefined}>
        Razed leaderboard
      </Link>
      {chatStopped ? null : (
        <Link
          href="/leaderboard/chat"
          className={on === 'chat' ? 'on' : undefined}
          aria-current={on === 'chat' ? 'page' : undefined}
        >
          Chat leaderboard
        </Link>
      )}
      <Link
        href="/hall-of-fame"
        className={on === 'fame' ? 'on' : undefined}
        aria-current={on === 'fame' ? 'page' : undefined}
      >
        Hall of Fame
      </Link>
    </nav>
  );
}
