'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, Columns2, Copy, Hand as HandIcon, type LucideIcon } from 'lucide-react';
import { publishBalance } from '@/lib/balance-bus';
import {
  HOUSE_RULES, PERFECT_PAIRS, TWENTY_ONE_PLUS_THREE, handTotal, isSoft,
  type Action, type Hand, type RoundState,
} from '@/lib/blackjack';
import type { Card } from '@/lib/cards';
import { coins } from '@/lib/format';
import { SFX } from '@/lib/sfx';
import {
  BetField, Chip, GameFrame, PlayingCard, SignInToPlay, betProblem, messageFor, newKey, prefersStill,
  useGame, type Limits,
} from './shared';
import { useSound } from './useTable';

type View = {
  roundId: number | null;
  state: RoundState;
  actions: Action[];
  nonce: number;
  balance: number;
  staked: number;
  returned: number | null;
};

const MOVES: Array<{ action: Action; label: string; icon: LucideIcon; tint: string }> = [
  { action: 'hit', label: 'Hit', icon: ArrowDownToLine, tint: '#3ddc97' },
  { action: 'stand', label: 'Stand', icon: HandIcon, tint: '#ff7d95' },
  { action: 'split', label: 'Split', icon: Columns2, tint: '#7cbcff' },
  { action: 'double', label: 'Double', icon: Copy, tint: '#ffd166' },
];

/* -------------------------------------------------------------------------- */
/* The deal, a card at a time                                                 */
/* -------------------------------------------------------------------------- */

/**
 * The server settles as much of a round as it can in one request, but landing
 * every card in one frame would throw the round away. So the answer arrives
 * whole and is put down one card at a time, in the order it was dealt.
 *
 * A pile is one place a card can land: the dealer, or one hand.
 */
const DEALER = 'dealer';
const pileOf = (seat: number, hand: number) => `${seat}:${hand}`;
type Piles = Record<string, number>;
type Step = { pile: string; slow?: boolean } | { flip: true };

/** Every hand on the table with where it sits. One seat, and two hands after a split. */
const handsOf = (state: RoundState) =>
  state.seats.flatMap((seat, s) => seat.hands.map((hand, h) => ({ hand, s, h, pile: pileOf(s, h) })));

function pileSizes(state: RoundState): Piles {
  const sizes: Piles = { [DEALER]: state.dealer.length };
  for (const { hand, pile } of handsOf(state)) sizes[pile] = hand.cards.length;
  return sizes;
}

/** What has to land to get from what is face up to what the server says. */
function dealSteps(state: RoundState, from: Piles, flip: boolean): Step[] {
  const piles = handsOf(state);
  const dealerUp = from[DEALER] ?? 0;
  const steps: Step[] = [];
  const most = Math.max(0, ...piles.map((p) => p.hand.cards.length));
  for (let r = 0; r < most; r += 1) {
    for (const { hand, pile } of piles) {
      if (hand.cards.length > r && (from[pile] ?? 0) <= r) steps.push({ pile });
    }
    if (r < 2 && state.dealer.length > r && dealerUp <= r) steps.push({ pile: DEALER });
  }
  // The dealer's own draws wait behind the hole card, where the round is decided.
  if (flip) steps.push({ flip: true });
  for (let i = Math.max(dealerUp, 2); i < state.dealer.length; i += 1) {
    steps.push({ pile: DEALER, slow: true });
  }
  return steps;
}

const paceOf = (step: Step) => ('flip' in step ? 560 : step.slow ? 500 : 260);

/**
 * Blackjack: one seat, a main bet and two side bets.
 *
 * The rules, the shoe and the payouts are the server's. This puts up a stake,
 * asks for each move, and shows what came back.
 */
