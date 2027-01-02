/**
 * Game maths and configuration — Master Plan §9.
 *
 * Every game runs at 99% RTP — a 1% house edge, thinner than the plan's
 * original 98%. Keno's ten-pick tables were supplied at that figure and the
 * rest were rescaled to match, so the edge no longer varies with how many
 * numbers you choose.
 *
 * The RTP a player is shown is always recomputed from the table in front of
 * them (`kenoRtp`) rather than read off a constant, so a bad edit
 * shows up on screen rather than hiding behind a number nobody derived.
 *
 * There is no daily wager cap. If coins inflate, shop prices move — never the
 * advertised edge.
 */
import paytableData from '@/data/keno-paytables.json';
import type { GameSlug } from './types';

/** What each game is called on screen. */
export const GAME_NAMES: Record<GameSlug, string> = {
  mines: 'Mines',
  chicken: 'Chicken Run',
  dice: 'Dice',
  limbo: 'Limbo',
  wheel: 'Wheel',
  keno: 'Keno',
  blackjack: 'Blackjack',
  baccarat: 'Baccarat',
};

export const RTP = 0.99;

/* -------------------------------------------------------------------------- */
/* Limits — Master Plan §9                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Wins round down to whole coins, and the smaller the stake the more that
 * costs: 50/50 on dice returns 95% at 10 and 97.5% at 20. Staff can set their
 * own limits per game in admin settings, which win over these.
 */
export const LIMITS = {
  minBet: 20,
  maxBet: 100,
  maxWinPerRound: 20_000,
};

/* -------------------------------------------------------------------------- */
/* Keno                                                                       */
/* -------------------------------------------------------------------------- */

export const KENO_RISKS = ['classic', 'low', 'medium', 'high'] as const;
export type KenoRisk = (typeof KENO_RISKS)[number];

