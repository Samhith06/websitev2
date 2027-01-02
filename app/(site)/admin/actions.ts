'use server';

import { revalidatePath } from 'next/cache';
import { auth } from '@/auth';
import { devBypass, roleFor, type AdminRole } from '@/lib/admin';
import { record as record_ } from '@/lib/store/audit';
import { InsufficientCoins, balanceOf, record } from '@/lib/store/coins';
import { coins, isWholeCalendarMonth, money, mult } from '@/lib/format';
import { approveLink, rejectLink } from '@/lib/store/razed-links';
import { settleFinishedChatWeeks } from '@/lib/store/chat-board';
import {
  TierInUse,
  deleteTier as deleteMilestoneTier,
  findMembersByHandle,
  grantLifetime,
  markClaimPaid,
  rejectClaim,
  revokeLifetime,
  searchMembers,
  setTierActive,
  upsertTier,
  type MemberMatch,
} from '@/lib/store/milestones';
import { createRaffle, drawRaffle, setRaffleStatus } from '@/lib/store/raffles';
import {
  ItemInUse,
  ShopError,
  deleteItem as deleteShopItem,
  resolveRedemption,
  upsertItem,
} from '@/lib/store/shop';
import type { ShopCategory } from '@/lib/types';
import { syncLifetime, syncMonth, syncPeriod } from '@/lib/store/razed-snapshots';
import { award, revoke } from '@/lib/store/badges';
import { evaluateBadges } from '@/lib/store/badge-rules';
import {
  disabledGames,
  setGameEnabled,
  setGameLimits,
  setGamesKilled,
  setChatBoardStopped,
} from '@/lib/store/settings';
import type { GameSlug } from '@/lib/types';
import {
  ClipError,
  createClip,
  deleteClip,
  refreshClipMetadata,
  setClipMaxWin,
  setClipPinned,
  setClipStatus,
} from '@/lib/store/clips';
import { connectedBot, disconnectBot } from '@/lib/store/kick-bot';
import {
  PeriodError,
  createPeriod,
  currentPeriod,
  deleteTier,
  discardPeriod,
  setWinnerPaid,
  freezeStandings,
  markBoardPaid,
  prizeForRank,
  recordPastBoard,
  syncRecordedPrizes,
  updatePeriodDates,
  upsertTier as upsertPrizeTier,
} from '@/lib/store/periods';
import { fetchRazedLeaderboard, toBoardRows } from '@/lib/razed';
import {
  HuntError,
  addBonus,
  createHunt,
  deleteHunt,
  dismissRequest,
  removeBonus,
  setGuessing,
  setHuntStatus,
  setPayout,
  setRequestsOpen,
  settleGuessing,
  updateHunt,
  type HuntStatus,
} from '@/lib/store/hunts';
import {
  SlotError,
  addManualSlot,
  deleteSlot,
  importHuntSlots,
  searchSlots,
  setSlotImage,
  syncCatalog,
  type Slot,
} from '@/lib/store/slots';
import {
  BingoError,
  correctTurn,
  createCard,
  dismissEntry,
  drawTurn,
  finishCard,
  resolveTurn,
  setBingoRequestsOpen,
  skipTurn,
  undoLastResult,
} from '@/lib/store/bingo';
import { BINGO_SIZES } from '@/lib/bingo';
import {
  KothError,
  createGame,
  deleteGame,
  dismissKothEntry,
  drawChallenger,
  finishGame,
  resolveChallenge,
  setKothRequestsOpen,
  skipChallenge,
  undoLastChallenge,
} from '@/lib/store/koth';
import {
  RaidError,
  createRaid,
  deleteRaid,
  dismissRaidEntry,
  drawRaider,
  finishRaid,
  resolveRaidTurn,
  setRaidRequestsOpen,
  skipRaidTurn,
  undoLastRaidTurn,
} from '@/lib/store/raid';
import { hp } from '@/lib/raid';
import {
  BattleError,
  createBattle,
  deleteBattle,
  dismissBattleEntry,
  drawBattler,
  finishBattle,
  resolveBattleTurn,
  setBattleRequestsOpen,
  skipBattleTurn,
  undoLastBattleTurn,
} from '@/lib/store/battle';
import { pts, validTeamName } from '@/lib/battle';
import {
  TourneyError,
  createTourney,
  deleteTourney,
  finishTourney,
  forfeitCurrent,
  removeSignup,
  resolveTourneyTurn,
  seedBracket,
  setTourneyRequestsOpen,
  skipTourneyTurn,
  startTourneyBuy,
  undoLastTourneyTurn,
} from '@/lib/store/tourney';
import { TOURNEY_SIZES, x as tx100 } from '@/lib/tourney';
import {
  SplitStealError,
  cancelEvent,
  createEvent,
  drawPairs,
  markPairPaid,
  revealPairs,
} from '@/lib/store/split-steal';
import {
  PLACES,
  XmasRaffleError,
  cancelXmasRaffle,
  closeXmasTickets,
  createXmasRaffle,
  ordinal,
  pullWinner,
  reopenXmasTickets,
  syncXmasTickets,
  undoWinner,
  type Place,
} from '@/lib/store/christmas-raffle';

export type Outcome = { ok: true; message: string } | { ok: false; error: string };

type Staff = { name: string; discordId: string | null; role: AdminRole };

/**
 * Who is asking, established server-side on every call.
 *
 * The role is read from the environment against the session's Discord id, not
 * from anything the browser sent. A form that posts `role=owner` gets nowhere.
 */
async function staff(required: AdminRole | 'any' = 'any'): Promise<Staff | null> {
  if (devBypass()) return { name: 'Local preview', discordId: null, role: 'owner' };

  const session = await auth();
  const discordId = session?.user?.discordId ?? null;
  const role = roleFor(discordId);
  if (!role) return null;
  if (required === 'owner' && role !== 'owner') return null;

  return {
    name: session?.user?.discordUsername ?? session?.user?.name ?? 'Staff',
    discordId,
    role,
  };
}

const DENIED: Outcome = { ok: false, error: 'You are not authorised to do that.' };

/* -------------------------------------------------------------------------- */
/* Kick chat                                                                  */
/* -------------------------------------------------------------------------- */

/** Forget the Kick account the site writes in chat as. Connecting is /api/kick/bot. */
export async function disconnectKickChat(): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;
  const username = await connectedBot();
  await disconnectBot();
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'kick.bot_disconnected',
    target: username ?? undefined,
    detail: {},
  });
  revalidatePath('/admin/settings');
  return { ok: true, message: 'Disconnected.' };
}

/* -------------------------------------------------------------------------- */
/* Razed links                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Approving a Razed link.
 *
 * There is no technical backstop here — Razed exposes nothing that proves
 * ownership — so this is a mod's judgement being recorded, and the audit row is
 * the only thing that makes a bad call traceable rather than deniable. A
 * flagged request is the shape of an impersonation attempt and should never be
 * approved without a message from that person in Discord.
 */
export async function approveRazedLink(userId: number, username: string): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  await approveLink(userId, who.name);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'razed.link.approved',
    target: String(userId),
    detail: { username },
  });

  revalidatePath('/admin');
  return { ok: true, message: `Approved ${username}.` };
}

export async function rejectRazedLink(
  userId: number,
  username: string,
  reason: string,
): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  await rejectLink(userId, who.name, reason || 'Not approved');
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'razed.link.rejected',
    target: String(userId),
    detail: { username, reason },
  });

  revalidatePath('/admin');
  return { ok: true, message: `Rejected ${username}.` };
}

/* -------------------------------------------------------------------------- */
/* Payouts                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Marking a milestone claim paid.
 *
 * The site moves no money — this records that Matty has already sent the tip on
 * Razed by hand. Which is why it is a separate, deliberate action rather than
 * something that happens when a claim is approved.
 */
export async function markPaid(claimId: number, who_: string, amount: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  await markClaimPaid(claimId, who.name);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'milestone.paid',
    target: String(claimId),
    detail: { user: who_, amount },
  });

  revalidatePath('/admin/payouts');
  revalidatePath('/admin');
  return { ok: true, message: `${who_} marked paid.` };
}

export async function holdClaim(claimId: number, user: string): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  await rejectClaim(claimId, who.name);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'milestone.rejected',
    target: String(claimId),
    detail: { user },
  });

  revalidatePath('/admin/payouts');
  revalidatePath('/admin');
  return { ok: true, message: `${user}'s claim held.` };
}

/* -------------------------------------------------------------------------- */
/* Redemptions                                                                */
/* -------------------------------------------------------------------------- */

export async function resolveOrder(
  redemptionId: number,
  status: 'approved' | 'fulfilled' | 'rejected',
  reason?: string,
): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  // Rejection refunds through a normal ledger entry rather than an adjustment,
  // so the member's history reads as "spent, then refunded" rather than
  // "someone edited my balance".
  const result = await resolveRedemption({
    id: redemptionId,
    status,
    handledBy: who.name,
    reason,
  });
  if (!result.ok) return { ok: false, error: result.error };

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: `redemption.${status}`,
    target: String(redemptionId),
    detail: { reason },
  });

  revalidatePath('/admin');
  return { ok: true, message: `Order ${status}.` };
}

/* -------------------------------------------------------------------------- */
/* Raffles                                                                    */
/* -------------------------------------------------------------------------- */

/** Drawing a raffle. Irreversible, and it publishes the committed seed. */
export async function draw(raffleId: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  const result = await drawRaffle(raffleId, who.name);
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.error === 'no-entries'
          ? 'Nobody entered, so there is nobody to draw.'
          : result.error === 'already-drawn'
            ? 'That raffle has already been drawn.'
            : 'That raffle could not be found.',
    };
  }

  revalidatePath('/admin/raffles');
  revalidatePath('/raffles');
  return {
    ok: true,
    message: `${result.winnerUsername} won, from ${result.entryCount} entries. Seed revealed.`,
  };
}

export async function closeRaffle(raffleId: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  await setRaffleStatus(raffleId, 'closed');
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'raffle.closed',
    target: String(raffleId),
  });

  revalidatePath('/admin/raffles');
  revalidatePath('/raffles');
  return { ok: true, message: 'Entries closed.' };
}

/* -------------------------------------------------------------------------- */
/* Razed sync and the month freeze                                            */
/* -------------------------------------------------------------------------- */

export async function syncRazed(): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  const month = await syncMonth();
  const result = await syncLifetime();
  if (!month.ok) return { ok: false, error: `Sync failed: ${month.detail}` };
  if (!result.ok) return { ok: false, error: `Sync failed: ${result.detail}` };

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'razed.synced',
    detail: { rows: result.rowCount, monthRows: month.rowCount },
  });

  revalidatePath('/admin/razed');
  revalidatePath('/milestones');
  return {
    ok: true,
    message: `Synced ${result.rowCount} wagerers, ${month.rowCount} of them active this month.`,
  };
}

/**
 * Freezing the month.
 *
 * This is the moment the archive stops being a live query. The standings are
 * read once and stored, and from then on that month renders from the stored
 * rows — so a later restatement by Razed cannot move a board somebody has
 * already been paid against.
 */
/**
 * What a frozen board's Razed snapshot is filed under.
 *
 * A board covering a whole calendar month is keyed by that month. Any other
 * window is keyed by its dates instead: filing a fortnight under "2026-09" would
 * make half a month read as a whole one to anything looking at the raw figures.
 */
function snapshotKey(startsAt: string, endsAt: string): string {
  return isWholeCalendarMonth(startsAt, endsAt)
    ? startsAt.slice(0, 7)
    : `${startsAt.slice(0, 10)}_${endsAt.slice(0, 10)}`;
}

export async function freezeMonth(): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const period = await currentPeriod('monthly');
  if (!period) return { ok: false, error: 'No monthly period is open.' };

  const feed = await fetchRazedLeaderboard({
    from: period.startsAt.slice(0, 10),
    to: period.endsAt.slice(0, 10),
    // Everyone who wagered, not the first page of 100: the frozen rows are the
    // permanent record, and the archive shows every position from them.
    top: 10_000,
  });
  if (!feed.ok) {
    return {
      ok: false,
      error: `Razed could not be read (${feed.detail}). Nothing has been frozen — freezing a board we cannot see would archive an empty month.`,
    };
  }

  /**
   * Frozen with the real usernames.
   *
   * Payouts are sent by hand as tips on Razed, and a masked name cannot be
   * tipped — a frozen board without them is a payout list that has to be
   * cross-referenced against another screen before it can be used.
   *
   * This does not reach the public archive: `/leaderboard` renders frozen
   * standings on the server and prints `maskedUsername`, and `toUiPeriod`
   * drops the standings entirely before anything is handed to a client
   * component, so the name is never serialised into a page.
   */
  const standings = toBoardRows(
    feed.rows,
    (rank) => prizeForRank(period.tiers, rank),
    { reveal: true },
  );
  const froze = await freezeStandings(period.id, standings);
  if (!froze) return { ok: false, error: 'That period was already frozen.' };

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'leaderboard.frozen',
    target: String(period.id),
    detail: { rows: standings.length, paid: standings.filter((r) => r.prize > 0).length },
  });

  // The snapshot is kept alongside the frozen standings so the raw figures
  // behind the archive survive too.
  await syncPeriod(
    snapshotKey(period.startsAt, period.endsAt),
    period.startsAt.slice(0, 10),
    period.endsAt.slice(0, 10),
  );

  revalidatePath('/admin/leaderboard');
  revalidatePath('/admin/payouts');
  revalidatePath('/leaderboard');
  return {
    ok: true,
    message: `Frozen. ${standings.filter((r) => r.prize > 0).length} payouts queued.`,
  };
}