export function Blackjack({ limits, soundOn }: { limits: Limits; soundOn: boolean }) {
  const game = useGame('blackjack');
  const { state: account, setState: setAccount, reload, error, setError, setSignedOut } = game;
  const sound = useSound(soundOn);

  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [main, setMain] = useState(limits.minBet);
  const [pairs, setPairs] = useState(0);
  const [plusThree, setPlusThree] = useState(0);

  /** Cards face up per pile, and whether the hole card has turned. */
  const [table, setTable] = useState<{ up: Piles; hole: boolean }>({ up: {}, hole: false });
  // The timers run outside React, so they read the table through a ref.
  const tableRef = useRef(table);
  const roundRef = useRef<number | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const keyRef = useRef<string | null>(null);

  const put = useCallback((next: { up: Piles; hole: boolean }) => {
    tableRef.current = next;
    setTable(next);
  }, []);
  const stop = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }, []);
  useEffect(() => stop, [stop]);

  /** Everything face up at once: a refresh, the skip button, or less motion. */
  const landAll = useCallback(
    (data: View) => {
      stop();
      roundRef.current = data.roundId;
      put({ up: pileSizes(data.state), hole: !data.state.holeHidden });
    },
    [put, stop],
  );

  /** Whatever is on the table, including a hand left part-played by a refresh. */
  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/games/blackjack', { cache: 'no-store' });
      if (response.status === 401) return setSignedOut(true);
      const data = await response.json();
      if (!response.ok) throw new Error();
      if (!data.state?.seats.length) return;
      const seat = data.state.seats[0];
      setMain(seat.main);
      setPairs(seat.pairs);
      setPlusThree(seat.plusThree);
      setView(data);
      landAll(data);
    } catch {
      setError('The table could not be loaded. Nothing has been staked.');
    }
  }, [landAll, setError, setSignedOut]);
  useEffect(() => void load(), [load]);

  const balance = account?.balance ?? null;
  useEffect(() => {
    if (balance !== null) publishBalance(balance);
  }, [balance]);

  const state = view?.state ?? null;
  const settled = state?.phase === 'settled';
  /**
   * True while the answer is ahead of the table. Read off the cards rather
   * than kept as a flag, so no frame can show a verdict before its last card.
   */
  const dealing = Boolean(
    state &&
      ((table.up[DEALER] ?? 0) < state.dealer.length ||
        (!state.holeHidden && !table.hole) ||
        handsOf(state).some(({ hand, pile }) => (table.up[pile] ?? 0) < hand.cards.length)),
  );
  const betting = (!state || settled) && !dealing;

  if (game.signedOut) return <SignInToPlay game="blackjack" />;

  /* ---------------------------------------------------------------------- */

  async function send(body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/games/blackjack', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      keyRef.current = null;
      if ('ok' in data) {
        if (data.error === 'not-signed-in') setSignedOut(true);
        setError(messageFor(data));
        return;
      }
      setView(data);
      // The stake leaves now. What the round paid waits for the last card.
      const pending = data.state.phase === 'settled' ? (data.returned ?? 0) : 0;
      setAccount(
        (prev) =>
          prev && { ...prev, balance: data.balance - pending, nonce: Math.max(prev.nonce, data.nonce + 1) },
      );
      land(data);
    } catch {
      // The deal keeps its key, so pressing again cannot stake twice.
      setError('The connection dropped. Press again to carry on.');
    } finally {
      setBusy(false);
    }
  }

  function deal() {
    SFX.bet();
    keyRef.current ??= newKey('blackjack');
    void send({ op: 'deal', bets: [{ main, pairs, plusThree }], idempotencyKey: keyRef.current });
  }

  function land(data: View) {
    stop();
    const fresh = data.roundId !== roundRef.current;
    roundRef.current = data.roundId;
    const up: Piles = fresh ? {} : { ...tableRef.current.up };
    const hole = fresh ? false : tableRef.current.hole;
    // A split turns one hand into two, each keeping a card and taking a new one.
    data.state.seats.forEach((seat, s) => {
      if (seat.hands.length > 1 && up[pileOf(s, 1)] === undefined) {
        up[pileOf(s, 0)] = 1;
        up[pileOf(s, 1)] = 1;
      }
    });

    const steps = dealSteps(data.state, up, !data.state.holeHidden && !hole);
    if (prefersStill() || steps.length === 0) {
      landAll(data);
      return finish(data);
    }

    put({ up, hole });
    let at = 0;
    steps.forEach((step, i) => {
      at += i === 0 ? 60 : paceOf(step);
      timers.current.push(
        setTimeout(() => {
          const now = tableRef.current;
          if ('flip' in step) put({ ...now, hole: true });
          else put({ ...now, up: { ...now.up, [step.pile]: (now.up[step.pile] ?? 0) + 1 } });
          SFX.reel(0.8);
          if (i === steps.length - 1) finish(data);
        }, at),
      );
    });
  }

  /** The balance, the sound and the history, once the last card is down. */
  function finish(data: View) {
    if (data.state.phase !== 'settled') return;
    const back = data.returned ?? 0;
    setAccount((prev) => prev && { ...prev, balance: data.balance });
    void reload();
    if (back > data.staked) {
      if (back >= data.staked * 5) SFX.bigwin();
      else SFX.win(back / data.staked);
    } else if (back < data.staked) SFX.lose();
  }

  /* ---------------------------------------------------------------------- */

  const total = main + pairs + plusThree;
  const problem =
    main < 1
      ? 'Place a main bet'
      : total > limits.maxBet
        ? `Table limit is ${coins(limits.maxBet)} MC in total`
        : betProblem(total, limits, balance);
  /** What is left of the limit and the balance for one spot, given the other two. */
  const room = (others: number) => Math.max(0, Math.min(limits.maxBet, balance ?? limits.maxBet) - others);

  const dealerCards = state ? state.dealer.slice(0, table.up[DEALER] ?? 0) : [];
  const holeDown = !table.hole;
  const seats = state?.seats ?? [];
  const over = settled && !dealing;
  const back = view?.returned ?? 0;
  /** Side bets that won. One that lost says nothing: the stake is already gone. */
  const notes = dealing ? [] : seats.flatMap((seat) => seat.notes).filter((note) => / \+\d/.test(note)).map((note) => note.replace(' · ', ' '));

  return (
    <GameFrame
      game="blackjack"
      rounds={account?.rounds ?? null}
      state={account}
      rotate={game.rotate}
      muted={sound.muted}
      onToggleSound={sound.toggleSound}
      rules={<Rules limits={limits} />}
      rail={
        <>
          <BetField
            id="bj-main" label="Main bet" bet={main} setBet={setMain} disabled={!betting || busy}
            limits={{ minBet: Math.min(limits.minBet, 1), maxBet: limits.maxBet }} balance={room(pairs + plusThree)}
            note={`Up to ${coins(limits.maxBet)} MC in total`}
          />
          <BetField
            id="bj-pairs" label="Perfect pairs" bet={pairs} setBet={setPairs} disabled={!betting || busy}
            limits={{ minBet: 0, maxBet: limits.maxBet }} balance={room(main + plusThree)}
            note={`Pays up to ${PERFECT_PAIRS.perfect}×`}
          />
          <BetField
            id="bj-plus" label="21+3" bet={plusThree} setBet={setPlusThree} disabled={!betting || busy}
            limits={{ minBet: 0, maxBet: limits.maxBet }} balance={room(main + pairs)}
            note={`Pays up to ${TWENTY_ONE_PLUS_THREE.suitedTrips}×`}
          />
          <div className="g-moves">
            {MOVES.map(({ action, label, icon: Icon, tint }) => (
              <button
                key={action}
                type="button"
                disabled={busy || dealing || betting || !view?.actions.includes(action)}
                onClick={() => {
                  SFX.click();
                  void send({ op: 'act', action });
                }}
              >
                {label}
                <Icon size={18} color={tint} aria-hidden />
              </button>
            ))}
          </div>
          {dealing && view ? (
            <button
              type="button"
              className="g-btn quiet"
              onClick={() => {
                landAll(view);
                finish(view);
              }}
            >
              Skip the deal
            </button>
          ) : (
            <button type="button" className="g-btn" disabled={!betting || busy || Boolean(problem)} onClick={deal}>
              {!betting ? 'Your move' : busy ? 'Dealing…' : (problem ?? `Deal for ${coins(total)} MC`)}
            </button>
          )}
          {error ? <p className="g-error" role="alert">{error}</p> : null}
        </>
      }
    >
      <div className="g-shoe" aria-hidden><i /><i /><i /></div>

      <div className="g-seat">
        <Fan cards={dealerCards} hideAt={holeDown ? 1 : -1} who="Dealer" />
      </div>

      <div className="g-ribbon">
        <span>Blackjack pays 3 to 2</span>
        <small>Dealer stands on all 17s</small>
      </div>

      <div className="g-hands">
        {state && seats.length ? (
          handsOf(state).map(({ hand, s, h, pile }) => {
            const cards = hand.cards.slice(0, table.up[pile] ?? 0);
            const active = !dealing && state.phase === 'playing' && state.activeSeat === s && state.activeHand === h;
            return (
              <div className={`g-seat${active ? ' active' : ''}${over ? ` ${hand.result ?? ''}` : ''}`} key={pile}>
                <Fan cards={cards} who="You" />
                {over && hand.resultLabel ? <span className="g-result">{hand.resultLabel}</span> : null}
              </div>
            );
          })
        ) : (
          <div className="g-seat"><Fan cards={[]} who="You" /></div>
        )}
      </div>

      <div className="g-spots">
        <BetSpot label="Perfect pairs" amount={pairs} />
        <BetSpot
          label="Main"
          big
          amount={betting || !state ? main : handsOf(state).reduce((sum, { hand }: { hand: Hand }) => sum + hand.bet, 0)}
        />
        <BetSpot label="21+3" amount={plusThree} />
      </div>

      <p className="g-say" role="status">
        {notes.length ? <b>{notes.join(', ')}. </b> : null}
        {over
          ? back > 0
            ? `Returned ${coins(back)} MC on ${coins(view!.staked)} MC staked`
            : 'The dealer takes it'
          : ''}
      </p>
    </GameFrame>
  );
}

