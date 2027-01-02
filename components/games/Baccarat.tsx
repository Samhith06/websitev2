'use client';

import { useState } from 'react';
import {
  BACCARAT_LABELS, BACCARAT_PAYTABLE, BACCARAT_RULES, baccaratTotal, emptySpread, spreadTotal,
  type BaccaratBet, type BaccaratLine, type BaccaratOutcome, type BaccaratSpread,
} from '@/lib/baccarat';
import type { Card } from '@/lib/cards';
import { coins } from '@/lib/format';
import { SFX } from '@/lib/sfx';
import { Chip, GameFrame, PlayingCard, Readout, SignInToPlay, betProblem, type Limits } from './shared';
import { frame } from './Dice';
import { useTable } from './useTable';

const CHIPS = [5, 10, 20, 50, 100];
const CARD_MS = 340;
const THIRD_MS = 800;

/** What a settled coup looks like coming back off the wire. */
type Coup = {
  player: Card[];
  banker: Card[];
  result: BaccaratOutcome;
  natural: boolean;
  spread: BaccaratSpread;
  lines: BaccaratLine[];
};

type Placed = { bet: BaccaratBet; chip: number };

/** The order a dealer turns them: two each in turn, then the third cards. */
const dealOrder = (c: Coup): Array<'player' | 'banker'> => [
  'player', 'banker', 'player', 'banker',
  ...(c.player.length > 2 ? (['player'] as const) : []),
  ...(c.banker.length > 2 ? (['banker'] as const) : []),
];

/**
 * Baccarat. Pick a chip, tap the spots, deal.
 *
 * The cards draw themselves by fixed rules, so the whole game is where the
 * coins go. The server settles the coup in one request and this turns it over
 * a card at a time.
 */