/**
 * Add a finished month's results to the archive, so Champion and Podium have a
 * board to read for a month the site never froze. See `recordPastBoard`: it queues
 * no payouts and opens no claims.
 */
export async function recordPastMonth(month: string): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { ok: false, error: 'Choose a month.' };

  const [year, monthNumber] = month.split('-').map(Number);
  const startsAt = new Date(Date.UTC(year, monthNumber - 1, 1));
  const nextMonth = Date.UTC(year, monthNumber, 1);
  // The last second of the month, which is what makes it read as a whole month.
  const endsAt = new Date(nextMonth - 1000);
  if (nextMonth > Date.now()) {
    return { ok: false, error: 'That month has not finished yet.' };
  }

  const feed = await fetchRazedLeaderboard({
    from: startsAt.toISOString().slice(0, 10),
    to: endsAt.toISOString().slice(0, 10),
    top: 10_000,
    revalidate: 0,
  });
  if (!feed.ok) {
    return { ok: false, error: `Razed could not be read (${feed.detail}). Nothing was recorded.` };
  }
  if (feed.rows.length === 0) {
    return { ok: false, error: 'Razed has no wagering under the code for that month.' };
  }

  // With the real names, for the same reason as a freeze: the badge rules match
  // them against Razed links. The public archive only ever prints the masked one.
  const standings = toBoardRows(feed.rows, () => 0, { reveal: true });

  try {
    await recordPastBoard({
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      standings,
      createdBy: who.name,
    });
  } catch (error) {
    if (error instanceof PeriodError) return { ok: false, error: error.message };
    throw error;
  }

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'leaderboard.past-month-recorded',
    target: month,
    detail: { rows: standings.length, top3: standings.slice(0, 3).map((row) => row.username) },
  });

  const { awarded } = await evaluateBadges();

  revalidatePath('/admin/leaderboard');
  revalidatePath('/admin/history');
  revalidatePath('/admin/badges');
  revalidatePath('/leaderboard');
  const top3 = standings.slice(0, 3).map((row) => row.username).join(', ');
  return {
    ok: true,
    message: `Recorded. Top 3: ${top3}. ${awarded} badge${awarded === 1 ? '' : 's'} awarded; a winner with no approved Razed link gets theirs once it is approved. Set what it paid under Leaderboard history.`,
  };
}

/**
 * Close out a frozen month once its winners have been tipped: its claim page
 * closes and it joins the public archive.
 */
export async function markLeaderboardPaid(periodId: number): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;
  if (!Number.isInteger(periodId)) return { ok: false, error: 'Unknown board.' };

  try {
    await markBoardPaid(periodId);
  } catch (error) {
    if (error instanceof PeriodError) return { ok: false, error: error.message };
    throw error;
  }

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'leaderboard.paid',
    target: String(periodId),
  });

  revalidatePath('/admin/payouts');
  revalidatePath('/admin/history');
  revalidatePath(`/admin/history/${periodId}`);
  revalidatePath('/leaderboard');
  revalidatePath(`/leaderboard/${periodId}`);
  revalidatePath('/leaderboard/claim');
  return { ok: true, message: 'Marked as paid. It now shows under Past winners.' };
}

/**
 * Tick one leaderboard winner off as tipped on Razed, or undo a mis-click. Any
 * staff, like a milestone claim; closing the whole board stays with the owner.
 */
export async function markWinnerPaid(
  periodId: number,
  rank: number,
  paid: boolean,
): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  if (!Number.isInteger(periodId) || !Number.isInteger(rank)) {
    return { ok: false, error: 'Unknown winner.' };
  }

  try {
    const winner = await setWinnerPaid(periodId, rank, paid, who.name);
    if (winner) {
      await record_({
        actor: who.name,
        actorDiscordId: who.discordId,
        action: paid ? 'leaderboard.winner.paid' : 'leaderboard.winner.unpaid',
        target: String(periodId),
        detail: { rank, user: winner.username ?? winner.maskedUsername, amount: winner.prize },
      });
    }
  } catch (error) {
    if (error instanceof PeriodError) return { ok: false, error: error.message };
    throw error;
  }

  revalidatePath('/admin/payouts');
  return { ok: true, message: paid ? 'Marked paid.' : 'Marked as not paid.' };
}

/* -------------------------------------------------------------------------- */
/* Milestone tiers                                                            */
/* -------------------------------------------------------------------------- */

export async function saveTier(formData: FormData): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const id = Number(formData.get('id')) || undefined;
  const name = String(formData.get('name') ?? '').trim();
  const threshold = Number(formData.get('threshold'));
  const reward = Number(formData.get('reward'));
  const active = formData.get('active') !== 'off';

  if (!name) return { ok: false, error: 'Give the tier a name.' };

  if (!Number.isFinite(threshold) || threshold <= 0) {
    return { ok: false, error: 'Threshold must be a positive number.' };
  }
  if (!Number.isFinite(reward) || reward < 0) {
    return { ok: false, error: 'Reward must be zero or more.' };
  }

  await upsertTier({ id, name, threshold, reward, active });
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: id ? 'milestone.tier.updated' : 'milestone.tier.created',
    target: String(id ?? threshold),
    detail: { name, threshold, reward, active },
  });

  revalidatePath('/admin/milestones');
  revalidatePath('/milestones');
  return { ok: true, message: 'Tier saved. Existing claims are untouched.' };
}

/**
 * Removing a tier.
 *
 * Refused once anybody has claimed it. At that point the row is referenced by
 * a claim, which is the record of money that has already been sent, and
 * deleting it would erase the evidence behind a payout. The caller is pointed
 * at deactivating instead, which takes the tier off the ladder and leaves
 * every claim intact — the same move migration 009 made for the tiers the
 * current ladder replaced.
 */
export async function removeTier(tierId: number, name: string): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  try {
    await deleteMilestoneTier(tierId);
  } catch (error) {
    if (error instanceof TierInUse) {
      return {
        ok: false,
        error: `${name} has ${error.claims} claim${error.claims === 1 ? '' : 's'} against it, so it cannot be deleted. Switch it off instead — it leaves the ladder and the claims stay.`,
      };
    }
    throw error;
  }

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'milestone.tier.deleted',
    target: String(tierId),
    detail: { name },
  });

  revalidatePath('/admin/milestones');
  revalidatePath('/milestones');
  return { ok: true, message: `Deleted ${name}.` };
}

/** Take a tier off the ladder without destroying the claims against it. */
export async function toggleTier(tierId: number, active: boolean, name: string): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  await setTierActive(tierId, active);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: active ? 'milestone.tier.enabled' : 'milestone.tier.disabled',
    target: String(tierId),
    detail: { name },
  });

  revalidatePath('/admin/milestones');
  revalidatePath('/milestones');
  return {
    ok: true,
    message: active ? `${name} is back on the ladder.` : `${name} is off the ladder. Claims kept.`,
  };
}

/* -------------------------------------------------------------------------- */
/* The lifetime milestone list                                                */
/* -------------------------------------------------------------------------- */

function revalidateLifetime(userId: number): void {
  revalidatePath('/admin/milestones');
  revalidatePath(`/admin/users/${userId}`);
  revalidatePath('/milestones');
}

/**
 * Put someone on the lifetime ladder, or take them off it.
 *
 * Owner-only for the same reason the tiers are: this decides what a member can
 * be paid. Removing someone does not touch their claims, and adding them back
 * restores their lifetime ladder exactly as it was.
 */
export async function setLifetimeMember(
  userId: number,
  username: string,
  on: boolean,
): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  if (on) {
    const added = await grantLifetime(userId, who.name);
    if (!added) return { ok: true, message: `${username} is already on the lifetime list.` };
  } else {
    await revokeLifetime(userId);
  }

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: on ? 'milestone.lifetime.added' : 'milestone.lifetime.removed',
    target: String(userId),
    detail: { username },
  });

  revalidateLifetime(userId);
  return {
    ok: true,
    message: on
      ? `${username} is on the lifetime ladder.`
      : `${username} is back on the monthly ladder.`,
  };
}

/**
 * Who a part-typed name might mean, for the add box's dropdown. Behind the same
 * gate as adding, because it answers questions about members' linked accounts.
 */
export async function searchLifetimeCandidates(
  query: string,
): Promise<{ ok: true; matches: MemberMatch[] } | { ok: false; error: string }> {
  const who = await staff('owner');
  if (!who) return { ok: false, error: 'Only the owner can add people to the lifetime list.' };
  return { ok: true, matches: await searchMembers(query) };
}

/** The same, starting from a name typed into the list's add box. */
export async function addLifetimeByHandle(handle: string): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const wanted = handle.trim();
  if (!wanted) return { ok: false, error: 'Type a username or Discord id.' };

  const matches = await findMembersByHandle(wanted);
  if (matches.length === 0) {
    return {
      ok: false,
      error: `No account matches "${wanted}" exactly. They have to have signed in to the site once.`,
    };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      error: `"${wanted}" matches more than one account. Use their Discord id, or add them from their member page.`,
    };
  }

  return setLifetimeMember(matches[0].userId, matches[0].username, true);
}

/* -------------------------------------------------------------------------- */
/* Badges                                                                     */
/* -------------------------------------------------------------------------- */

export async function grantBadge(userId: number, slug: string): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  await award(userId, slug);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'badge.granted',
    target: String(userId),
    detail: { slug },
  });

  revalidatePath('/admin/badges');
  return { ok: true, message: 'Badge granted.' };
}

export async function revokeBadge(userId: number, slug: string): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  await revoke(userId, slug);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'badge.revoked',
    target: String(userId),
    detail: { slug },
  });

  revalidatePath('/admin/badges');
  return { ok: true, message: 'Badge revoked.' };
}

/**
 * Re-evaluate every badge rule and award what has been earned.
 *
 * Safe to run as often as anybody likes: awarding a badge already held is a
 * no-op, so the figure reported back is genuinely what was newly earned. The
 * sweep never takes a badge away — that stays `revokeBadge`, by hand, with a
 * name against it in the audit log.
 */
export async function sweepBadges(): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  const report = await evaluateBadges();

  // Only a sweep that changed something is worth a row. A five-minute cron
  // writing "awarded 0" for ever would bury the grants that matter.
  if (report.awarded > 0) {
    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'badge.swept',
      detail: {
        awarded: report.awarded,
        rules: report.rules.filter((r) => r.status === 'evaluated' && r.awarded > 0),
      },
    });
  }

  const skipped = report.rules.filter((r) => r.status === 'no-data');
  revalidatePath('/admin/badges');
  revalidatePath('/profile');

  return {
    ok: true,
    message:
      report.awarded === 0
        ? `Nothing new to award.${skipped.length ? ` ${skipped.length} rule${skipped.length === 1 ? '' : 's'} had no data to read.` : ''}`
        : `Awarded ${report.awarded} badge${report.awarded === 1 ? '' : 's'}.${skipped.length ? ` ${skipped.length} rule${skipped.length === 1 ? '' : 's'} had no data to read.` : ''}`,
  };
}

/** The same rules against one account, from the member screen. */
export async function recheckBadges(userId: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  const report = await evaluateBadges([userId]);
  if (report.awarded > 0) {
    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'badge.rechecked',
      target: String(userId),
      detail: { awarded: report.awarded },
    });
  }

  revalidatePath(`/admin/users/${userId}`);
  return {
    ok: true,
    message:
      report.awarded === 0
        ? 'Already holds everything the rules award.'
        : `Awarded ${report.awarded} badge${report.awarded === 1 ? '' : 's'}.`,
  };
}

/* -------------------------------------------------------------------------- */
/* Raffles — creating one                                                     */
/* -------------------------------------------------------------------------- */

