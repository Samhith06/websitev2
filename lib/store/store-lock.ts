import 'server-only';
import { periodWagerGate, shortBy, type WagerGateReason } from './wager-gate';

/**
 * The wager lock on the store: nothing on any shelf can be bought until the
 * member has wagered at least `STORE_WAGER_MIN` under the code during the
 * current leaderboard period. The check itself is `periodWagerGate`.
 *
 * Wagering done with tipped money does not count towards it, and that half of
 * the rule cannot be enforced here: Razed reports one total per username and
 * says nothing about where the money came from. So the rule is stated to the
 * buyer, and whoever reviews the order checks it on Razed and rejects (which
 * refunds) if the total only clears the minimum because of tips.
 */

export const STORE_WAGER_MIN = 500;

export type StoreLock =
  | { unlocked: true; wagered: number }
  | {
      unlocked: false;
      reason: WagerGateReason;
      /** Null when we could not read a figure at all. */
      wagered: number | null;
      message: string;
    };

const MESSAGES = {
  'no-period': 'The store opens once a leaderboard period is running.',
  'no-link': 'Link your Razed account on your profile to buy from the store.',
  'link-pending': 'Your Razed link is waiting on a mod. The store unlocks once it is approved.',
  unavailable: 'We could not check your wager with Razed just now. Try again in a few minutes.',
} as const;

export async function storeLockFor(userId: number): Promise<StoreLock> {
  const gate = await periodWagerGate(userId, STORE_WAGER_MIN);
  if (gate.ok) return { unlocked: true, wagered: gate.wagered };

  const message =
    gate.reason === 'short'
      ? `The store needs $${STORE_WAGER_MIN} wagered this leaderboard period. You are at $${(gate.wagered ?? 0).toFixed(2)}, so $${shortBy(gate).toFixed(2)} to go.`
      : MESSAGES[gate.reason];
  return { unlocked: false, reason: gate.reason, wagered: gate.wagered, message };
}