/* -------------------------------------------------------------------------- */

/** A hand and its total, or two empty places. `hideAt` is the dealer's face-down card. */
function Fan({ cards, hideAt = -1, who }: { cards: Card[]; hideAt?: number; who: string }) {
  const open = cards.filter((_, i) => i !== hideAt);
  return (
    <div className="g-fan">
      {cards.length === 0 ? <><i className="g-slot" /><i className="g-slot" /></> : null}
      {cards.map((card, i) => (
        <PlayingCard key={`${i}${i === hideAt ? 'x' : ''}`} card={card} faceDown={i === hideAt} />
      ))}
      {open.length ? <Total cards={open} who={who} /> : null}
    </div>
  );
}

/** Counted off the cards that are face up, so it never gets ahead of the deal. */
function Total({ cards, who }: { cards: Card[]; who: string }) {
  const total = handTotal(cards);
  return (
    <span className="g-total" aria-label={`${who}: ${total}`}>
      {isSoft(cards) && total < 21 ? `${total - 10}, ${total}` : total}
    </span>
  );
}

function BetSpot({ label, amount, big }: { label: string; amount: number; big?: boolean }) {
  return (
    <div className={`g-spot${big ? ' big' : ''}`}>
      <div>{amount > 0 ? <Chip key={amount} amount={amount} /> : null}</div>
      <span>{label}</span>
    </div>
  );
}