/**
 * A URL-safe slug from the title.
 *
 * Derived rather than typed, because it is the public URL and a mod should not
 * have to think about it. A collision is reported rather than silently
 * suffixed: two raffles called "PS5" where one quietly became "ps5-2" is how
 * the wrong one gets linked in Discord.
 */
function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * Creating a raffle.
 *
 * `createRaffle` commits the draw seed and publishes its hash in the same
 * statement that opens the raffle, so entry cannot begin before the outcome is
 * committed to. That is the whole fairness argument, and it is the reason this
 * is one action rather than a create-then-open pair a mod could interleave
 * with entries.
 *
 * Owner-only. Everything a raffle does — take coins, pick a winner, owe
 * somebody a prize — is Matty's to answer for, and mods keep close and draw.
 */
export async function addRaffle(formData: FormData): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const title = String(formData.get('title') ?? '').trim();
  const valueLabel = String(formData.get('valueLabel') ?? '').trim();
  const description = String(formData.get('description') ?? '').trim();
  const symbol = String(formData.get('symbol') ?? '').trim() || '✦';
  const closesAt = String(formData.get('closesAt') ?? '').trim();
  const cost = Number(formData.get('cost') ?? 0);
  const maxEntries = Number(formData.get('maxEntries') ?? 1);
  const slug = slugify(String(formData.get('slug') ?? '') || title);

  if (!title) return { ok: false, error: 'Give the raffle a title.' };
  if (!slug) return { ok: false, error: 'That title has no letters or numbers to make a URL from.' };
  if (!valueLabel) {
    return { ok: false, error: 'Say what it is worth — it is the first thing people read.' };
  }
  if (!Number.isInteger(cost) || cost < 0) {
    return { ok: false, error: 'Entry cost must be a whole number of coins, or zero for free.' };
  }
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    return { ok: false, error: 'Max entries must be at least one.' };
  }
  if (!closesAt) return { ok: false, error: 'Set a closing time.' };

  const closes = new Date(closesAt);
  if (Number.isNaN(closes.getTime())) {
    return { ok: false, error: 'That closing time is not a date.' };
  }
  // A raffle that opens already closed takes no entries and cannot be drawn,
  // and the mistake is invisible until somebody asks why nobody has entered.
  if (closes.getTime() <= Date.now()) {
    return { ok: false, error: 'That closing time has already passed.' };
  }

  try {
    const raffle = await createRaffle({
      slug,
      title,
      valueLabel,
      description,
      symbol,
      cost,
      maxEntries,
      closesAt: closes.toISOString(),
    });

    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'raffle.created',
      target: String(raffle.id),
      detail: { slug, title, cost, maxEntries, closesAt: closes.toISOString() },
    });

    revalidatePath('/admin/raffles');
    revalidatePath('/raffles');
    return {
      ok: true,
      message: `"${title}" is open at /raffles/${slug}. The seed hash is published; the seed stays sealed until the draw.`,
    };
  } catch (error) {
    // The slug is unique in the database, which is what actually prevents a
    // duplicate — this turns that constraint into a sentence.
    const message = error instanceof Error ? error.message : '';
    if (message.includes('raffles_slug_key') || message.includes('duplicate key')) {
      return { ok: false, error: `A raffle already uses the URL "${slug}". Give this one a different title or slug.` };
    }
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Store — the catalogue                                                      */
/* -------------------------------------------------------------------------- */

const CATEGORIES: ShopCategory[] = ['entries', 'discord', 'merch', 'stream', 'tips'];

/**
 * Creating or editing a store item.
 *
 * Editing a price is safe by construction: `redemptions` copies the cost onto
 * its own row at the moment of purchase, so changing an item here cannot
 * retroactively alter what anybody paid or what their coin history says.
 *
 * Stock and cooldown are both "blank means unlimited", which is why they are
 * read as empty-string rather than coerced through `Number` — `Number('')` is
 * 0, and an item silently switching from unlimited to out of stock is the bug
 * that shape of parsing always produces.
 */
export async function saveShopItem(formData: FormData): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const rawId = String(formData.get('id') ?? '').trim();
  const id = rawId ? Number(rawId) : null;
  const name = String(formData.get('name') ?? '').trim();
  const description = String(formData.get('description') ?? '').trim();
  const cost = Number(formData.get('cost') ?? 0);
  const category = String(formData.get('category') ?? '') as ShopCategory;
  const rawStock = String(formData.get('stock') ?? '').trim();
  const rawCooldown = String(formData.get('cooldownDays') ?? '').trim();
  const needsReview = formData.get('needsReview') === 'on';
  const active = formData.get('active') === 'on';

  if (!name) return { ok: false, error: 'Give the item a name.' };
  if (!CATEGORIES.includes(category)) return { ok: false, error: 'Pick a category.' };
  if (!Number.isInteger(cost) || cost <= 0) {
    return { ok: false, error: 'An item has to cost a whole number of coins, above zero.' };
  }

  const stock = rawStock === '' ? null : Number(rawStock);
  if (stock !== null && (!Number.isInteger(stock) || stock < 0)) {
    return { ok: false, error: 'Stock must be a whole number, or blank for unlimited.' };
  }

  const cooldownDays = rawCooldown === '' ? null : Number(rawCooldown);
  if (cooldownDays !== null && (!Number.isInteger(cooldownDays) || cooldownDays < 1)) {
    return { ok: false, error: 'Cooldown must be a whole number of days, or blank for none.' };
  }

  try {
    await upsertItem({
      id,
      name,
      description,
      cost,
      category,
      stock,
      cooldownDays,
      needsReview,
      active,
    });
  } catch (error) {
    if (error instanceof ShopError) return { ok: false, error: error.message };
    throw error;
  }

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: id ? 'shop.item.updated' : 'shop.item.created',
    target: id ? String(id) : name,
    detail: { name, cost, category, stock, cooldownDays, needsReview, active },
  });

  revalidatePath('/admin/store');
  revalidatePath('/store');
  return {
    ok: true,
    message: id
      ? `Saved "${name}". Existing orders keep the price they were bought at.`
      : `Added "${name}" at ${coins(cost)}.${active ? '' : ' It is hidden until you switch it live.'}`,
  };
}

/**
 * Deleting an item.
 *
 * Refused the moment anybody has bought it, because a redemption points at the
 * row by id and an order whose item has gone is an order nobody can answer a
 * question about. The button is hidden in that case too, so this refusal is the
 * backstop rather than the explanation — and it names the alternative, which is
 * switching the item off in the edit form.
 */
export async function removeShopItem(itemId: number, name: string): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  try {
    await deleteShopItem(itemId);
  } catch (error) {
    if (error instanceof ItemInUse) {
      return {
        ok: false,
        error: `${name} has ${error.orders} order${error.orders === 1 ? '' : 's'} against it, so it cannot be deleted. Untick "Live in the store" instead — it leaves the shop and the orders stay.`,
      };
    }
    if (error instanceof ShopError) return { ok: false, error: error.message };
    throw error;
  }

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'shop.item.deleted',
    target: String(itemId),
    detail: { name },
  });

  revalidatePath('/admin/store');
  revalidatePath('/store');
  return { ok: true, message: `Deleted "${name}".` };
}

/* -------------------------------------------------------------------------- */
/* Games — the kill switch                                                    */
/* -------------------------------------------------------------------------- */

/**
 * The paths a game switch has to reach, so the screens that show it can be
 * revalidated together. Missing one leaves a cached lobby offering a game the
 * API has already started refusing, which reads to a player as the site being
 * broken rather than the game being off.
 */
/** The slugs a limit may be set for — checked so a posted slug cannot invent one. */
const GAME_SLUGS: GameSlug[] = ['keno', 'dice', 'limbo', 'wheel', 'blackjack', 'baccarat', 'mines', 'chicken'];

/**
 * A ceiling on the ceiling.
 *
 * Not a rule about how the games should play — it is a guard against a typo.
 * A maximum bet entered as 1000000 instead of 100 is a mistake nobody would
 * make on purpose and one that empties a balance in a single round, so the
 * form refuses it rather than asking whether that is really meant.
 */
const MAX_SETTABLE_BET = 100_000;

function revalidateGames(): void {
  revalidatePath('/admin/settings');
  revalidatePath('/games');
  revalidatePath('/games/[slug]', 'page');
  revalidatePath('/');
}

/**
 * Stop every game at once.
 *
 * This is the emergency handle, and the reason it is a stored row rather than
 * a constant: it takes effect on the next request with no deploy and no cache
 * to wait out. `gameIsPlayable` is checked inside both play endpoints, not just
 * the lobby, so flipping this stops bets being accepted rather than merely
 * hiding the buttons.
 *
 * Rounds already in flight are untouched — a blackjack hand mid-deal settles
 * normally. Refusing at the door is the right behaviour; voiding a hand
 * somebody has staked into is not.
 */
export async function killGames(killed: boolean): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  await setGamesKilled(killed, who.name);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: killed ? 'games.killed' : 'games.restored',
  });

  revalidateGames();
  return {
    ok: true,
    message: killed
      ? 'Every game is off. The API refuses new bets from the next request.'
      : 'Games are back on.',
  };
}

/**
 * Switch one game off, leaving the rest running.
 *
 * The narrower handle, and the one that gets used: a paytable that looks wrong
 * on Keno is no reason to stop Dice. The site-wide kill still overrides this —
 * `gameIsPlayable` checks it first — so a game showing "on" here is still off
 * while everything is killed, which the screen says rather than leaving the two
 * switches to contradict each other.
 */
export async function setGameAvailable(slug: GameSlug, enabled: boolean): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  await setGameEnabled(slug, enabled, who.name);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: enabled ? 'game.enabled' : 'game.disabled',
    target: slug,
  });

  revalidateGames();

  // Read back rather than assume: `setGameEnabled` rewrites a list, and the
  // count is the thing worth saying out loud when several are already off.
  const off = await disabledGames();
  return {
    ok: true,
    message: enabled
      ? `${slug} is back on.${off.length ? ` ${off.length} still off.` : ''}`
      : `${slug} is off. Nothing staked in it is affected.`,
  };
}

/**
 * One game's bet limits.
 *
 * Blank restores the shipped default rather than storing a copy of it, so a
 * game that has never been tuned keeps following the figure in `lib/games.ts`
 * when that changes.
 *
 * Enforced in `playRound` and in blackjack's own deal, both of which re-read
 * this every round — so lowering a maximum mid-stream binds the next bet
 * rather than waiting out a cache. The bet rail in the browser is told the
 * same numbers, but that is a courtesy: the server refuses regardless.
 *
 * What this deliberately does not touch is the maths. RTP and paytables stay
 * in code under `npm run check:rtp`, because a hand-edited row there would
 * silently make the advertised 99% untrue — limits are an operational lever,
 * the edge is not.
 */
export async function saveGameLimits(formData: FormData): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const slug = String(formData.get('slug') ?? '') as GameSlug;
  if (!GAME_SLUGS.includes(slug)) return { ok: false, error: 'Unknown game.' };

  const raw = (key: string) => String(formData.get(key) ?? '').trim();
  const parse = (value: string, label: string): number | null | 'bad' => {
    if (value === '') return null;
    const n = Number(value);
    if (!Number.isInteger(n) || n <= 0) return 'bad';
    if (n > MAX_SETTABLE_BET) return 'bad';
    void label;
    return n;
  };

  const minBet = parse(raw('minBet'), 'minimum');
  const maxBet = parse(raw('maxBet'), 'maximum');

  if (minBet === 'bad' || maxBet === 'bad') {
    return {
      ok: false,
      error: `Limits must be whole numbers of coins between 1 and ${coins(MAX_SETTABLE_BET)}, or blank for the default.`,
    };
  }
  if (minBet != null && maxBet != null && maxBet < minBet) {
    return { ok: false, error: 'The maximum cannot be below the minimum.' };
  }

  await setGameLimits(slug, { minBet, maxBet }, who.name);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'game.limits.set',
    target: slug,
    detail: { minBet, maxBet },
  });

  revalidateGames();
  const cleared = minBet == null && maxBet == null;
  return {
    ok: true,
    message: cleared
      ? `${slug} is back on the default limits.`
      : `${slug}: ${minBet ?? 'default'}–${maxBet ?? 'default'} MC per round.`,
  };
}

/* -------------------------------------------------------------------------- */
/* Clips                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Adding a clip.
 *
 * Everything below was already in `lib/store/clips.ts` — the URL parsing, the
 * pin cap, the big-win validation — and had no caller, so the carousel could
 * only be filled by writing SQL by hand. This is the screen's half of it.
 *
 * New clips default to draft. Nothing reaches the public site until somebody
 * publishes it, which is what stops the wall filling with filler inside a week.
 */
