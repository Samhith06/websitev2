/**
 * The primary destinations: seven that are always there, plus a stream game —
 * Bonus Hunt, Slot Bingo, King of the Hill, Boss Raid, Team Battle, Slot
 * Tournament — or a Split or Steal event, only while one is running. They sit beside Games because on
 * stream nights that is where chat is sent, and between games a link to a
 * finished hunt is not a destination anyone needs.
 *
 * The same list drives the desktop row and the mobile tab bar, which is why
 * each entry carries both a full label and a short one — "Leaderboard" does
 * not fit a fifth of a phone screen, "Board" does.
 */
export type NavIconName =
  | 'home'
  | 'trophy'
  | 'star'
  | 'flag'
  | 'games'
  | 'ticket'
  | 'bag'
  | 'target'
  | 'grid'
  | 'crown'
  | 'sword'
  | 'banner'
  | 'bracket'
  | 'split'
  | 'gift';

export type NavItem = {
  href: string;
  label: string;
  short: string;
  icon: NavIconName;
};

const HOME: NavItem = { href: '/', label: 'Home', short: 'Home', icon: 'home' };
const LEADERBOARD: NavItem = { href: '/leaderboard', label: 'Leaderboard', short: 'Board', icon: 'trophy' };
const FAME: NavItem = { href: '/hall-of-fame', label: 'Hall of Fame', short: 'Fame', icon: 'star' };
const MILESTONES: NavItem = { href: '/milestones', label: 'Milestones', short: 'Milestones', icon: 'flag' };
const GAMES: NavItem = { href: '/games', label: 'Games', short: 'Games', icon: 'games' };
const RAFFLES: NavItem = { href: '/raffles', label: 'Raffles', short: 'Raffles', icon: 'ticket' };
const STORE: NavItem = { href: '/store', label: 'Store', short: 'Store', icon: 'bag' };

const HUNT: NavItem = { href: '/hunt', label: 'Bonus Hunt', short: 'Hunt', icon: 'target' };
const BINGO: NavItem = { href: '/bingo', label: 'Slot Bingo', short: 'Bingo', icon: 'grid' };
const KOTH: NavItem = { href: '/koth', label: 'King of the Hill', short: 'KOTH', icon: 'crown' };
const RAID: NavItem = { href: '/raid', label: 'Boss Raid', short: 'Raid', icon: 'sword' };
const BATTLE: NavItem = { href: '/battle', label: 'Team Battle', short: 'Battle', icon: 'banner' };
const TOURNEY: NavItem = { href: '/tournament', label: 'Tournament', short: 'Cup', icon: 'bracket' };
const SPLIT: NavItem = { href: '/split-or-steal', label: 'Split or Steal', short: 'Split', icon: 'split' };
const XMAS: NavItem = { href: '/christmas', label: 'Christmas Raffle', short: 'Xmas', icon: 'gift' };

/**
 * Which stream games are running right now. Bingo, king of the hill, the boss
 * raid, the team battle and the tournament all take !sr, so at most one of
 * them runs: with the hunt and a Split or Steal, the row never holds more
 * than ten, or eleven with the Christmas raffle.
 */
export type LiveGames = {
  hunt: boolean;
  bingo: boolean;
  koth: boolean;
  raid: boolean;
  battle: boolean;
  tourney: boolean;
  /** A Split or Steal event, from entries opening until the last pair is revealed. */
  splitSteal: boolean;
  /** The Christmas raffle, while tickets issue and are drawn, and a week after. */
  xmas: boolean;
};

export function navFor(live: LiveGames): NavItem[] {
  return [
    HOME,
    LEADERBOARD,
    FAME,
    MILESTONES,
    ...(live.hunt ? [HUNT] : []),
    ...(live.bingo ? [BINGO] : []),
    ...(live.koth ? [KOTH] : []),
    ...(live.raid ? [RAID] : []),
    ...(live.battle ? [BATTLE] : []),
    ...(live.tourney ? [TOURNEY] : []),
    ...(live.splitSteal ? [SPLIT] : []),
    ...(live.xmas ? [XMAS] : []),
    GAMES,
    RAFFLES,
    STORE,
  ];
}

/**
 * Which nav entry a path lights up. `/games/dice` keeps Games lit, and every
 * unmatched path falls through to nothing rather than defaulting to Home —
 * a lit Home on the store page would be a lie.
 */
export function activeNav(pathname: string, items: NavItem[]): string | null {
  if (pathname === '/') return '/';
  const match = items.find((item) => item.href !== '/' && pathname.startsWith(item.href));
  return match?.href ?? null;
}