export function Baccarat({ limits, soundOn }: { limits: Limits; soundOn: boolean }) {
  const t = useTable('baccarat', limits, soundOn);
  /** Starts on a chip that is a whole bet by itself. */
  const [chip, setChip] = useState(CHIPS.find((value) => value >= limits.minBet) ?? CHIPS[0]);
  /** Chips in the order they went down, so Undo lifts the last one. */
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [last, setLast] = useState<Placed[]>([]);
  const [coup, setCoup] = useState<Coup | null>(null);
  const [shown, setShown] = useState(0);
  const [landed, setLanded] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  if (t.signedOut) return <SignInToPlay game="baccarat" />;

  const spread = placed.reduce<BaccaratSpread>((sum, { bet, chip: amount }) => {
    sum[bet] += amount;
    return sum;
  }, emptySpread());
  const staked = spreadTotal(spread);
  const problem = staked === 0 ? 'Place a chip' : betProblem(staked, limits, t.balance);

  const facing = coup ? dealOrder(coup).slice(0, shown) : [];
  const up = (side: 'player' | 'banker') => coup?.[side].slice(0, facing.filter((s) => s === side).length) ?? [];
  const over = landed ? coup : null;

  /** Once betting starts again the last coup comes off the table. */
  function change(next: Placed[]) {
    setRefusal(null);
    if (coup) {
      setCoup(null);
      t.setTone('idle');
    }
    setPlaced(next);
  }

  function place(bet: BaccaratBet) {
    if (t.locked) return;
    if (staked + chip > limits.maxBet) {
      return setRefusal(`The table takes up to ${coins(limits.maxBet)} MC across all the spots.`);
    }
    if (staked + chip > (t.balance ?? 0)) return setRefusal('Not enough coins for that chip.');
    SFX.pick(placed.length % 8);
    change([...placed, { bet, chip }]);
  }

  function deal() {
    setCoup(null);
    setShown(0);
    setLanded(false);
    void t.place({ bet: staked, spread }, (result, settle, still) => {
      const next = result.outcome as unknown as Coup;
      const count = dealOrder(next).length;
      setCoup(next);
      const end = () => {
        setShown(count);
        setLanded(true);
        setLast(placed);
        settle();
      };
      if (still) return end();
      let at = 0;
      for (let i = 0; i < count; i++) {
        at += i >= 4 ? THIRD_MS : CARD_MS;
        t.later(() => {
          setShown(i + 1);
          SFX.reel(0.8);
        }, at);
      }
      t.later(end, at + 260);
    });
  }

  const returned = over ? over.lines.reduce((sum, line) => sum + line.returned, 0) : 0;

  return (
    <GameFrame
      game="baccarat"
      {...frame(t)}
      rules={<Rules />}
      rail={
        <>
          <div className="g-field" role="group" aria-label="Chip">
            <div className="g-label">
              Chip
              <span>{coins(limits.minBet)} to {coins(limits.maxBet)} MC in total</span>
            </div>
            <div className="g-chips">
              {CHIPS.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={chip === value}
                  aria-label={`${value} coin chip`}
                  disabled={t.locked}
                  onClick={() => {
                    SFX.click();
                    setChip(value);
                  }}
                >
                  <Chip amount={value} />
                </button>
              ))}
            </div>
          </div>
          <div className="g-pair three">
            <button type="button" className="g-btn quiet" disabled={t.locked || !placed.length} onClick={() => change(placed.slice(0, -1))}>
              Undo
            </button>
            <button type="button" className="g-btn quiet" disabled={t.locked || !placed.length} onClick={() => change([])}>
              Clear
            </button>
            <button type="button" className="g-btn quiet" disabled={t.locked || !last.length} onClick={() => change(last)}>
              Repeat
            </button>
          </div>
          <button type="button" className="g-btn" disabled={t.locked || Boolean(problem)} onClick={deal}>
            {t.locked ? 'Dealing…' : (problem ?? `Deal for ${coins(staked)} MC`)}
          </button>
          <Readout label="On the table">{coins(staked)} MC</Readout>
          {refusal ?? t.error ? <p className="g-error" role="alert">{refusal ?? t.error}</p> : null}
        </>
      }
    >
      <div className="g-versus">
        {(['player', 'banker'] as const).map((side) => (
          <section key={side} className={`g-side ${side}${over?.result === side ? ' won' : ''}`} aria-label={BACCARAT_LABELS[side]}>
            <h2>
              {BACCARAT_LABELS[side]}
              <b>{up(side).length ? baccaratTotal(up(side)) : '–'}</b>
            </h2>
            <div className="g-fan">
              {up(side).length === 0 ? <><i className="g-slot" /><i className="g-slot" /></> : null}
              {up(side).map((card, i) => <PlayingCard key={i} card={card} />)}
            </div>
          </section>
        ))}
      </div>

      <p className={`g-say ${over ? over.result : ''}`} role="status">
        {over ? (
          <>
            <b>{over.result === 'tie' ? 'Tie' : `${BACCARAT_LABELS[over.result]} wins`}{over.natural ? ' with a natural' : ''}. </b>
            {returned > 0 ? `Returned ${coins(returned)} MC` : 'Nothing back this time'}
          </>
        ) : t.locked ? '' : 'Tap a spot to place your chip'}
      </p>

      <div className="g-layout">
        {(['playerPair', 'tie', 'bankerPair', 'player', 'banker'] as const).map((bet) => {
          const line = over?.lines.find((l) => l.bet === bet);
          return (
            <button
              key={bet}
              type="button"
              className={`s-${bet}${line ? ` ${line.result}` : ''}`}
              disabled={t.locked}
              aria-label={`Put ${chip} on ${BACCARAT_LABELS[bet]}. Staked: ${spread[bet]}`}
              onClick={() => place(bet)}
            >
              <b>{BACCARAT_LABELS[bet]}</b>
              <small>{BACCARAT_PAYTABLE.find((row) => row.bet === bet)!.pays.replace(' : ', ' to ')}</small>
              {spread[bet] > 0 ? <Chip key={spread[bet]} amount={spread[bet]} /> : null}
              {line && line.returned > 0 ? <em>+{coins(line.returned)}</em> : null}
            </button>
          );
        })}
      </div>
    </GameFrame>
  );
}

function Rules() {
  return (
    <>
      <div>
        <h3>What this table pays</h3>
        <p>Every spot returns 99% before wins are rounded down to whole coins.</p>
        <dl>
          {BACCARAT_PAYTABLE.map((row) => <div key={row.bet}><dt>{row.label}</dt><dd>{row.pays}</dd></div>)}
        </dl>
      </div>
      <div>
        <h3>What a casino pays</h3>
        <p>98.76% on Player, 98.94% on Banker, 85.64% on Tie, 89.64% on a pair.</p>
        <dl>
          {BACCARAT_PAYTABLE.map((row) => <div key={row.bet}><dt>{row.label}</dt><dd>{row.casino}</dd></div>)}
        </dl>
      </div>
      <div>
        <h3>Table</h3>
        <p>Nearest to 9 wins. The cards draw by fixed rules.</p>
        <dl>
          {BACCARAT_RULES.map((rule) => <div key={rule.label}><dt>{rule.label}</dt><dd>{rule.value}</dd></div>)}
        </dl>
      </div>
    </>
  );
}
