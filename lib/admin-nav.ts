/**
 * The staff area's twenty-four screens, in four groups.
 *
 * Moderation first because it is the work: those are what a mod has open
 * during a stream. Stream games next — the hunt, bingo, king of the hill, boss
 * raid, team battle and tournament are run live, on stream nights. Data and
 * System are reference and configuration, reached occasionally.
 */
export type AdminSection = {
  href: string;
  label: string;
  group: 'work' | 'games' | 'data' | 'sys';
  /** Owner-only screens are hidden from mods rather than shown disabled. */
  ownerOnly?: boolean;
};

export const ADMIN_SECTIONS: AdminSection[] = [
  { href: '/admin', label: 'Approvals', group: 'work' },
  { href: '/admin/payouts', label: 'Payouts', group: 'work' },
  { href: '/admin/leaderboard', label: 'Leaderboard', group: 'work' },
  // Not /admin/leaderboard/history: the nav lights by prefix, and that would
  // light both entries at once.
  { href: '/admin/history', label: 'Leaderboard history', group: 'work' },
  { href: '/admin/chat', label: 'Chat leaderboard', group: 'work' },
  { href: '/admin/claims', label: 'Milestone claims', group: 'work' },
  { href: '/admin/milestones', label: 'Milestone tiers', group: 'work', ownerOnly: true },
  { href: '/admin/raffles', label: 'Raffles', group: 'work' },
  { href: '/admin/christmas', label: 'Christmas raffle', group: 'work' },
  { href: '/admin/store', label: 'Store', group: 'work' },
  { href: '/admin/clips', label: 'Clips', group: 'work' },
  { href: '/admin/hunt', label: 'Bonus hunt', group: 'games' },
  { href: '/admin/bingo', label: 'Slot bingo', group: 'games' },
  { href: '/admin/koth', label: 'King of the hill', group: 'games' },
  { href: '/admin/raid', label: 'Boss raid', group: 'games' },
  { href: '/admin/battle', label: 'Team battle', group: 'games' },
  { href: '/admin/tournament', label: 'Slot tournament', group: 'games' },
  { href: '/admin/split-steal', label: 'Split or Steal', group: 'games' },
  { href: '/admin/users', label: 'Users', group: 'data' },
  { href: '/admin/razed', label: 'Razed wagerers', group: 'data' },
  { href: '/admin/badges', label: 'Badges', group: 'data' },
  { href: '/admin/slots', label: 'Slot catalog', group: 'data' },
  { href: '/admin/settings', label: 'Games & settings', group: 'sys', ownerOnly: true },
  { href: '/admin/audit', label: 'Audit log', group: 'sys' },
];

export const GROUP_LABELS: Record<AdminSection['group'], string> = {
  work: 'Moderation',
  games: 'Stream games',
  data: 'Data',
  sys: 'System',
};