export async function addClip(formData: FormData): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  const kind = formData.get('kind') === 'big_win' ? 'big_win' : 'clip';
  const url = String(formData.get('url') ?? '').trim();
  const title = String(formData.get('title') ?? '').trim();
  const slotName = String(formData.get('slotName') ?? '').trim();
  const occurredAt = String(formData.get('occurredAt') ?? '').trim();
  const publish = formData.get('publish') === 'on';
  const pinned = formData.get('pinned') === 'on';
  // Only a big win can be a max win: the tag sits beside the multiplier, and a
  // plain clip has neither.
  const maxWin = kind === 'big_win' && formData.get('maxWin') === 'on';

  if (!url) return { ok: false, error: 'Paste the clip URL.' };
  if (!title) return { ok: false, error: 'Give it a title — it is what people read.' };

  const bet = formData.get('bet') ? Number(formData.get('bet')) : null;
  const payout = formData.get('payout') ? Number(formData.get('payout')) : null;

  if (kind === 'big_win') {
    if (!Number.isFinite(bet ?? NaN) || (bet ?? 0) <= 0) {
      return { ok: false, error: 'A big win needs a bet above zero.' };
    }
    if (!Number.isFinite(payout ?? NaN) || (payout ?? 0) <= 0) {
      return { ok: false, error: 'A big win needs a payout above zero.' };
    }
  }

  try {
    const clip = await createClip({
      kind,
      url,
      title,
      status: publish ? 'published' : 'draft',
      pinned,
      slotName: slotName || null,
      bet: kind === 'big_win' ? bet : null,
      payout: kind === 'big_win' ? payout : null,
      maxWin,
      // A date-only input is midday UTC, not midnight: midnight lands on the
      // previous day for anyone west of Greenwich and the clip sorts wrong.
      occurredAt: occurredAt ? new Date(`${occurredAt}T12:00:00Z`).toISOString() : undefined,
      addedBy: who.name,
    });

    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'clip.added',
      target: clip.id,
      detail: { kind, url, title, status: clip.status, pinned, maxWin },
    });

    revalidatePath('/admin/clips');
    revalidatePath('/');
    return {
      ok: true,
      message: publish ? `Published "${clip.title}".` : `Saved "${clip.title}" as a draft.`,
    };
  } catch (error) {
    if (error instanceof ClipError) return { ok: false, error: error.message };
    throw error;
  }
}

/**
 * Re-fetch thumbnails and durations for the Kick clips already stored.
 *
 * Every clip added before the thumbnail was fetched rather than guessed holds
 * a URL with a hardcoded shard segment in it, which 403s — that is the broken
 * image on the home rail. Those rows cannot repair themselves, because the
 * right URL is not derivable from anything they hold, so this asks Kick.
 */
export async function refreshClips(): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  const report = await refreshClipMetadata();

  if (report.fixed > 0) {
    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'clip.metadata.refreshed',
      detail: { checked: report.checked, fixed: report.fixed, failed: report.failed.length },
    });
  }

  revalidatePath('/admin/clips');
  revalidatePath('/');

  const failed = report.failed.length
    ? ` ${report.failed.length} could not be read from Kick — they may be deleted or private.`
    : '';
  return {
    ok: true,
    message:
      report.fixed === 0
        ? `Checked ${report.checked}; nothing needed changing.${failed}`
        : `Fixed ${report.fixed} of ${report.checked}.${failed}`,
  };
}

export async function publishClip(id: string, publish: boolean): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  await setClipStatus(id, publish ? 'published' : 'draft');
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: publish ? 'clip.published' : 'clip.unpublished',
    target: id,
  });

  revalidatePath('/admin/clips');
  revalidatePath('/');
  return { ok: true, message: publish ? 'Published.' : 'Back to draft.' };
}

/**
 * Mark a big win as the slot's ceiling, or take the mark off.
 *
 * Separate from adding the clip because the wall is already full of wins that
 * predate the tag — a flag that could only be set at creation would mean
 * re-adding every one of them to use it.
 */
export async function markClipMaxWin(id: string, maxWin: boolean): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  await setClipMaxWin(id, maxWin);

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: maxWin ? 'clip.max_win.set' : 'clip.max_win.cleared',
    target: id,
  });

  revalidatePath('/admin/clips');
  revalidatePath('/');
  return { ok: true, message: maxWin ? 'Marked as a max win.' : 'Max win mark removed.' };
}

export async function pinClip(id: string, pinned: boolean): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;

  try {
    await setClipPinned(id, pinned);
  } catch (error) {
    if (error instanceof ClipError) return { ok: false, error: error.message };
    throw error;
  }

  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: pinned ? 'clip.pinned' : 'clip.unpinned',
    target: id,
  });

  revalidatePath('/admin/clips');
  revalidatePath('/');
  return { ok: true, message: pinned ? 'Pinned.' : 'Unpinned.' };
}

/** Removing a clip is a delete, so it is owner-only and confirmed in the UI. */
export async function removeClip(id: string, title: string): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  await deleteClip(id);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'clip.deleted',
    target: id,
    detail: { title },
  });

  revalidatePath('/admin/clips');
  revalidatePath('/');
  return { ok: true, message: `Deleted "${title}".` };
}

/**
 * The form-action wrapper for `saveTier`.
 *
 * React's `<form action>` requires a handler returning void, while the action
 * itself returns an Outcome so a client component can report it. Rather than
 * weaken the return type everywhere, the form path revalidates and lets the
 * re-render show the saved values — the page itself is the confirmation.
 */
export async function saveTierForm(formData: FormData): Promise<void> {
  await saveTier(formData);
}

/* -------------------------------------------------------------------------- */
/* Leaderboard periods and prizes                                             */
/* -------------------------------------------------------------------------- */

/**
 * The window a board covers, read from two date fields.
 *
 * Both are read in UTC, because UTC is what gets sent to Razed as `from`/`to`
 * and a window that drifts with the server's timezone would pay the wrong
 * people. The end date is inclusive of its own day — a board ending on the
 * 30th is expected to count everything wagered on the 30th — so it becomes the
 * last second of that date rather than its opening midnight.
 */
function windowFromForm(
  formData: FormData,
): { ok: true; startsAt: Date; endsAt: Date } | { ok: false; error: string } {
  const startValue = String(formData.get('startsAt') ?? '').trim();
  const endValue = String(formData.get('endsAt') ?? '').trim();

  // <input type="date"> gives YYYY-MM-DD.
  const shape = /^\d{4}-\d{2}-\d{2}$/;
  if (!shape.test(startValue) || !shape.test(endValue)) {
    return { ok: false, error: 'Pick a start date and an end date.' };
  }

  const startsAt = new Date(`${startValue}T00:00:00.000Z`);
  const endsAt = new Date(`${endValue}T23:59:59.000Z`);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    return { ok: false, error: 'Those dates could not be read.' };
  }
  // A month of 13 is invalid outright, but a day that does not exist is not:
  // "2026-02-31" parses happily as 3 March. Reading the date back out is what
  // catches that, so a board can never open on a window a couple of days from
  // the one that was asked for.
  if (
    startsAt.toISOString().slice(0, 10) !== startValue ||
    endsAt.toISOString().slice(0, 10) !== endValue
  ) {
    return { ok: false, error: 'Those dates could not be read.' };
  }
  if (endsAt <= startsAt) {
    return { ok: false, error: 'The end date has to come after the start date.' };
  }
  return { ok: true, startsAt, endsAt };
}

/**
 * Open a board.
 *
 * The window is whatever start and end dates are given, not a calendar month:
 * a fortnight promo, a season that runs to the 20th, and the ordinary month are
 * all the same form. Whatever is chosen is what gets sent to Razed and what the
 * public board prints, so the copy and the payout can never disagree.
 * `copyTiers` carries the previous board's prize ladder over, so opening the
 * next one is one click rather than ten.
 *
 * Only one board of a type may be open at once — the store refuses a second,
 * which is what stops two overlapping windows both claiming to be "the board".
 */
export async function openMonthlyPeriod(formData: FormData): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const copyTiers = formData.get('copyTiers') === 'on';
  const window = windowFromForm(formData);
  if (!window.ok) return { ok: false, error: window.error };
  const { startsAt, endsAt } = window;

  try {
    const period = await createPeriod({
      type: 'monthly',
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      copyTiersFromLast: copyTiers,
      createdBy: who.name,
    });

    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'leaderboard.period.opened',
      target: String(period.id),
      detail: { startsAt: period.startsAt, endsAt: period.endsAt, tiers: period.tiers.length },
    });

    revalidatePath('/admin/leaderboard');
    revalidatePath('/leaderboard');
    revalidatePath('/');
    return {
      ok: true,
      message: period.tiers.length
        ? `Board open with ${period.tiers.length} prize tiers copied over.`
        : 'Board open. Add prize tiers below.',
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof PeriodError ? error.message : 'That board could not be opened.',
    };
  }
}

/** Add or edit one prize tier. A tier can cover a rank range, not just one rank. */
export async function savePrizeTier(formData: FormData): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const periodId = Number(formData.get('periodId'));
  const tierId = Number(formData.get('tierId')) || null;
  const rankFrom = Number(formData.get('rankFrom'));
  const rankTo = Number(formData.get('rankTo')) || rankFrom;
  const amount = Number(formData.get('amount'));

  if (!Number.isInteger(periodId)) return { ok: false, error: 'Unknown period.' };

  try {
    await upsertPrizeTier({ periodId, tierId, rankFrom, rankTo, amount, updatedBy: who.name });
    await syncRecordedPrizes(periodId);
    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: tierId ? 'leaderboard.prize.updated' : 'leaderboard.prize.added',
      target: String(periodId),
      detail: { rankFrom, rankTo, amount },
    });

    revalidatePrizePaths(periodId);
    return { ok: true, message: 'Prize saved.' };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof PeriodError ? error.message : 'That prize could not be saved.',
    };
  }
}

export async function removePrizeTier(tierId: number, periodId: number): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  await deleteTier(tierId);
  await syncRecordedPrizes(periodId);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'leaderboard.prize.removed',
    target: String(periodId),
    detail: { tierId },
  });

  revalidatePrizePaths(periodId);
  return { ok: true, message: 'Prize removed.' };
}

/**
 * Every page a prize shows on: the live board and home page, and — for a
 * recorded month, whose prizes can be set after the fact — the archive pages.
 */
function revalidatePrizePaths(periodId: number): void {
  revalidatePath('/admin/leaderboard');
  revalidatePath('/admin/history');
  revalidatePath(`/admin/history/${periodId}`);
  revalidatePath('/leaderboard');
  revalidatePath(`/leaderboard/${periodId}`);
  revalidatePath('/');
}

/** Form-action wrappers: `<form action>` wants a handler returning void. */
export async function openMonthlyPeriodForm(formData: FormData): Promise<void> {
  await openMonthlyPeriod(formData);
}

export async function savePrizeTierForm(formData: FormData): Promise<void> {
  await savePrizeTier(formData);
}

/**
 * Move an open board's window.
 *
 * The store refuses this once a board is frozen: at that point the dates are
 * the question people already answered, and moving them would change what was
 * competed for after the fact.
 */
export async function setPeriodDates(formData: FormData): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const periodId = Number(formData.get('periodId'));
  if (!Number.isInteger(periodId)) return { ok: false, error: 'Unknown period.' };

  const window = windowFromForm(formData);
  if (!window.ok) return { ok: false, error: window.error };
  const { startsAt, endsAt } = window;

  try {
    await updatePeriodDates(periodId, startsAt.toISOString(), endsAt.toISOString());
    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'leaderboard.period.moved',
      target: String(periodId),
      detail: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
    });

    revalidatePath('/admin/leaderboard');
    revalidatePath('/leaderboard');
    revalidatePath('/');
    return { ok: true, message: 'Window moved. The board re-reads Razed for the new dates.' };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof PeriodError ? error.message : 'Those dates could not be set.',
    };
  }
}

/** Discard a board opened by mistake. Refused once it is frozen. */
export async function discardBoard(periodId: number): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  try {
    await discardPeriod(periodId);
    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'leaderboard.period.discarded',
      target: String(periodId),
    });

    revalidatePath('/admin/leaderboard');
    revalidatePath('/leaderboard');
    revalidatePath('/');
    return { ok: true, message: 'Board discarded. You can open the right one now.' };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof PeriodError ? error.message : 'That board could not be discarded.',
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Balances                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * The largest single adjustment allowed.
 *
 * Not a policy about generosity — a guard against a typo. An extra zero on a
 * grant mints coins that then get spent, and unspending them across a store
 * order and three raffle entries is far harder than refusing the keystroke.
 */
const MAX_ADJUSTMENT = 1_000_000;

