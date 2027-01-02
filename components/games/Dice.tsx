'use client';

import { useState } from 'react';
import { DICE_MAX_CHANCE, diceChance, diceMultiplier } from '@/lib/games';
import { SFX } from '@/lib/sfx';
import { BetField, GameFrame, Segmented, SignInToPlay, type Limits } from './shared';
import { PlayButton } from './PlayButton';
import { useTable } from './useTable';

/** The targets that keep the win chance between 2% and 95%. */
const RANGE = { under: [2, DICE_MAX_CHANCE], over: [100 - DICE_MAX_CHANCE, 98] } as const;

export function Dice({ limits, soundOn }: { limits: Limits; soundOn: boolean }) {
  const t = useTable('dice', limits, soundOn);
  const [direction, setDirection] = useState<'over' | 'under'>('over');
  const [target, setTarget] = useState(50);
  const [roll, setRoll] = useState<number | null>(null);

  if (t.signedOut) return <SignInToPlay game="dice" />;

  const chance = diceChance(target, direction);
  const multiplier = diceMultiplier(chance);
  const [low, high] = RANGE[direction];

  function submit() {
    setRoll(null);
    void t.place({ target, direction }, (result, settle, still) => {
      const landed = Number(result.outcome.roll);
      // A short tumble, then the number the server already decided.
      if (!still) {
        for (let i = 0; i < 9; i++) {
          t.later(() => {
            setRoll(Math.random() * 100);
            SFX.tick(i / 9);
          }, i * 42);
        }
      }
      t.later(
        () => {
          setRoll(landed);
          settle();
        },
        still ? 0 : 400,
      );
    });
  }

  return (
    <GameFrame
      game="dice"
      {...frame(t)}
      rail={
        <>
          <BetField bet={t.bet} setBet={t.setBet} limits={limits} balance={t.balance} disabled={t.locked} />
          <Segmented
            label="Win when the roll is"
            options={[
              { value: 'under', label: 'Under' },
              { value: 'over', label: 'Over' },
            ]}
            value={direction}
            disabled={t.locked}
            onChange={(next) => {
              // Flip the target too, so switching sides keeps the same odds.
              setDirection(next);
              if (next !== direction) setTarget(100 - target);
              setRoll(null);
              t.setTone('idle');
            }}
          />
          <PlayButton table={t} multiplier={multiplier} onClick={submit} />
        </>
      }
    >
      <div className={`g-number ${t.tone}`} aria-live="polite">
        {roll === null ? '–' : roll.toFixed(2)}
      </div>
      <div className="g-track">
        <div
          className={`g-bar ${direction}`}
          style={{ '--at': `${target}%` } as React.CSSProperties}
          aria-hidden
        />
        {roll !== null ? (
          <div className={`g-pin ${t.tone}`} style={{ left: `${roll}%` }} aria-hidden>
            {roll.toFixed(2)}
          </div>
        ) : null}
        <input
          type="range"
          min={low}
          max={high}
          value={target}
          disabled={t.locked}
          aria-label={`Roll ${direction}`}
          style={{ left: `${low}%`, width: `${high - low}%` }}
          onChange={(event) => {
            setTarget(Number(event.target.value));
            setRoll(null);
            t.setTone('idle');
          }}
        />
        <div className="g-scale" aria-hidden>
          <span>0</span>
          <span>25</span>
          <span>50</span>
          <span>75</span>
          <span>100</span>
        </div>
      </div>
      <dl className="g-facts">
        <div>
          <dt>Multiplier</dt>
          <dd>{multiplier.toFixed(4)}×</dd>
        </div>
        <div>
          <dt>Roll {direction}</dt>
          <dd>{target.toFixed(2)}</dd>
        </div>
        <div>
          <dt>Win chance</dt>
          <dd>{chance.toFixed(2)}%</dd>
        </div>
      </dl>
    </GameFrame>
  );
}

/** What the frame takes straight from the table. */
export const frame = (t: ReturnType<typeof useTable>) => ({
  rounds: t.rounds,
  state: t.state,
  rotate: t.rotate,
  muted: t.muted,
  onToggleSound: t.toggleSound,
});