export const KENO_RISK_LABELS: Record<KenoRisk, string> = {
  classic: 'Classic',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export const KENO_BOARD = paytableData.board.numbers;
export const KENO_DRAWN = paytableData.board.drawn;
export const KENO_MAX_PICKS = 10;

type PaytableFile = {
  board: { numbers: number; drawn: number };
  rtp_target: number;
  paytables: Record<string, Record<string, number[]>>;
};

const tables = (paytableData as PaytableFile).paytables;

/**
 * The multipliers for a given risk level and pick count, indexed by hit count.
 * Index 0 is "0 hits", and it is a real row: the paytable renders every losing
 * tier explicitly. On High you can hit five of six and win nothing, and
 * learning that after the round rather than before it is what makes a fair
 * game feel rigged.
 */
export function kenoPaytable(risk: KenoRisk, picks: number): number[] {
  const table = tables[risk]?.[String(picks)];
  if (!table) return [0];
  return table;
}

export function kenoTopPayout(risk: KenoRisk, picks: number): number {
  return Math.max(...kenoPaytable(risk, picks));
}

/** Hypergeometric: the chance of exactly `hits` when picking `picks` of 40. */
function combinations(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i;
  return result;
}

export function kenoHitChance(picks: number, hits: number): number {
  return (
    (combinations(picks, hits) * combinations(KENO_BOARD - picks, KENO_DRAWN - hits)) /
    combinations(KENO_BOARD, KENO_DRAWN)
  );
}

/** Recomputed from the table itself, so the header can never lie about it. */
export function kenoRtp(risk: KenoRisk, picks: number): number {
  const table = kenoPaytable(risk, picks);
  return table.reduce((sum, mult, hits) => sum + mult * kenoHitChance(picks, hits), 0);
}

export function kenoHits(picks: number[], drawn: number[]): number[] {
  const drawnSet = new Set(drawn);
  return picks.filter((n) => drawnSet.has(n));
}

/* -------------------------------------------------------------------------- */
/* Dice                                                                       */
/* -------------------------------------------------------------------------- */

export const DICE_MIN_CHANCE = 1;
export const DICE_MAX_CHANCE = 95;

/** The whole game is this one relationship: chance in, multiplier out. */
export function diceMultiplier(chancePercent: number): number {
  const clamped = Math.min(DICE_MAX_CHANCE, Math.max(DICE_MIN_CHANCE, chancePercent));
  return Math.floor((100 / clamped) * RTP * 10_000) / 10_000;
}

export function diceChance(target: number, direction: 'over' | 'under'): number {
  return direction === 'over' ? 100 - target : target;
}

export function diceWins(roll: number, target: number, direction: 'over' | 'under'): boolean {
  return direction === 'over' ? roll > target : roll < target;
}

/* -------------------------------------------------------------------------- */
/* Limbo                                                                      */
/* -------------------------------------------------------------------------- */

export const LIMBO_MIN_TARGET = 1.01;
export const LIMBO_MAX_TARGET = 1_000_000;

/**
 * What a target pays: cut to two decimals. The nudge is for targets such as
 * 1.15, which a computer holds as a hair less and would otherwise pay as 1.14.
 */
export function limboMultiplier(target: number): number {
  return Math.floor(target * 100 + 1e-6) / 100;
}

/** The chance of clearing a target, as a percentage. */
export function limboChance(target: number): number {
  return (RTP / target) * 100;
}

/* -------------------------------------------------------------------------- */
/* Shared                                                                     */
/* -------------------------------------------------------------------------- */

/**
 * What a stake pays in whole coins, always rounded down. Every game pays
 * through this. Rounding to the nearest coin handed back more than 100% on
 * some small bets: 10 at 1.05× paid 11, which is 103.7% on average.
 *
 * Multipliers have five decimals at most, so the sum is done on whole numbers
 * and 100 at 1.15× is exactly 115 rather than a hair under.
 */
export function wholeCoins(stake: number, multiplier: number): number {
  return Math.floor((stake * Math.round(multiplier * 100_000)) / 100_000);
}

/**
 * A top-tier multiplier above 200× only pays in full below the maximum bet —
 * the paytable says so, and the server enforces it here.
 */
export function capPayout(bet: number, multiplier: number): number {
  return Math.min(wholeCoins(bet, multiplier), LIMITS.maxWinPerRound);
}

export function payoutIsCapped(bet: number, multiplier: number): boolean {
  return wholeCoins(bet, multiplier) > LIMITS.maxWinPerRound;
}

/* -------------------------------------------------------------------------- */
/* Wheel                                                                      */
/* -------------------------------------------------------------------------- */

export const WHEEL_RISKS = ['low', 'medium', 'high'] as const;
export type WheelRisk = (typeof WHEEL_RISKS)[number];

export const WHEEL_RISK_LABELS: Record<WheelRisk, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

export const WHEEL_SEGMENTS = 24;

/**
 * The three wheels.
 *
 * The design prototype's wheels were placeholders that paid about 145%, so
 * these are solved rather than copied: every table sums to 23.76 across 24
 * segments, which is exactly 99% — the same edge as every other game here, and
 * the reason the last segment of each carries an untidy figure. That segment is
 * the balance, not a decoration.
 *
 * Twenty-four segments rather than the prototype's twelve because a 20× top
 * prize is arithmetically impossible on twelve: one winning slice in twelve
 * would have to pay 11.88× to hold the edge, so promising 20× and holding 99%
 * needs a bigger wheel.
 *
 * Risk changes the shape, never the edge — low pays often and small, high
 * almost never and large.
 */
export const WHEELS: Record<WheelRisk, number[]> = {
  low: [
    0, 1.2, 1.5, 1.2, 0, 1.2, 1.5, 1.2, 0, 1.2, 1.5, 1.2,
    0, 1.2, 1.5, 1.2, 0, 1.2, 1.86, 1.2, 0, 1.2, 1.5, 1.2,
  ],
  medium: [
    0, 1.5, 0, 2, 0, 3, 0, 1.5, 0, 2, 0, 5.26,
    0, 1.5, 0, 2, 0, 1.5, 0, 2, 0, 1.5, 0, 0,
  ],
  high: [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3.76,
  ],
};

export function wheelSegments(risk: WheelRisk): number[] {
  return WHEELS[risk];
}

/** The RTP of one wheel, for the paytable panel and the independent check. */
export function wheelRtp(risk: WheelRisk): number {
  const segments = WHEELS[risk];
  return segments.reduce((sum, m) => sum + m, 0) / segments.length;
}

export function wheelTopPayout(risk: WheelRisk): number {
  return Math.max(...WHEELS[risk]);
}

/** How often a spin pays anything at all — the honest headline for "risk". */
export function wheelHitChance(risk: WheelRisk): number {
  const segments = WHEELS[risk];
  return segments.filter((m) => m > 0).length / segments.length;
}

/* -------------------------------------------------------------------------- */
/* Mines and Chicken Run                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Both games are the same bet: some tiles out of a fixed number are traps, and
 * every safe one you take raises what you can walk away with.
 *
 * Mines hides 1 to 24 mines under 25 tiles, which is Stake's table exactly.
 * Chicken Run is Stake's Chicken: 1, 3, 5 or 10 cars across 20 lanes. Stake
 * pays that one at 98%; here it is held at the 99% every game advertises, so
 * each multiplier sits about 1% above theirs.
 */
export const STEP_GAMES = ['mines', 'chicken'] as const;
export type StepGame = (typeof STEP_GAMES)[number];

export const STEP_TILES: Record<StepGame, number> = { mines: 25, chicken: 20 };

export const MINES_MIN = 1;
export const MINES_MAX = 24;

export const CHICKEN_LEVELS = ['easy', 'medium', 'hard', 'expert'] as const;
export type ChickenLevel = (typeof CHICKEN_LEVELS)[number];

export const CHICKEN_LABELS: Record<ChickenLevel, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  expert: 'Expert',
};

export const CHICKEN_CARS: Record<ChickenLevel, number> = { easy: 1, medium: 3, hard: 5, expert: 10 };

export function chickenLevel(traps: number): ChickenLevel {
  return CHICKEN_LEVELS.find((level) => CHICKEN_CARS[level] === traps) ?? 'easy';
}

export function validTraps(game: StepGame, traps: number): boolean {
  if (!Number.isInteger(traps)) return false;
  return game === 'mines'
    ? traps >= MINES_MIN && traps <= MINES_MAX
    : Object.values(CHICKEN_CARS).includes(traps);
}

/** How many safe tiles there are, which is as far as a round can go. */
export function maxSteps(game: StepGame, traps: number): number {
  return STEP_TILES[game] - traps;
}

/** The chance of getting `steps` tiles in without touching a trap. */
export function survivalChance(game: StepGame, traps: number, steps: number): number {
  let chance = 1;
  for (let i = 0; i < steps; i++) {
    chance *= (STEP_TILES[game] - traps - i) / (STEP_TILES[game] - i);
  }
  return chance;
}

/** What `steps` safe tiles pay, to two decimals. */
export function stepMultiplier(game: StepGame, traps: number, steps: number): number {
  if (steps === 0) return 1;
  return Math.round((RTP / survivalChance(game, traps, steps)) * 100) / 100;
}