/**
 * Add or remove coins from an account.
 *
 * Deliberately not an edit of the balance. It writes an ordinary ledger row
 * through the same path every other movement uses, so the balance stays the
 * sum of the ledger and the member can see exactly what happened and who did
 * it — "Adjustment — compensation for the raffle bug", not a number that
 * silently changed overnight.
 *
 * The reason is required because the member reads it.
 */
export async function adjustBalance(formData: FormData): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  const userId = Number(formData.get('userId'));
  const delta = Number(formData.get('delta'));
  const reason = String(formData.get('reason') ?? '').trim();

  if (!Number.isInteger(userId)) return { ok: false, error: 'Unknown account.' };
  if (!Number.isInteger(delta) || delta === 0) {
    return { ok: false, error: 'Enter a whole number of coins, positive or negative.' };
  }
  if (Math.abs(delta) > MAX_ADJUSTMENT) {
    return {
      ok: false,
      error: `That is over the ${coins(MAX_ADJUSTMENT)} limit for one adjustment. Check the figure.`,
    };
  }
  if (!reason) {
    return { ok: false, error: 'Give a reason — the member sees it in their coin history.' };
  }

  const before = await balanceOf(userId);

  try {
    const after = await record({
      userId,
      delta,
      kind: 'adjustment',
      reason: `Adjustment — ${reason}`,
    });

    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: delta > 0 ? 'balance.granted' : 'balance.deducted',
      target: String(userId),
      detail: { delta, reason, before: before.balance, after: after.balance },
    });

    revalidatePath('/admin/users');
    return {
      ok: true,
      message: `${delta > 0 ? 'Added' : 'Removed'} ${coins(Math.abs(delta))} — balance is now ${coins(after.balance)}.`,
    };
  } catch (error) {
    if (error instanceof InsufficientCoins) {
      return {
        ok: false,
        error: `They only have ${coins(error.balance)}. A balance cannot go negative.`,
      };
    }
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Bonus hunts                                                                */
/* -------------------------------------------------------------------------- */

/** Mods may put up a guess-the-balance prize to this size; owners, any size. */
const MOD_GTB_PRIZE_CAP = 500;
const MAX_HUNT_MONEY = 10_000_000;

function revalidateHunt(): void {
  revalidatePath('/admin/hunt');
  revalidatePath('/hunt');
}

/** A money figure from a form: non-negative, at most two decimal places. */
function moneyField(value: FormDataEntryValue | null): number | null {
  const text = String(value ?? '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const amount = Number(text);
  return amount <= MAX_HUNT_MONEY ? amount : null;
}

/**
 * Every hunt action has the same shape — staff check, one store call, audit,
 * revalidate — and the same failure: a HuntError is a sentence for the mod,
 * anything else is a bug and is rethrown.
 */
async function huntAction(
  action: string,
  target: string,
  detail: Record<string, unknown>,
  run: () => Promise<string>,
): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const message = await run();
    await record_({ actor: who.name, actorDiscordId: who.discordId, action, target, detail });
    revalidateHunt();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof HuntError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function startHunt(formData: FormData): Promise<Outcome> {
  const title = String(formData.get('title') ?? '').trim();
  const startCost = moneyField(formData.get('startCost'));
  if (!title) return { ok: false, error: 'Give the hunt a name.' };
  if (startCost == null) return { ok: false, error: 'Enter the start balance, e.g. 1000 or 1000.50.' };
  return huntAction('hunt.created', title, { startCost }, async () => {
    await createHunt({ title, startCost });
    return `"${title}" is live. Chat can !sr now.`;
  });
}

export async function saveHunt(formData: FormData): Promise<Outcome> {
  const huntId = Number(formData.get('huntId'));
  const title = String(formData.get('title') ?? '').trim();
  const startCost = moneyField(formData.get('startCost'));
  if (!title) return { ok: false, error: 'Give the hunt a name.' };
  if (startCost == null) return { ok: false, error: 'Enter the start balance, e.g. 1000 or 1000.50.' };
  return huntAction('hunt.edited', String(huntId), { title, startCost }, async () => {
    await updateHunt(huntId, { title, startCost });
    return 'Saved.';
  });
}

export async function moveHunt(huntId: number, next: HuntStatus): Promise<Outcome> {
  return huntAction('hunt.status', String(huntId), { next }, async () => {
    await setHuntStatus(huntId, next);
    return next === 'opening'
      ? 'Opening. Requests are closed and guessing is locked.'
      : next === 'finished'
        ? 'Hunt finished. Settle guess the balance to pay the winner.'
        : 'Back to collecting.';
  });
}

export async function toggleRequests(huntId: number, open: boolean): Promise<Outcome> {
  return huntAction('hunt.requests', String(huntId), { open }, async () => {
    await setRequestsOpen(huntId, open);
    return open ? '!sr is open.' : '!sr is closed.';
  });
}

export async function openGuessing(formData: FormData): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const huntId = Number(formData.get('huntId'));
  const prize = Number(formData.get('prize') ?? 0);
  if (!Number.isInteger(prize) || prize < 0 || prize > MAX_ADJUSTMENT) {
    return { ok: false, error: 'The prize is a whole number of coins, or zero.' };
  }
  if (who.role !== 'owner' && prize > MOD_GTB_PRIZE_CAP) {
    return { ok: false, error: `Prizes over ${coins(MOD_GTB_PRIZE_CAP)} MC need an owner.` };
  }
  return huntAction('hunt.gtb.opened', String(huntId), { prize }, async () => {
    await setGuessing(huntId, 'open', prize);
    return `Guessing is open${prize ? ` for ${coins(prize)} MC` : ''}. Chat types !gtb <amount>.`;
  });
}

export async function lockGuessing(huntId: number): Promise<Outcome> {
  return huntAction('hunt.gtb.locked', String(huntId), {}, async () => {
    await setGuessing(huntId, 'locked');
    return 'Guessing is locked.';
  });
}

export async function addHuntBonus(formData: FormData): Promise<Outcome> {
  const huntId = Number(formData.get('huntId'));
  const bet = moneyField(formData.get('bet'));
  const slotId = Number(formData.get('slotId')) || null;
  const requestId = Number(formData.get('requestId')) || null;
  const name = String(formData.get('name') ?? '').trim();
  const provider = String(formData.get('provider') ?? '').trim();
  if (bet == null || bet <= 0) return { ok: false, error: 'Enter the bet size, e.g. 2 or 0.40.' };
  return huntAction('hunt.bonus.added', String(huntId), { slotId, requestId, name, bet }, async () => {
    await addBonus({ huntId, bet, slotId, requestId, name, provider });
    return 'Added.';
  });
}

export async function saveBonusPayout(formData: FormData): Promise<Outcome> {
  const bonusId = Number(formData.get('bonusId'));
  const raw = String(formData.get('payout') ?? '').trim();
  const payout = raw === '' ? null : moneyField(raw);
  if (raw !== '' && payout == null) return { ok: false, error: 'Enter what it paid, e.g. 246.80.' };
  return huntAction('hunt.bonus.payout', String(bonusId), { payout }, async () => {
    await setPayout(bonusId, payout);
    return payout == null ? 'Cleared.' : 'Saved.';
  });
}

export async function deleteBonus(bonusId: number): Promise<Outcome> {
  return huntAction('hunt.bonus.removed', String(bonusId), {}, async () => {
    await removeBonus(bonusId);
    return 'Removed.';
  });
}

export async function removeHunt(huntId: number): Promise<Outcome> {
  // Filled in by the delete, so the audit row names the hunt that went.
  const detail: Record<string, unknown> = {};
  return huntAction('hunt.deleted', String(huntId), detail, async () => {
    const { title } = await deleteHunt(huntId);
    detail.title = title;
    return `Deleted "${title}".`;
  });
}

export async function dismissSlotRequest(requestId: number): Promise<Outcome> {
  return huntAction('hunt.request.dismissed', String(requestId), {}, async () => {
    await dismissRequest(requestId);
    return 'Dismissed.';
  });
}

/** Settlement writes its own audit row inside the payout transaction. */
export async function settleHunt(huntId: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const result = await settleGuessing(huntId, who.name);
    revalidateHunt();
    if (!result.winner) {
      return {
        ok: true,
        message: `Final balance ${money(result.finalBalance)}. No linked account guessed, so nobody is paid.`,
      };
    }
    return {
      ok: true,
      message: `Final balance ${money(result.finalBalance)}. ${result.winner.name} guessed ${money(result.winner.guess)}${result.paid ? ` and was paid ${coins(result.paid)} MC` : ''}.`,
    };
  } catch (error) {
    if (error instanceof HuntError) return { ok: false, error: error.message };
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Slot catalog                                                               */
/* -------------------------------------------------------------------------- */

/** The add-bonus picker's type-ahead. Staff only, and a handful of rows. */
export async function findSlots(q: string): Promise<Slot[]> {
  const who = await staff();
  if (!who || q.trim().length < 2) return [];
  const { slots } = await searchSlots({ q, sort: 'az', perPage: 8 });
  return slots;
}

export async function syncSlots(): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const result = await syncCatalog();
  if (!result.ok) return { ok: false, error: result.detail };
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'slots.synced',
    detail: { seen: result.seen, total: result.total },
  });
  revalidatePath('/admin/slots');
  revalidatePath('/slots');
  return {
    ok: true,
    message: `Read ${coins(result.seen)} slots from BonusHunt${result.truncated ? ' (stopped at the page limit)' : ''}. The catalog holds ${coins(result.total)}.`,
  };
}

export async function importHuntPictures(): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const result = await importHuntSlots();
  if (!result.ok) return { ok: false, error: result.detail };
  const { hunts, filled, added, missing } = result;
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'slots.hunt-import',
    detail: { hunts, filled, added },
  });
  revalidatePath('/admin/slots');
  revalidatePath('/slots');
  revalidatePath('/hall-of-fame');
  return {
    ok: true,
    message: `Read ${coins(hunts)} hunts: ${coins(filled)} pictures filled in, ${coins(added)} new slots added. ${coins(missing)} slots still have no picture.`,
  };
}

export async function addSlot(formData: FormData): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const name = String(formData.get('name') ?? '');
  const provider = String(formData.get('provider') ?? '');
  const imageUrl = String(formData.get('imageUrl') ?? '').trim() || null;
  const bonusBuy = formData.get('bonusBuy') === 'on' ? true : null;
  try {
    const slot = await addManualSlot({ name, provider, imageUrl, bonusBuy });
    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'slots.added',
      target: String(slot.id),
      detail: { name: slot.name, provider: slot.provider },
    });
    revalidatePath('/admin/slots');
    revalidatePath('/slots');
    return { ok: true, message: `${slot.name} is in the catalog.` };
  } catch (error) {
    if (error instanceof SlotError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function updateSlotImage(slotId: number, imageUrl: string): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  let name: string;
  try {
    name = await setSlotImage(slotId, imageUrl);
  } catch (error) {
    if (error instanceof SlotError) return { ok: false, error: error.message };
    throw error;
  }
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'slots.image-set',
    target: String(slotId),
    detail: { name, imageUrl },
  });
  revalidatePath('/admin/slots');
  revalidatePath('/slots');
  revalidatePath('/hall-of-fame');
  return { ok: true, message: `Picture saved for ${name}.` };
}

export async function removeSlot(slotId: number, name: string): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  await deleteSlot(slotId);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: 'slots.removed',
    target: String(slotId),
    detail: { name },
  });
  revalidatePath('/admin/slots');
  revalidatePath('/slots');
  return { ok: true, message: `Removed ${name}.` };
}

/* -------------------------------------------------------------------------- */
/* Slot bingo                                                                 */
/* -------------------------------------------------------------------------- */

function revalidateBingo(): void {
  revalidatePath('/admin/bingo');
  revalidatePath('/bingo');
}

/** The bingo twin of `huntAction`: a BingoError is a sentence for the mod. */
async function bingoAction(
  action: string,
  target: string,
  detail: Record<string, unknown>,
  run: () => Promise<string>,
): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const message = await run();
    await record_({ actor: who.name, actorDiscordId: who.discordId, action, target, detail });
    revalidateBingo();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof BingoError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function startBingo(formData: FormData): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const title = String(formData.get('title') ?? '').trim();
  const size = Number(formData.get('size'));
  const squarePrize = Number(formData.get('squarePrize') ?? 0);
  if (!title) return { ok: false, error: 'Give the bingo a name.' };
  if (!(BINGO_SIZES as readonly number[]).includes(size)) return { ok: false, error: 'Pick a card size.' };
  if (!Number.isInteger(squarePrize) || squarePrize < 0 || squarePrize > MAX_ADJUSTMENT) {
    return { ok: false, error: 'The prize is a whole number of coins, or zero.' };
  }
  if (who.role !== 'owner' && squarePrize > MOD_GTB_PRIZE_CAP) {
    return { ok: false, error: `Prizes over ${coins(MOD_GTB_PRIZE_CAP)} MC a square need an owner.` };
  }
  return bingoAction('bingo.created', title, { size, squarePrize }, async () => {
    await createCard({ title, size, squarePrize });
    return `"${title}" is live. Chat joins with !sr <slot>.`;
  });
}

