'use client';

import { useState } from 'react';
import { limboMultiplier } from '@/lib/games';
import { SFX } from '@/lib/sfx';
import { BetField, GameFrame, SignInToPlay, type Limits } from './shared';
import { PlayButton } from './PlayButton';
import { frame } from './Dice';
import { useTable } from './useTable';

const QUICK = [1.5, 2, 5, 10, 100];
const MIN = 1.01;
const MAX = 1_000_000;
const STEPS = 18;

export function Limbo({ limits, soundOn }: { limits: Limits; soundOn: boolean }) {
  const t = useTable('limbo', limits, soundOn);
  const [text, setText] = useState('2.00');
  const [shown, setShown] = useState<number | null>(null);
  const [run, setRun] = useState(0);

  if (t.signedOut) return <SignInToPlay game="limbo" />;

  const typed = Number(text);
  const valid = typed >= MIN && typed <= MAX;
  // The server pays the target cut to two decimals, so that is what is sent.
  const target = limboMultiplier(typed);

  function choose(next: string) {
    setText(next);
    setShown(null);
    t.setTone('idle');
  }

  function submit() {
    setShown(null);
    setRun((n) => n + 1);
    void t.place({ target }, (result, settle, still) => {
      const landed = Number(result.outcome.result);
      if (!still) {
        for (let i = 1; i < STEPS; i++) {
          t.later(() => {
            // Climbs by multiplying, so 1.2× and 900× both take the same time.
            setShown(Math.pow(landed, i / STEPS));
            SFX.tick(i / STEPS);
          }, i * 44);
        }
      }
      t.later(
        () => {
          setShown(landed);
          settle();
        },
        still ? 0 : STEPS * 44,
      );
    });
  }

  return (
    <GameFrame
      game="limbo"
      {...frame(t)}
      rail={
        <>
          <BetField bet={t.bet} setBet={t.setBet} limits={limits} balance={t.balance} disabled={t.locked} />
          <div className="g-field">
            <label htmlFor="limbo-target">Target multiplier</label>
            <input
              id="limbo-target"
              className="g-input"
              inputMode="decimal"
              value={text}
              disabled={t.locked}
              onChange={(event) => choose(event.target.value.replace(/[^\d.]/g, '').slice(0, 10))}
              onBlur={() => setText(Math.min(MAX, Math.max(MIN, target || MIN)).toFixed(2))}
            />
            <div className="g-quick">
              {QUICK.map((value) => (
                <button
                  key={value}
                  type="button"
                  disabled={t.locked}
                  aria-pressed={typed === value}
                  onClick={() => choose(value.toFixed(2))}
                >
                  {value}×
                </button>
              ))}
            </div>
          </div>
          <PlayButton
            table={t}
            multiplier={valid ? target : undefined}
            blocked={valid ? null : `Target is ${MIN}× to 1,000,000×`}
            onClick={submit}
          />
        </>
      }
    >
      <svg className={`g-climb ${t.tone}`} viewBox="0 0 600 300" preserveAspectRatio="none" aria-hidden>
        <path key={run} className={shown === null ? '' : 'go'} d="M0 292C260 286 440 220 600 20" />
      </svg>
      <div className={`g-number big ${t.tone}`} aria-live="polite">
        {(shown ?? 1).toFixed(2)}×
      </div>
      <dl className="g-facts">
        <div>
          <dt>You win at</dt>
          <dd>{valid ? `${target.toFixed(2)}× or more` : '–'}</dd>
        </div>
        <div>
          <dt>Win chance</dt>
          <dd>{valid ? `${Number((99 / target).toPrecision(4))}%` : '–'}</dd>
        </div>
      </dl>
    </GameFrame>
  );
}
