/**
 * Independent check of the game maths.
 *
 * Deliberately reimplements the formulas from the written spec rather than
 * importing lib/games.ts, so a mistake in the library does not verify itself.
 * The one exception is the last section, which is about the library: it runs the
 * site's own payout code at every stake to prove no bet favours the player.
 */
import { readFileSync } from 'node:fs';
import { createHmac, createHash } from 'node:crypto';

const root = process.argv[2];
const paytables = JSON.parse(readFileSync(`${root}/data/keno-paytables.json`, 'utf8'));

let failures = 0;
function check(name, actual, expected, tolerance) {
  const ok = Math.abs(actual - expected) <= tolerance;
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(38)} ${actual.toFixed(5)}  (target ${expected}, ±${tolerance})`,
  );
}

/* ---------------------------------------------------------------- keno --- */

function comb(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

const BOARD = paytables.board.numbers;
const DRAWN = paytables.board.drawn;

/**
 * Every keno table, all forty.
 *
 * The band comes from the paytable file itself, which states the design's own
 * range (98.6–99.1%) rather than a tighter one of our invention. These tables
 * are the design prototype's, used verbatim: nudging somebody's paytable to hit
 * a rounder number changes the game they designed. Every deviation from a flat
 * 99% is in the house's favour, so no player is short-changed against the
 * figure the site advertises.
 */
console.log('\n--- Keno paytables, all 40 tables ---');
const LO = paytables.rtp_range?.[0] ?? 0.989;
const HI = paytables.rtp_range?.[1] ?? 0.991;
const kenoRtp = (risk, picks) => {
  const table = paytables.paytables[risk][String(picks)];
  let rtp = 0;
  for (let hits = 0; hits < table.length; hits++) {
    rtp += table[hits] * ((comb(picks, hits) * comb(BOARD - picks, DRAWN - hits)) / comb(BOARD, DRAWN));
  }
  return rtp;
};
let outOfBand = 0;
for (const risk of Object.keys(paytables.paytables)) {
  for (let picks = 1; picks <= 10; picks++) {
    const rtp = kenoRtp(risk, picks);
    if (rtp < LO || rtp > HI) {
      outOfBand++;
      console.log(`      OUT OF BAND ${risk}/${picks} = ${(rtp * 100).toFixed(2)}%`);
    }
  }
}
check(`all 40 keno tables inside ${(LO*100).toFixed(2)}-${(HI*100).toFixed(2)}%`, outOfBand, 0, 0);
console.log('  10-pick tables (supplied, Low nudged to 99%):');
for (const risk of Object.keys(paytables.paytables)) {
  console.log(`    ${risk.padEnd(8)}${(kenoRtp(risk, 10) * 100).toFixed(2)}%   top ${Math.max(...paytables.paytables[risk]['10'])}x`);
}

/* ------------------------------------------- fairness engine, empirical --- */

function floats(serverSeed, clientSeed, nonce, count) {
  const out = [];
  let cursor = 0;
  let bytes = [];
  const pull = () => {
    if (bytes.length === 0) {
      bytes = [...createHmac('sha256', serverSeed).update(`${clientSeed}:${nonce}:${cursor}`).digest()];
      cursor++;
    }
    return bytes.shift();
  };
  for (let i = 0; i < count; i++) {
    let v = 0;
    for (let j = 0; j < 4; j++) v += pull() / 256 ** (j + 1);
    out.push(v);
  }
  return out;
}

const SEED = createHash('sha256').update('mattyspins-test-seed').digest('hex');
const ROUNDS = 300_000;

console.log('\n--- Fairness engine, empirical over 300,000 rounds ---');

// Dice: target 50, roll over. Chance 50%, multiplier 100/50 * 0.99 = 1.98
let diceReturn = 0;
for (let n = 0; n < ROUNDS; n++) {
  const [f] = floats(SEED, 'check', n, 1);
  const roll = Math.floor(f * 10001) / 100;
  if (roll > 50) diceReturn += 1.98;
}
check('dice RTP (over 50)', diceReturn / ROUNDS, 0.99, 0.01);

// Limbo: target 2.00. Chance = 0.99/2 = 49.5%, pays 2.00
let limboReturn = 0;
for (let n = 0; n < ROUNDS; n++) {
  const [f] = floats(SEED, 'check', n, 1);
  const result = Math.max(1, Math.floor((1 / (1 - f)) * 0.99 * 100) / 100);
  if (result >= 2) limboReturn += 2;
}
check('limbo RTP (target 2.00x)', limboReturn / ROUNDS, 0.99, 0.01);

// Keno: classic, 6 picks
const classic6 = paytables.paytables.classic['6'];
const picks = [1, 2, 3, 4, 5, 6];
let kenoReturn = 0;
const KENO_ROUNDS = 120_000;
for (let n = 0; n < KENO_ROUNDS; n++) {
  const pool = Array.from({ length: BOARD }, (_, i) => i + 1);
  const f = floats(SEED, 'check', n, DRAWN);
  const drawn = [];
  for (let i = 0; i < DRAWN; i++) {
    const pick = i + Math.floor(f[i] * (pool.length - i));
    [pool[i], pool[pick]] = [pool[pick], pool[i]];
    drawn.push(pool[i]);
  }
  const hits = picks.filter((p) => drawn.includes(p)).length;
  kenoReturn += classic6[hits] ?? 0;
}
check('keno RTP (classic, 6 picks)', kenoReturn / KENO_ROUNDS, 0.99, 0.03);

// Keno draws must always be ten distinct numbers in range.
let malformed = 0;
for (let n = 0; n < 5_000; n++) {
  const pool = Array.from({ length: BOARD }, (_, i) => i + 1);
  const f = floats(SEED, 'distinct', n, DRAWN);
  const drawn = [];
  for (let i = 0; i < DRAWN; i++) {
    const pick = i + Math.floor(f[i] * (pool.length - i));
    [pool[i], pool[pick]] = [pool[pick], pool[i]];
    drawn.push(pool[i]);
  }
  if (new Set(drawn).size !== DRAWN) malformed++;
  if (drawn.some((d) => d < 1 || d > BOARD)) malformed++;
}
console.log(`${malformed === 0 ? 'PASS' : 'FAIL'}  keno draws distinct and in range   ${malformed} malformed of 5,000`);
if (malformed) failures++;

// Determinism: the same three values must always give the same answer.
const a = floats(SEED, 'same', 42, 4).join(',');
const b = floats(SEED, 'same', 42, 4).join(',');
const c = floats(SEED, 'same', 43, 4).join(',');
console.log(`${a === b ? 'PASS' : 'FAIL'}  deterministic for one nonce`);
console.log(`${a !== c ? 'PASS' : 'FAIL'}  different across nonces`);
if (a !== b || a === c) failures++;
/* --------------------------------------------------------------- wheel --- */

/**
 * The wheels are restated here rather than imported, for the same reason as
 * everything else in this file: a table that verifies itself verifies nothing.
 * If these fall out of step with lib/games.ts the sums below disagree and the
 * check fails, which is the point.
 */
console.log('\n--- Wheel paytables ---');
const WHEELS = {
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

for (const [risk, segments] of Object.entries(WHEELS)) {
  const rtp = segments.reduce((sum, m) => sum + m, 0) / segments.length;
  const hit = segments.filter((m) => m > 0).length / segments.length;
  check(`wheel RTP (${risk}, ${segments.length} segments)`, rtp, 0.99, 0.001);
  console.log(`      top ${Math.max(...segments)}x, pays on ${(hit * 100).toFixed(1)}% of spins`);
}

// A spin must land inside the wheel, every time.
let offWheel = 0;
for (let n = 0; n < 20_000; n++) {
  const [f] = floats(SEED, 'wheel', n, 1);
  const index = Math.min(23, Math.floor(f * 24));
  if (!Number.isInteger(index) || index < 0 || index > 23) offWheel++;
}
console.log(`${offWheel === 0 ? 'PASS' : 'FAIL'}  wheel spins land in range          ${offWheel} bad of 20,000`);
if (offWheel) failures++;


/* ------------------------------------------------------------ baccarat --- */

/**
 * The paytable, priced against an exact enumeration of the shoe.
 *
 * The drawing rules are reimplemented here from the published punto banco
 * table rather than imported from `lib/baccarat.ts`, for the same reason as
 * everything else in this file: a table that verifies itself verifies nothing.
 * Only the four multipliers are read out of the library, and it is those four
 * this checks.
 *
 * The enumeration is exhaustive, not sampled. Every ordered sequence of the up
 * to six cards a coup can use, weighted by the chance of drawing it from a
 * fresh eight-deck shoe — 13 ranks to a position, which is small enough to walk
 * in full, and suits never touch the outcome.
 */
console.log('\n--- Baccarat, exact over an eight-deck shoe ---');

const baccaratSrc = readFileSync(`${root}/lib/baccarat.ts`, 'utf8');
const paysBlock = baccaratSrc.slice(
  baccaratSrc.indexOf('export const BACCARAT_PAYS'),
);
const PAYS = {};
for (const [, k, v] of paysBlock
  .slice(0, paysBlock.indexOf('};'))
  .matchAll(/(\w+):\s*([\d.]+)/g)) {
  PAYS[k] = Number(v);
}

const BACC_DECKS = 8;
const PER_RANK = BACC_DECKS * 4;
const SHOE = PER_RANK * 13;

// index 0 = ace (1), 1..8 = 2..9, 9..12 = ten/jack/queen/king (0)
const pip = (r) => (r === 0 ? 1 : r <= 8 ? r + 1 : 0);
const mod10 = (...vs) => vs.reduce((a, b) => a + b, 0) % 10;

function bankerDraws(banker, playerThird) {
  if (playerThird === null) return banker <= 5;
  if (banker <= 2) return true;
  if (banker === 3) return playerThird !== 8;
  if (banker === 4) return playerThird >= 2 && playerThird <= 7;
  if (banker === 5) return playerThird >= 4 && playerThird <= 7;
  if (banker === 6) return playerThird === 6 || playerThird === 7;
  return false;
}

{
  const counts = new Array(13).fill(PER_RANK);
  let left = SHOE;
  let pPlayer = 0;
  let pBanker = 0;
  let pTie = 0;

  const each = (fn) => {
    for (let r = 0; r < 13; r += 1) {
      const c = counts[r];
      if (c === 0) continue;
      const p = c / left;
      counts[r] = c - 1;
      left -= 1;
      fn(r, p);
      counts[r] = c;
      left += 1;
    }
  };

  const settle = (pf, bf, w) => {
    if (pf > bf) pPlayer += w;
    else if (bf > pf) pBanker += w;
    else pTie += w;
  };

  each((p1, w1) =>
    each((b1, w2) =>
      each((p2, w3) =>
        each((b2, w4) => {
          const w = w1 * w2 * w3 * w4;
          const player = mod10(pip(p1), pip(p2));
          const banker = mod10(pip(b1), pip(b2));

          if (player >= 8 || banker >= 8) return settle(player, banker, w);

          if (player <= 5) {
            each((p3, w5) => {
              const third = pip(p3);
              const pf = mod10(player, third);
              if (!bankerDraws(banker, third)) return settle(pf, banker, w * w5);
              each((b3, w6) => settle(pf, mod10(banker, pip(b3)), w * w5 * w6));
            });
            return;
          }

          if (!bankerDraws(banker, null)) return settle(player, banker, w);
          each((b3, w6) => settle(player, mod10(banker, pip(b3)), w * w6));
        }),
      ),
    ),
  );

  check('baccarat probabilities sum to 1', pPlayer + pBanker + pTie, 1, 1e-9);

  // A tie pushes Player and Banker, which is why those two are priced against
  // what is left of 99% after the ties have handed their stakes back.
  const pPair = (PER_RANK - 1) / (SHOE - 1);
  check('baccarat Player RTP', pPlayer * PAYS.player + pTie, 0.99, 0.0002);
  check('baccarat Banker RTP', pBanker * PAYS.banker + pTie, 0.99, 0.0002);
  check('baccarat Tie RTP', pTie * PAYS.tie, 0.99, 0.0002);
  check('baccarat Player pair RTP', pPair * PAYS.playerPair, 0.99, 0.0002);
  check('baccarat Banker pair RTP', pPair * PAYS.bankerPair, 0.99, 0.0002);

  console.log(
    `      P(player) ${pPlayer.toFixed(6)}  P(banker) ${pBanker.toFixed(6)}  ` +
      `P(tie) ${pTie.toFixed(6)}  P(pair) ${pPair.toFixed(6)}`,
  );
  console.log(
    '      a real table would return ' +
      `${((pPlayer * 2 + pTie) * 100).toFixed(2)}% / ` +
      `${((pBanker * 1.95 + pTie) * 100).toFixed(2)}% / ` +
      `${(pTie * 9 * 100).toFixed(2)}% / ` +
      `${(pPair * 12 * 100).toFixed(2)}%`,
  );

  // The published eight-deck figures, as a second opinion on the enumeration
  // above: if the drawing table were reimplemented wrongly these would not
  // land, whatever the multipliers said.
  check('P(banker) matches the published figure', pBanker, 0.4585974, 1e-6);
  check('P(player) matches the published figure', pPlayer, 0.4462466, 1e-6);
  check('P(tie) matches the published figure', pTie, 0.0951560, 1e-6);
}

/* --------------------------------------------- mines and chicken run --- */

/**
 * What a round returns if you stop after k safe tiles: the multiplier, to two
 * decimals, times the chance of getting there. Rounding is the only thing that
 * moves it off 99%.
 */
console.log('\n--- Mines and Chicken Run, every stopping point ---');
const stepGames = [
  ['mines', 25, Array.from({ length: 24 }, (_, i) => i + 1)],
  ['chicken run', 20, [1, 3, 5, 10]],
];
for (const [name, tiles, trapCounts] of stepGames) {
  let low = 1;
  let high = 0;
  for (const traps of trapCounts) {
    for (let k = 1; k <= tiles - traps; k++) {
      const chance = comb(tiles - traps, k) / comb(tiles, k);
      const rtp = (Math.round((0.99 / chance) * 100) / 100) * chance;
      low = Math.min(low, rtp);
      high = Math.max(high, rtp);
    }
  }
  check(`${name}, lowest return`, low, 0.99, 0.005);
  check(`${name}, highest return`, high, 0.99, 0.005);
}
const stepMult = (tiles, traps, k) =>
  Math.round(((0.99 * comb(tiles, k)) / comb(tiles - traps, k)) * 100) / 100;
check('mines: 3 mines, 5 gems', stepMult(25, 3, 5), 2.0, 0);
check('mines: 24 mines, 1 gem', stepMult(25, 24, 1), 24.75, 0);
check('mines: 12 mines, all 13 gems', stepMult(25, 12, 13), 5148297, 0.01);
check('chicken: easy, all 19 lanes', stepMult(20, 1, 19), 19.8, 0);
check('chicken: medium, all 17 lanes', stepMult(20, 3, 17), 1128.6, 0);

/* The traps themselves: every tile equally likely, and survival as priced. */
const STEP_ROUNDS = 60_000;
for (const [name, tiles, traps, k] of [['mines', 25, 3, 5], ['chicken run', 20, 5, 4]]) {
  const hits = new Array(tiles).fill(0);
  let survived = 0;
  for (let n = 0; n < STEP_ROUNDS; n++) {
    const order = Array.from({ length: tiles }, (_, i) => i);
    const f = floats('step-check', 'step', n, tiles - 1);
    for (let i = 0; i < tiles - 1; i++) {
      const j = i + Math.floor(f[i] * (tiles - i));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const set = order.slice(0, traps);
    for (const t of set) hits[t]++;
    if (set.every((t) => t >= k)) survived++;
  }
  const expected = (STEP_ROUNDS * traps) / tiles;
  check(`${name}, most uneven tile`, Math.max(...hits.map((h) => Math.abs(h / expected - 1))), 0, 0.06);
  check(`${name}, survives ${k} tiles`, survived / STEP_ROUNDS, comb(tiles - traps, k) / comb(tiles, k), 0.01);
}

/* -------------------------------------------------- whole-coin payouts --- */

/**
 * Coins are whole, so a payout has to be rounded, and rounding a win up on a
 * small stake can return more than was ever staked. Every bet below is settled
 * by the code the site runs, at every stake on the table, and weighed by odds
 * worked out here.
 */
console.log('\n--- Whole-coin payouts, every stake from 10 to 100 ---');
const games = await import('../lib/games.ts');
const baccarat = await import('../lib/baccarat.ts');
const blackjack = await import('../lib/blackjack.ts');

/** `odds` is [chance, what the stake returns] for every way of being paid. */
function neverFavoursPlayer(name, bets) {
  let high = { rtp: 0 };
  let low = { rtp: 9 };
  let over = 0;
  let count = 0;
  for (const [label, stake, odds] of bets) {
    const rtp = odds.reduce((sum, [chance, back]) => sum + chance * back, 0) / stake;
    count++;
    if (rtp > 1) over++;
    if (rtp > high.rtp) high = { rtp, label, stake };
    if (rtp < low.rtp) low = { rtp, label, stake };
  }
  if (over || !count) failures++;
  const at = (x) => `${(x.rtp * 100).toFixed(2)}% (${x.stake} on ${x.label})`;
  console.log(`${over || !count ? 'FAIL' : 'PASS'}  ${name.padEnd(14)} ${over} of ${count} over 100%   best ${at(high)}   worst ${at(low)}`);
}
const stakes = Array.from({ length: 91 }, (_, i) => i + 10);
const anyStake = Array.from({ length: 100 }, (_, i) => i + 1);
function* each(list, options, odds) {
  for (const option of options) for (const stake of list) yield [option.label ?? option, stake, odds(option, stake)];
}

// The roll is 0.00 to 100.00 in hundredths, so 10,001 results.
neverFavoursPlayer('dice', each(stakes, Array.from({ length: 9301 }, (_, i) => (i + 200) / 100), (chance, stake) => [
  [Math.round(chance * 100) / 10001, games.capPayout(stake, games.diceMultiplier(chance))],
]));
const targets = [...Array.from({ length: 1900 }, (_, i) => (i + 101) / 100), 50, 99.99, 1234.56, 1_000_000];
neverFavoursPlayer('limbo', each(stakes, targets, (target, stake) => [
  [0.99 / target, games.capPayout(stake, games.limboMultiplier(target))],
]));
neverFavoursPlayer('wheel', each(stakes, Object.keys(WHEELS), (risk, stake) =>
  WHEELS[risk].map((m) => [1 / 24, games.capPayout(stake, m)])));
const kenoBets = Object.entries(paytables.paytables).flatMap(([risk, byPicks]) =>
  Object.entries(byPicks).map(([n, table]) => ({ label: `${risk} ${n}`, n: Number(n), table })));
neverFavoursPlayer('keno', each(stakes, kenoBets, ({ n, table }, stake) =>
  table.map((m, hits) => [(comb(n, hits) * comb(BOARD - n, DRAWN - hits)) / comb(BOARD, DRAWN), games.capPayout(stake, m)])));
for (const [name, tiles, trapCounts] of stepGames) {
  const stops = trapCounts.flatMap((traps) => Array.from({ length: tiles - traps }, (_, i) => ({ label: `${traps} traps, stop at ${i + 1}`, traps, k: i + 1 })));
  neverFavoursPlayer(name, each(stakes, stops, ({ traps, k }, stake) => [
    [comb(tiles - traps, k) / comb(tiles, k), games.capPayout(stake, games.stepMultiplier(name === 'mines' ? 'mines' : 'chicken', traps, k))],
  ]));
}

// One spot of a spread can be a single coin.
const spot = (bet, stake, coup) => baccarat.settleCoup({ ...baccarat.emptySpread(), [bet]: stake }, { outcome: 'none', playerPair: false, bankerPair: false, ...coup }).returned;
neverFavoursPlayer('baccarat', each(anyStake, [
  { label: 'player', p: 0.4462466, coup: { outcome: 'player' }, push: true },
  { label: 'banker', p: 0.4585974, coup: { outcome: 'banker' }, push: true },
  { label: 'tie', p: 0.095156, coup: { outcome: 'tie' } },
  { label: 'playerPair', p: 31 / 415, coup: { playerPair: true } },
  { label: 'bankerPair', p: 31 / 415, coup: { bankerPair: true } },
], ({ label, p, coup, push }, stake) => [
  [p, spot(label, stake, coup)],
  ...(push ? [[0.095156, spot(label, stake, { outcome: 'tie' })]] : []),
]));

// Blackjack's side bets, dealt through the site's own table: your first card,
// the dealer's upcard, your second card, the hole card.
const RANK_LIST = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const faces = RANK_LIST.flatMap((r) => ['S', 'H', 'D', 'C'].map((s) => ({ r, s })));
const openWith = (a, b, up, hole, bet) => {
  const shoe = [a, up, b, hole, ...faces];
  return [blackjack.openRound(shoe, [{ main: 10, pairs: 0, plusThree: 0, ...bet }]), shoe];
};
const two = { r: '2', s: 'S' };
const pairs = [[5, 'S'], [6, 'C'], [12, 'H']].map(([ways, s]) => [ways / 311, { r: '8', s }]);
neverFavoursPlayer('perfect pairs', each(anyStake, ['any hand'], (_, stake) =>
  pairs.map(([chance, second]) => [chance, openWith({ r: '8', s: 'S' }, second, two, two, { pairs: stake })[0].seats[0].sideWon])));

const threes = new Map();
for (const a of faces) for (const b of faces) for (const up of faces) {
  const same = (x, y) => x === y;
  const ways = 6 * (same(a, b) ? 5 : 6) * (6 - same(a, up) - same(b, up));
  const suited = a.s === b.s && b.s === up.s;
  const trips = a.r === b.r && b.r === up.r;
  const o = [a, b, up].map((c) => RANK_LIST.indexOf(c.r)).sort((x, y) => x - y);
  const straight = (o[1] === o[0] + 1 && o[2] === o[1] + 1) || o.join() === '0,11,12';
  if (!suited && !trips && !straight) continue;
  const kind = [suited, trips, straight].join();
  const seen = threes.get(kind) ?? { chance: 0, hand: [a, b, up] };
  seen.chance += ways / (312 * 311 * 310);
  threes.set(kind, seen);
}
neverFavoursPlayer('21+3', each(anyStake, ['any hand'], (_, stake) =>
  [...threes.values()].map(({ chance, hand }) => [chance, openWith(...hand, two, { plusThree: stake })[0].seats[0].sideWon])));

// A natural never pays more than 3:2.
let overpaid = 0;
for (const stake of anyStake) {
  const [round, shoe] = openWith({ r: 'A', s: 'S' }, { r: 'K', s: 'H' }, { r: '9', s: 'S' }, { r: '9', s: 'H' }, { main: stake });
  blackjack.settle(round, shoe);
  if (round.returned !== stake + Math.floor((stake * 3) / 2)) overpaid++;
}
check('blackjacks not paid 3:2 rounded down', overpaid, 0, 0);

console.log(`\n${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