export async function toggleBingoRequests(cardId: number, open: boolean): Promise<Outcome> {
  return bingoAction('bingo.requests', String(cardId), { open }, async () => {
    await setBingoRequestsOpen(cardId, open);
    return open ? '!sr is open.' : '!sr is closed.';
  });
}

export async function drawBingo(cardId: number): Promise<Outcome> {
  let detail: Record<string, unknown> = {};
  return bingoAction('bingo.drawn', String(cardId), detail, async () => {
    const draw = await drawTurn(cardId);
    detail = Object.assign(detail, draw);
    return `${draw.viewer} is up: ${draw.slot} on ${draw.square}.`;
  });
}

export async function resolveBingoTurn(formData: FormData): Promise<Outcome> {
  const turnId = Number(formData.get('turnId'));
  const buyCost = moneyField(formData.get('buyCost'));
  const payout = moneyField(formData.get('payout'));
  if (buyCost == null || buyCost <= 0) return { ok: false, error: 'Enter what the bonus buy cost, e.g. 200.' };
  if (payout == null) return { ok: false, error: 'Enter what it paid, e.g. 246.80 (0 if nothing).' };
  return bingoAction('bingo.result', String(turnId), { buyCost, payout }, async () => {
    const r = await resolveTurn(turnId, buyCost, payout);
    if (r.bingo) return `BINGO! ${r.viewer} turned ${r.square} green and completed a line. End the bingo to pay out.`;
    return r.won
      ? `${r.square} is green for ${r.viewer}. Draw the next viewer.`
      : `No profit — ${r.square} stays open. Draw the next viewer.`;
  });
}

export async function skipBingoTurn(turnId: number): Promise<Outcome> {
  return bingoAction('bingo.skipped', String(turnId), {}, async () => {
    await skipTurn(turnId);
    return 'Skipped. The square stays open; draw again.';
  });
}

export async function undoBingoResult(cardId: number): Promise<Outcome> {
  return bingoAction('bingo.undone', String(cardId), {}, async () => {
    const square = await undoLastResult(cardId);
    return `${square} is back in play. Record its result again.`;
  });
}

/** Any recorded call on the card, for a cost and payout typed the wrong way round. */
export async function editBingoTurn(formData: FormData): Promise<Outcome> {
  const turnId = Number(formData.get('turnId'));
  const buyCost = moneyField(formData.get('buyCost'));
  const payout = moneyField(formData.get('payout'));
  if (!Number.isInteger(turnId) || turnId <= 0) return { ok: false, error: 'That call no longer exists.' };
  if (buyCost == null || buyCost <= 0) return { ok: false, error: 'Enter what the bonus buy cost, e.g. 200.' };
  if (payout == null) return { ok: false, error: 'Enter what it paid, e.g. 246.80 (0 if nothing).' };
  return bingoAction('bingo.result.edited', String(turnId), { buyCost, payout }, async () => {
    const r = await correctTurn(turnId, buyCost, payout);
    if (!r.changed) return `Saved ${r.viewer}'s call on ${r.square}.`;
    if (!r.won) return `Saved. ${r.square} is open again.`;
    return r.bingo
      ? `Saved. ${r.square} is green for ${r.viewer}, and the card has BINGO.`
      : `Saved. ${r.square} is green for ${r.viewer}.`;
  });
}

export async function dismissBingoEntry(entryId: number): Promise<Outcome> {
  return bingoAction('bingo.entry.dismissed', String(entryId), {}, async () => {
    await dismissEntry(entryId);
    return 'Removed from the pool.';
  });
}

/** Ending writes its own audit row inside the payout transaction. */
export async function endBingo(cardId: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const r = await finishCard(cardId, who.name);
    revalidateBingo();
    if (r.result === 'stopped') return { ok: true, message: 'Bingo ended without a line, so nobody is paid.' };
    const paid = r.totalPaid
      ? ` Paid ${coins(r.totalPaid)} MC to ${r.paidViewers} line winner${r.paidViewers === 1 ? '' : 's'}.`
      : '';
    const unpaid = r.unpaid.length ? ` Not linked, so not paid: ${r.unpaid.join(', ')}.` : '';
    return { ok: true, message: `BINGO settled.${paid}${unpaid}` };
  } catch (error) {
    if (error instanceof BingoError) return { ok: false, error: error.message };
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* King of the hill                                                           */
/* -------------------------------------------------------------------------- */

function revalidateKoth(): void {
  revalidatePath('/admin/koth');
  revalidatePath('/koth');
}

/** The king of the hill twin of `bingoAction`: a KothError is a sentence for the mod. */
async function kothAction(
  action: string,
  target: string,
  detail: Record<string, unknown>,
  run: () => Promise<string>,
): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const message = await run();
    await record_({ actor: who.name, actorDiscordId: who.discordId, action, target, detail });
    revalidateKoth();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof KothError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function startKoth(formData: FormData): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const title = String(formData.get('title') ?? '').trim();
  const prize = Number(formData.get('prize') ?? 0);
  if (!title) return { ok: false, error: 'Give the game a name.' };
  if (!Number.isInteger(prize) || prize < 0 || prize > MAX_ADJUSTMENT) {
    return { ok: false, error: 'The prize is a whole number of coins, or zero.' };
  }
  if (who.role !== 'owner' && prize > MOD_GTB_PRIZE_CAP) {
    return { ok: false, error: `Prizes over ${coins(MOD_GTB_PRIZE_CAP)} MC need an owner.` };
  }
  return kothAction('koth.created', title, { prize }, async () => {
    await createGame({ title, prize });
    return `"${title}" is live. Chat joins with !sr <slot>.`;
  });
}

export async function toggleKothRequests(gameId: number, open: boolean): Promise<Outcome> {
  return kothAction('koth.requests', String(gameId), { open }, async () => {
    await setKothRequestsOpen(gameId, open);
    return open ? '!sr is open.' : '!sr is closed.';
  });
}

export async function drawKoth(gameId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return kothAction('koth.drawn', String(gameId), detail, async () => {
    const draw = await drawChallenger(gameId);
    Object.assign(detail, draw);
    return `${draw.viewer} is up with ${draw.slot}.`;
  });
}

export async function resolveKothTurn(formData: FormData): Promise<Outcome> {
  const turnId = Number(formData.get('turnId'));
  const buyCost = moneyField(formData.get('buyCost'));
  const payout = moneyField(formData.get('payout'));
  if (buyCost == null || buyCost <= 0) return { ok: false, error: 'Enter what the bonus buy cost, e.g. 200.' };
  if (payout == null) return { ok: false, error: 'Enter what it paid, e.g. 246.80 (0 if nothing).' };
  return kothAction('koth.result', String(turnId), { buyCost, payout }, async () => {
    const r = await resolveChallenge(turnId, buyCost, payout);
    if (!r.crowned) return `${mult(r.multiplier)} falls short of ${mult(r.toBeat)}. The king holds. Draw the next challenger.`;
    return r.previous && r.previous !== r.viewer
      ? `${r.viewer} takes the hill from ${r.previous} with ${mult(r.multiplier)}.`
      : `${r.viewer} holds the hill with ${mult(r.multiplier)}.`;
  });
}

export async function skipKothTurn(turnId: number): Promise<Outcome> {
  return kothAction('koth.skipped', String(turnId), {}, async () => {
    await skipChallenge(turnId);
    return 'Skipped. The hill is unchanged; draw again.';
  });
}

export async function undoKothResult(gameId: number): Promise<Outcome> {
  return kothAction('koth.undone', String(gameId), {}, async () => {
    const viewer = await undoLastChallenge(gameId);
    return `${viewer}'s buy is back in play. Record its result again.`;
  });
}

export async function dismissKothPoolEntry(entryId: number): Promise<Outcome> {
  return kothAction('koth.entry.dismissed', String(entryId), {}, async () => {
    await dismissKothEntry(entryId);
    return 'Removed from the pool.';
  });
}

export async function removeKoth(gameId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return kothAction('koth.deleted', String(gameId), detail, async () => {
    detail.title = await deleteGame(gameId);
    return `Deleted "${detail.title}".`;
  });
}

/** Ending writes its own audit row inside the payout transaction. */
export async function endKoth(gameId: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const r = await finishGame(gameId, who.name);
    revalidateKoth();
    if (!r.king) return { ok: true, message: 'Ended with nobody on the hill, so nobody is paid.' };
    const x = r.multiplier == null ? '' : ` with ${mult(r.multiplier)}`;
    if (r.paid) return { ok: true, message: `${r.king} is king${x}. Paid ${coins(r.paid)} MC.` };
    if (r.unpaid) return { ok: true, message: `${r.king} is king${x}, but their Kick account is not linked, so nothing was paid.` };
    return { ok: true, message: `${r.king} is king${x}.` };
  } catch (error) {
    if (error instanceof KothError) return { ok: false, error: error.message };
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Boss raid                                                                  */
/* -------------------------------------------------------------------------- */

/** The most HP a boss can start with: well past any single buy, short of a typo. */
const MAX_BOSS_HP = 100_000;

function revalidateRaid(): void {
  revalidatePath('/admin/raid');
  revalidatePath('/raid');
}

/** The boss raid twin of `kothAction`: a RaidError is a sentence for the mod. */
async function raidAction(
  action: string,
  target: string,
  detail: Record<string, unknown>,
  run: () => Promise<string>,
): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const message = await run();
    await record_({ actor: who.name, actorDiscordId: who.discordId, action, target, detail });
    revalidateRaid();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof RaidError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function startRaid(formData: FormData): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const boss = String(formData.get('boss') ?? '').trim();
  const maxHp = Number(formData.get('maxHp'));
  const prize = Number(formData.get('prize') ?? 0);
  if (!boss) return { ok: false, error: 'Give the boss a name.' };
  if (boss.length > 60) return { ok: false, error: 'Keep the boss name under 60 characters.' };
  if (!Number.isInteger(maxHp) || maxHp < 1 || maxHp > MAX_BOSS_HP) {
    return { ok: false, error: `HP is a whole number from 1 to ${MAX_BOSS_HP.toLocaleString('en-US')}.` };
  }
  if (!Number.isInteger(prize) || prize < 0 || prize > MAX_ADJUSTMENT) {
    return { ok: false, error: 'The prize is a whole number of coins, or zero.' };
  }
  if (who.role !== 'owner' && prize > MOD_GTB_PRIZE_CAP) {
    return { ok: false, error: `Prizes over ${coins(MOD_GTB_PRIZE_CAP)} MC need an owner.` };
  }
  return raidAction('raid.created', boss, { maxHp, prize }, async () => {
    await createRaid({ boss, maxHp, prize });
    return `${boss} is up with ${maxHp.toLocaleString('en-US')} HP. Chat joins with !sr <slot>.`;
  });
}

export async function toggleRaidRequests(gameId: number, open: boolean): Promise<Outcome> {
  return raidAction('raid.requests', String(gameId), { open }, async () => {
    await setRaidRequestsOpen(gameId, open);
    return open ? '!sr is open.' : '!sr is closed.';
  });
}

export async function drawRaid(gameId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return raidAction('raid.drawn', String(gameId), detail, async () => {
    const draw = await drawRaider(gameId);
    Object.assign(detail, draw);
    return `${draw.viewer} attacks with ${draw.slot}.`;
  });
}

export async function resolveRaid(formData: FormData): Promise<Outcome> {
  const turnId = Number(formData.get('turnId'));
  const buyCost = moneyField(formData.get('buyCost'));
  const payout = moneyField(formData.get('payout'));
  if (buyCost == null || buyCost <= 0) return { ok: false, error: 'Enter what the bonus buy cost, e.g. 200.' };
  if (payout == null) return { ok: false, error: 'Enter what it paid, e.g. 246.80 (0 if nothing).' };
  return raidAction('raid.result', String(turnId), { buyCost, payout }, async () => {
    const r = await resolveRaidTurn(turnId, buyCost, payout);
    if (r.slain) return `${r.viewer} lands the killing blow with ${hp(r.damage)} damage! End the raid to pay out.`;
    return `${r.viewer} hits for ${hp(r.damage)}. The boss has ${hp(r.hpLeft)} HP left. Draw the next raider.`;
  });
}