const PAIR_LABELS = { perfect: 'Perfect pair', coloured: 'Coloured pair', mixed: 'Mixed pair' };
const PLUS_LABELS = {
  suitedTrips: 'Suited trips', straightFlush: 'Straight flush', trips: 'Three of a kind',
  straight: 'Straight', flush: 'Flush',
};

function Rules({ limits }: { limits: Limits }) {
  const list = (rows: Array<[string, string]>) => (
    <dl>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
  );
  return (
    <>
      <div>
        <h3>Perfect pairs</h3>
        <p>Your first two cards are a pair.</p>
        {list(Object.entries(PAIR_LABELS).map(([k, l]) => [l, `${PERFECT_PAIRS[k as keyof typeof PERFECT_PAIRS]}×`]))}
      </div>
      <div>
        <h3>21+3</h3>
        <p>Your first two cards and the dealer&apos;s face-up card make a poker hand.</p>
        {list(
          Object.entries(PLUS_LABELS).map(([k, l]) => [
            l, `${TWENTY_ONE_PLUS_THREE[k as keyof typeof TWENTY_ONE_PLUS_THREE]}×`,
          ]),
        )}
      </div>
      <div>
        <h3>Table</h3>
        <p>{coins(limits.minBet)} to {coins(limits.maxBet)} MC across the three bets.</p>
        {list(HOUSE_RULES.map((rule) => [rule.label, rule.value]))}
      </div>
    </>
  );
}