export async function skipRaid(turnId: number): Promise<Outcome> {
  return raidAction('raid.skipped', String(turnId), {}, async () => {
    await skipRaidTurn(turnId);
    return 'Skipped. The boss is untouched; draw again.';
  });
}

export async function undoRaidResult(gameId: number): Promise<Outcome> {
  return raidAction('raid.undone', String(gameId), {}, async () => {
    const viewer = await undoLastRaidTurn(gameId);
    return `${viewer}'s hit is back in play. Record its result again.`;
  });
}

export async function dismissRaidPoolEntry(entryId: number): Promise<Outcome> {
  return raidAction('raid.entry.dismissed', String(entryId), {}, async () => {
    await dismissRaidEntry(entryId);
    return 'Removed from the pool.';
  });
}

export async function removeRaid(gameId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return raidAction('raid.deleted', String(gameId), detail, async () => {
    detail.boss = await deleteRaid(gameId);
    return `Deleted the raid on ${detail.boss}.`;
  });
}

/** Ending writes its own audit row inside the payout transaction. */
export async function endRaid(gameId: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const r = await finishRaid(gameId, who.name);
    revalidateRaid();
    if (r.result === 'stopped') {
      return { ok: true, message: `Raid ended with the boss on ${hp(r.hpLeft)} HP, so nobody is paid.` };
    }
    if (r.paid) return { ok: true, message: `Boss slain by ${r.killer}. Paid ${coins(r.paid)} MC.` };
    if (r.unpaid) return { ok: true, message: `Boss slain by ${r.killer}, but their Kick account is not linked, so nothing was paid.` };
    return { ok: true, message: `Boss slain by ${r.killer}.` };
  } catch (error) {
    if (error instanceof RaidError) return { ok: false, error: error.message };
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Team battle                                                                */
/* -------------------------------------------------------------------------- */

function revalidateBattle(): void {
  revalidatePath('/admin/battle');
  revalidatePath('/battle');
}

/** The team battle twin of `raidAction`: a BattleError is a sentence for the mod. */
async function battleAction(
  action: string,
  target: string,
  detail: Record<string, unknown>,
  run: () => Promise<string>,
): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const message = await run();
    await record_({ actor: who.name, actorDiscordId: who.discordId, action, target, detail });
    revalidateBattle();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof BattleError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function startBattle(formData: FormData): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const title = String(formData.get('title') ?? '').trim();
  const teamA = String(formData.get('teamA') ?? '').trim();
  const teamB = String(formData.get('teamB') ?? '').trim();
  const rounds = Number(formData.get('rounds'));
  const prize = Number(formData.get('prize') ?? 0);
  if (!title) return { ok: false, error: 'Give the battle a name.' };
  if (!validTeamName(teamA) || !validTeamName(teamB)) {
    return { ok: false, error: 'Team names are one word, letters and numbers only, so chat can type them before a slot.' };
  }
  if (teamA.toLowerCase() === teamB.toLowerCase()) return { ok: false, error: 'The two teams need different names.' };
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 50) return { ok: false, error: 'Buys per team is from 1 to 50.' };
  if (!Number.isInteger(prize) || prize < 0 || prize > MAX_ADJUSTMENT) {
    return { ok: false, error: 'The pot is a whole number of coins, or zero.' };
  }
  if (who.role !== 'owner' && prize > MOD_GTB_PRIZE_CAP) {
    return { ok: false, error: `Pots over ${coins(MOD_GTB_PRIZE_CAP)} MC need an owner.` };
  }
  return battleAction('battle.created', title, { teamA, teamB, rounds, prize }, async () => {
    await createBattle({ title, teamA, teamB, rounds, prize });
    return `"${title}" is live: ${teamA} vs ${teamB}. Chat joins with !sr ${teamA.toLowerCase()} <slot> or !sr ${teamB.toLowerCase()} <slot>.`;
  });
}

export async function toggleBattleRequests(gameId: number, open: boolean): Promise<Outcome> {
  return battleAction('battle.requests', String(gameId), { open }, async () => {
    await setBattleRequestsOpen(gameId, open);
    return open ? '!sr is open.' : '!sr is closed.';
  });
}

export async function drawBattle(gameId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return battleAction('battle.drawn', String(gameId), detail, async () => {
    const draw = await drawBattler(gameId);
    Object.assign(detail, draw);
    return `${draw.viewer} plays for ${draw.team} with ${draw.slot}.`;
  });
}

export async function resolveBattle(formData: FormData): Promise<Outcome> {
  const turnId = Number(formData.get('turnId'));
  const buyCost = moneyField(formData.get('buyCost'));
  const payout = moneyField(formData.get('payout'));
  if (buyCost == null || buyCost <= 0) return { ok: false, error: 'Enter what the bonus buy cost, e.g. 200.' };
  if (payout == null) return { ok: false, error: 'Enter what it paid, e.g. 246.80 (0 if nothing).' };
  return battleAction('battle.result', String(turnId), { buyCost, payout }, async () => {
    const r = await resolveBattleTurn(turnId, buyCost, payout);
    const scoreLine = `${pts(r.total.a)}–${pts(r.total.b)}`;
    if (r.winner) return `+${pts(r.points)} for ${r.team}. ${r.winner} win ${scoreLine}! End the battle to pay the team.`;
    if (r.tiebreak) return `+${pts(r.points)} for ${r.team}. Level at ${scoreLine} — draw a tiebreaker.`;
    return `+${pts(r.points)} for ${r.team}. Score ${scoreLine}. Draw the next player.`;
  });
}

export async function skipBattle(turnId: number): Promise<Outcome> {
  return battleAction('battle.skipped', String(turnId), {}, async () => {
    await skipBattleTurn(turnId);
    return "Skipped. Still the same team's turn; draw again.";
  });
}

export async function undoBattleResult(gameId: number): Promise<Outcome> {
  return battleAction('battle.undone', String(gameId), {}, async () => {
    const viewer = await undoLastBattleTurn(gameId);
    return `${viewer}'s buy is back in play. Record its result again.`;
  });
}

export async function dismissBattlePoolEntry(entryId: number): Promise<Outcome> {
  return battleAction('battle.entry.dismissed', String(entryId), {}, async () => {
    await dismissBattleEntry(entryId);
    return 'Removed from the pool. They stay on their team.';
  });
}

export async function removeBattle(gameId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return battleAction('battle.deleted', String(gameId), detail, async () => {
    detail.title = await deleteBattle(gameId);
    return `Deleted "${detail.title}".`;
  });
}

/** Ending writes its own audit row inside the payout transaction. */
export async function endBattle(gameId: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const r = await finishBattle(gameId, who.name);
    revalidateBattle();
    const scoreLine = `${pts(r.total.a)}–${pts(r.total.b)}`;
    if (!r.winner) return { ok: true, message: `Battle ended at ${scoreLine} before it was decided, so nobody is paid.` };
    const paid = r.paidMembers
      ? ` Paid ${coins(r.share)} MC each to ${r.paidMembers} member${r.paidMembers === 1 ? '' : 's'}.`
      : '';
    const unpaid = r.unpaid.length ? ` Not linked, so not paid: ${r.unpaid.join(', ')}.` : '';
    return { ok: true, message: `${r.winner} win ${scoreLine}.${paid}${unpaid}` };
  } catch (error) {
    if (error instanceof BattleError) return { ok: false, error: error.message };
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Slot tournament                                                            */
/* -------------------------------------------------------------------------- */

function revalidateTourney(): void {
  revalidatePath('/admin/tournament');
  revalidatePath('/tournament');
}

/** The tournament twin of `battleAction`: a TourneyError is a sentence for the mod. */
async function tourneyAction(
  action: string,
  target: string,
  detail: Record<string, unknown>,
  run: () => Promise<string>,
): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const message = await run();
    await record_({ actor: who.name, actorDiscordId: who.discordId, action, target, detail });
    revalidateTourney();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof TourneyError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function startTourney(formData: FormData): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const title = String(formData.get('title') ?? '').trim();
  const size = Number(formData.get('size'));
  const prize = Number(formData.get('prize') ?? 0);
  if (!title) return { ok: false, error: 'Give the tournament a name.' };
  if (!(TOURNEY_SIZES as readonly number[]).includes(size)) return { ok: false, error: 'Pick a bracket size.' };
  if (!Number.isInteger(prize) || prize < 0 || prize > MAX_ADJUSTMENT) {
    return { ok: false, error: 'The prize is a whole number of coins, or zero.' };
  }
  if (who.role !== 'owner' && prize > MOD_GTB_PRIZE_CAP) {
    return { ok: false, error: `Prizes over ${coins(MOD_GTB_PRIZE_CAP)} MC need an owner.` };
  }
  return tourneyAction('tourney.created', title, { size, prize }, async () => {
    await createTourney({ title, size, prize });
    return `Sign-ups for "${title}" are open. Chat enters with !sr <slot>.`;
  });
}

export async function toggleTourneyRequests(gameId: number, open: boolean): Promise<Outcome> {
  return tourneyAction('tourney.requests', String(gameId), { open }, async () => {
    await setTourneyRequestsOpen(gameId, open);
    return open ? '!sr is open.' : '!sr is closed.';
  });
}

export async function removeTourneySignup(entryId: number): Promise<Outcome> {
  return tourneyAction('tourney.signup.removed', String(entryId), {}, async () => {
    await removeSignup(entryId);
    return 'Removed from the sign-ups.';
  });
}

export async function seedTourney(gameId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return tourneyAction('tourney.seeded', String(gameId), detail, async () => {
    const r = await seedBracket(gameId);
    Object.assign(detail, r);
    const left = r.left ? ` ${r.left} sign-up${r.left === 1 ? '' : 's'} missed out.` : '';
    const byes = r.byes ? ` ${r.byes} bye${r.byes === 1 ? '' : 's'} into round 2.` : '';
    return `Bracket seeded: ${r.players} players in a ${r.size}-player bracket.${byes}${left}`;
  });
}

export async function nextTourneyBuy(gameId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return tourneyAction('tourney.buy', String(gameId), detail, async () => {
    const b = await startTourneyBuy(gameId);
    Object.assign(detail, b);
    return `${b.round}: ${b.viewer} plays ${b.slot} against ${b.opponent}.`;
  });
}

export async function resolveTourney(formData: FormData): Promise<Outcome> {
  const turnId = Number(formData.get('turnId'));
  const buyCost = moneyField(formData.get('buyCost'));
  const payout = moneyField(formData.get('payout'));
  if (buyCost == null || buyCost <= 0) return { ok: false, error: 'Enter what the bonus buy cost, e.g. 200.' };
  if (payout == null) return { ok: false, error: 'Enter what it paid, e.g. 246.80 (0 if nothing).' };
  return tourneyAction('tourney.result', String(turnId), { buyCost, payout }, async () => {
    const r = await resolveTourneyTurn(turnId, buyCost, payout);
    if (r.champion) return `${r.viewer} scores ${tx100(r.score)}. ${r.winner} wins the final! End the tournament to crown them.`;
    if (r.winner) return `${r.viewer} scores ${tx100(r.score)}. ${r.winner} goes through.`;
    if (r.tied) return `${r.viewer} scores ${tx100(r.score)} — level! Both buy again.`;
    return `${r.viewer} scores ${tx100(r.score)}. Next buy: their opponent.`;
  });
}

export async function skipTourney(turnId: number): Promise<Outcome> {
  return tourneyAction('tourney.skipped', String(turnId), {}, async () => {
    await skipTourneyTurn(turnId);
    return 'Skipped. Still their turn: they can !sr another slot, or forfeit them.';
  });
}

export async function forfeitTourney(gameId: number, loser: 'a' | 'b'): Promise<Outcome> {
  const detail: Record<string, unknown> = { loser };
  return tourneyAction('tourney.forfeit', String(gameId), detail, async () => {
    const r = await forfeitCurrent(gameId, loser);
    Object.assign(detail, r);
    return `${r.loser} forfeits. ${r.winner} goes through.`;
  });
}

export async function undoTourneyResult(gameId: number): Promise<Outcome> {
  return tourneyAction('tourney.undone', String(gameId), {}, async () => {
    const viewer = await undoLastTourneyTurn(gameId);
    return `${viewer}'s buy is back in play. Record its result again.`;
  });
}

export async function removeTourney(gameId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return tourneyAction('tourney.deleted', String(gameId), detail, async () => {
    detail.title = await deleteTourney(gameId);
    return `Deleted "${detail.title}".`;
  });
}

/** Ending writes its own audit row inside the payout transaction. */
export async function endTourney(gameId: number): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  try {
    const r = await finishTourney(gameId, who.name);
    revalidateTourney();
    if (!r.champion) return { ok: true, message: 'Tournament ended before the final was decided, so nobody is paid.' };
    if (r.paid) return { ok: true, message: `${r.champion} is champion. Paid ${coins(r.paid)} MC.` };
    if (r.unpaid) return { ok: true, message: `${r.champion} is champion, but their Kick account is not linked, so nothing was paid.` };
    return { ok: true, message: `${r.champion} is champion.` };
  } catch (error) {
    if (error instanceof TourneyError) return { ok: false, error: error.message };
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Split or Steal                                                             */
/* -------------------------------------------------------------------------- */

function revalidateSplitSteal(): void {
  revalidatePath('/admin/split-steal');
  revalidatePath('/split-or-steal');
}

/**
 * Staff check, one store call, audit, revalidate. Opening and cancelling an
 * event are owner-only, since they set or call off a cash prize; running one
 * (drawing, revealing, marking paid) is open to mods.
 */
async function splitStealAction(
  required: AdminRole | 'any',
  action: string,
  target: string,
  detail: Record<string, unknown>,
  run: (who: Staff) => Promise<string>,
): Promise<Outcome> {
  const who = await staff(required);
  if (!who) return DENIED;
  try {
    const message = await run(who);
    await record_({ actor: who.name, actorDiscordId: who.discordId, action, target, detail });
    revalidateSplitSteal();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof SplitStealError) return { ok: false, error: error.message };
    throw error;
  }
}

/** Largest prize per pair the form takes, in dollars: a typo guard, not a policy. */
const MAX_SPLIT_STEAL_PRIZE = 10_000;

export async function openSplitSteal(formData: FormData): Promise<Outcome> {
  const title = String(formData.get('title') ?? '').trim() || 'Split or Steal';
  const prizeText = String(formData.get('prize') ?? '').replace(/[$,\s]/g, '');
  const prize = /^\d+(\.\d{1,2})?$/.test(prizeText) ? Number(prizeText) : NaN;
  const pairs = Number(formData.get('pairs'));
  if (title.length > 80) return { ok: false, error: 'Keep the name under 80 characters.' };
  if (!(prize > 0) || prize > MAX_SPLIT_STEAL_PRIZE) {
    return { ok: false, error: `Enter the prize per pair in dollars, e.g. 50 (up to ${money(MAX_SPLIT_STEAL_PRIZE)}).` };
  }
  if (!Number.isInteger(pairs) || pairs < 1 || pairs > 100) return { ok: false, error: 'Pairs is a whole number from 1 to 100.' };
  return splitStealAction('owner', 'splitsteal.opened', title, { prize, pairs }, async (who) => {
    await createEvent({ title, prize, pairs, by: who.name });
    return `"${title}" is open for entries: up to ${pairs} pair${pairs === 1 ? '' : 's'}, ${money(prize)} each.`;
  });
}

export async function drawSplitStealPairs(eventId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return splitStealAction('any', 'splitsteal.drawn', String(eventId), detail, async () => {
    const r = await drawPairs(eventId);
    Object.assign(detail, r);
    const left = r.left ? ` ${r.left} entrant${r.left === 1 ? '' : 's'} missed out.` : '';
    return `Drew ${r.pairs} pair${r.pairs === 1 ? '' : 's'} from ${r.entrants} entrants.${left} Players can now lock in their choice.`;
  });
}

export async function revealSplitSteal(eventId: number, pairId: number | 'all'): Promise<Outcome> {
  const detail: Record<string, unknown> = { pairId };
  return splitStealAction('any', 'splitsteal.revealed', String(eventId), detail, async () => {
    const r = await revealPairs(eventId, pairId);
    Object.assign(detail, r);
    if (r.finished) return 'Revealed. Every pair is out, so the event is finished.';
    return r.revealed === 1 ? 'Pair revealed.' : `${r.revealed} pairs revealed.`;
  });
}

export async function markSplitStealPaid(pairId: number, paid: boolean): Promise<Outcome> {
  return splitStealAction('any', 'splitsteal.paid', String(pairId), { paid }, async () => {
    await markPairPaid(pairId, paid);
    return paid ? 'Marked paid.' : 'Marked unpaid.';
  });
}

export async function cancelSplitSteal(eventId: number): Promise<Outcome> {
  return splitStealAction('owner', 'splitsteal.cancelled', String(eventId), {}, async () => {
    await cancelEvent(eventId);
    return 'Event cancelled. Nobody is paid.';
  });
}

/* -------------------------------------------------------------------------- */
/* Chat leaderboard                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Pays every finished chat week that has not been paid. The scheduled tick
 * does this on its own after Monday 00:00; this is the button for when the
 * scheduler has been quiet. A week already paid is skipped, never paid twice.
 */
export async function settleChatWeeks(): Promise<Outcome> {
  const who = await staff();
  if (!who) return DENIED;
  const settled = await settleFinishedChatWeeks(who.name);
  if (settled.length === 0) return { ok: true, message: 'Nothing to pay: every finished week is already settled.' };
  for (const week of settled) {
    await record_({
      actor: who.name,
      actorDiscordId: who.discordId,
      action: 'chatboard.settled',
      target: week.weekStart,
      detail: { winners: week.winners, paid: week.paid },
    });
  }
  revalidatePath('/admin/chat');
  revalidatePath('/leaderboard/chat');
  const total = settled.reduce((sum, w) => sum + w.paid, 0);
  return {
    ok: true,
    message: `Paid ${settled.length} week${settled.length === 1 ? '' : 's'}: ${coins(total)} MC to ${settled.reduce((n, w) => n + w.winners, 0)} winners.`,
  };
}

/**
 * Stop or restart the chat leaderboard. Stopping ends scoring from the next
 * message; points already earned stand and are paid when their week ends.
 */
export async function stopChatBoard(stopped: boolean): Promise<Outcome> {
  const who = await staff('owner');
  if (!who) return DENIED;

  await setChatBoardStopped(stopped, who.name);
  await record_({
    actor: who.name,
    actorDiscordId: who.discordId,
    action: stopped ? 'chatboard.stopped' : 'chatboard.restarted',
  });
  // The tab and the footer link come and go with it, on every page.
  revalidatePath('/', 'layout');
  return {
    ok: true,
    message: stopped
      ? 'Stopped. Messages no longer score and the public page is hidden.'
      : 'Running again, and the public page is back. Messages score whenever the stream is live.',
  };
}

/* -------------------------------------------------------------------------- */
/* Christmas raffle                                                           */
/* -------------------------------------------------------------------------- */

function revalidateXmas(): void {
  revalidatePath('/admin/christmas');
  revalidatePath('/christmas');
  // The nav carries the raffle while it runs.
  revalidatePath('/', 'layout');
}

/**
 * Staff check, one store call, audit, revalidate. Opening and cancelling are
 * owner-only, since they set or call off the prizes; syncing, closing the
 * tickets and drawing are open to mods, who may be the ones on stream.
 */
async function xmasAction(
  required: AdminRole | 'any',
  action: string,
  target: string,
  detail: Record<string, unknown>,
  run: (who: Staff) => Promise<string>,
): Promise<Outcome> {
  const who = await staff(required);
  if (!who) return DENIED;
  try {
    const message = await run(who);
    await record_({ actor: who.name, actorDiscordId: who.discordId, action, target, detail });
    revalidateXmas();
    return { ok: true, message };
  } catch (error) {
    if (error instanceof XmasRaffleError) return { ok: false, error: error.message };
    throw error;
  }
}

export async function openXmasRaffle(formData: FormData): Promise<Outcome> {
  const title = String(formData.get('title') ?? '').trim() || 'The Christmas Raffle';
  const wagerText = String(formData.get('ticketWager') ?? '').replace(/[$,\s]/g, '');
  const ticketWager = /^\d+(\.\d{1,2})?$/.test(wagerText) ? Number(wagerText) : NaN;
  // One winner, so one prize; the columns keep three slots, the rest left empty.
  const prizes = [String(formData.get('prize1') ?? '').trim(), '', ''] as [string, string, string];
  const prizeNotes = [String(formData.get('note1') ?? '').trim(), '', ''] as [string, string, string];
  const drawText = String(formData.get('drawAt') ?? '').trim();
  const drawAt = drawText ? new Date(`${drawText}T00:00:00Z`) : null;

  if (title.length > 80) return { ok: false, error: 'Keep the name under 80 characters.' };
  if (!(ticketWager >= 1) || ticketWager > 1_000_000) return { ok: false, error: 'Enter the wager per ticket in dollars, e.g. 500.' };
  if (!prizes[0]) return { ok: false, error: 'Fill in the prize.' };
  if (prizes.some((p) => p.length > 40)) return { ok: false, error: 'Keep each prize under 40 characters: the detail goes in the line under it.' };
  if (prizeNotes.some((p) => p.length > 120)) return { ok: false, error: 'Keep each prize detail under 120 characters.' };
  if (drawAt && Number.isNaN(drawAt.getTime())) return { ok: false, error: 'That draw date is not a date.' };

  const period = await currentPeriod('monthly');
  if (!period) return { ok: false, error: 'Open a leaderboard period first: tickets are earned on its board.' };

  return xmasAction('owner', 'xmas.opened', title, { ticketWager, prizes, prizeNotes, periodId: period.id }, async (who) => {
    const raffle = await createXmasRaffle({
      title,
      periodId: period.id,
      ticketWager,
      prizes,
      prizeNotes,
      drawAt: drawAt?.toISOString() ?? null,
      by: who.name,
    });
    const first = await syncXmasTickets(raffle.id);
    const issued = first.ok ? ` First sync issued ${first.issued} tickets to ${first.holders} wagerers.` : ` First sync failed: ${first.error}`;
    return `"${title}" is open: one ticket per ${money(ticketWager)} wagered.${issued}`;
  });
}

export async function syncXmasRaffle(raffleId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return xmasAction('any', 'xmas.synced', String(raffleId), detail, async () => {
    const r = await syncXmasTickets(raffleId);
    if (!r.ok) throw new XmasRaffleError(r.error);
    Object.assign(detail, r);
    return r.issued > 0
      ? `Issued ${r.issued} new ticket${r.issued === 1 ? '' : 's'}. ${r.total} in all, held by ${r.holders}.`
      : `No new tickets. ${r.total} in all, held by ${r.holders}.`;
  });
}

export async function closeXmasRaffleTickets(raffleId: number): Promise<Outcome> {
  const detail: Record<string, unknown> = {};
  return xmasAction('any', 'xmas.closed', String(raffleId), detail, async () => {
    const r = await closeXmasTickets(raffleId);
    detail.total = r.total;
    const warn = r.synced.ok ? '' : ` (The last sync failed, so this is the range as of the previous one: ${r.synced.error})`;
    return `Tickets closed. Draw from #1 to #${r.total}.${warn}`;
  });
}

export async function reopenXmasRaffleTickets(raffleId: number): Promise<Outcome> {
  return xmasAction('owner', 'xmas.reopened', String(raffleId), {}, async () => {
    await reopenXmasTickets(raffleId);
    return 'Tickets reopened. They will keep issuing on every sync.';
  });
}

export async function pullXmasWinner(raffleId: number, place: number, ticketText: string): Promise<Outcome> {
  const ticketNumber = Number(String(ticketText).replace(/[#,\s]/g, ''));
  if (!(PLACES as readonly number[]).includes(place)) return { ok: false, error: 'There is one winner: draw 1st place.' };
  if (!Number.isInteger(ticketNumber) || ticketNumber < 1) return { ok: false, error: 'Enter a ticket number, e.g. 214.' };
  const detail: Record<string, unknown> = { place, ticketNumber };
  return xmasAction('any', 'xmas.winner', String(raffleId), detail, async (who) => {
    const won = await pullWinner({ raffleId, place: place as Place, ticketNumber, by: who.name });
    detail.razedUsername = won.razedUsername;
    detail.wagered = won.wagered;
    return `Ticket #${ticketNumber}, held by ${won.razedUsername}${won.member ? ` (${won.member.username})` : ''}, ${money(won.wagered)} wagered on this board.`;
  });
}

export async function undoXmasWinner(raffleId: number, place: number): Promise<Outcome> {
  if (!(PLACES as readonly number[]).includes(place)) return { ok: false, error: 'There is one winner: draw 1st place.' };
  return xmasAction('any', 'xmas.winner.undone', String(raffleId), { place }, async () => {
    await undoWinner(raffleId, place as Place);
    return 'Winner cleared. Pick another number and pull it.';
  });
}

export async function cancelXmasRaffleAction(raffleId: number): Promise<Outcome> {
  return xmasAction('owner', 'xmas.cancelled', String(raffleId), {}, async () => {
    await cancelXmasRaffle(raffleId);
    return 'Raffle cancelled.';
  });
}
