'use client';

import { useState } from 'react';
import { KENO_MAX_PICKS, KENO_RISKS, KENO_RISK_LABELS, kenoPaytable, type KenoRisk } from '@/lib/games';
import { SFX } from '@/lib/sfx';
import { Gem } from './art';
import { BetField, GameFrame, Segmented, SignInToPlay, type Limits } from './shared';
import { PlayButton } from './PlayButton';
import { frame } from './Dice';
import { useTable } from './useTable';

const NUMBERS = Array.from({ length: 40 }, (_, i) => i + 1);

export function Keno({ limits, soundOn }: { limits: Limits; soundOn: boolean }) {
  const t = useTable('keno', limits, soundOn);
  const [risk, setRisk] = useState<KenoRisk>('classic');
  const [picks, setPicks] = useState<number[]>([]);
  const [drawn, setDrawn] = useState<number[]>([]);

  if (t.signedOut) return <SignInToPlay game="keno" />;

  const row = picks.length ? kenoPaytable(risk, picks.length) : null;
  const hits = drawn.filter((n) => picks.includes(n)).length;
  const settled = t.tone !== 'idle';

  function clearRound() {
    setDrawn([]);
    t.setTone('idle');
  }

  function toggle(n: number) {
    clearRound();
    if (picks.includes(n)) {
      SFX.unpick();
      setPicks(picks.filter((x) => x !== n));
    } else if (picks.length < KENO_MAX_PICKS) {
      SFX.pick(picks.length);
      setPicks([...picks, n]);
    }
  }

  function autoPick() {
    clearRound();
    SFX.click();
    // Keeps what is already picked and fills the rest.
    const pool = NUMBERS.filter((n) => !picks.includes(n) || picks.length === KENO_MAX_PICKS);
    const next = picks.length === KENO_MAX_PICKS ? [] : [...picks];
    while (next.length < KENO_MAX_PICKS) {
      next.push(...pool.splice(Math.floor(Math.random() * pool.length), 1));
    }
    setPicks(next);
  }

  function submit() {
    setDrawn([]);
    void t.place({ risk, picks }, (result, settle, still) => {
      const balls = result.outcome.drawn as number[];
      if (still) {
        setDrawn(balls);
        return settle();
      }
      let hit = 0;
      balls.forEach((n, i) => {
        t.later(() => {
          setDrawn(balls.slice(0, i + 1));
          if (picks.includes(n)) SFX.pop(hit++);
          else SFX.tick(0.2);
        }, 140 + i * 115);
      });
      t.later(settle, 140 + balls.length * 115);
    });
  }

  return (
    <GameFrame
      game="keno"
      {...frame(t)}
      rail={
        <>
          <BetField bet={t.bet} setBet={t.setBet} limits={limits} balance={t.balance} disabled={t.locked} />
          <Segmented
            label="Risk"
            options={KENO_RISKS.map((r) => ({ value: r, label: KENO_RISK_LABELS[r] }))}
            value={risk}
            disabled={t.locked}
            onChange={(next) => {
              setRisk(next);
              clearRound();
            }}
          />
          <div className="g-pair">
            <button type="button" className="g-btn quiet" disabled={t.locked} onClick={autoPick}>
              Auto pick
            </button>
            <button
              type="button"
              className="g-btn quiet"
              disabled={t.locked || picks.length === 0}
              onClick={() => {
                setPicks([]);
                clearRound();
              }}
            >
              Clear
            </button>
          </div>
          <PlayButton table={t} blocked={picks.length ? null : 'Pick at least one number'} onClick={submit} />
        </>
      }
    >
      <div className="g-keno">
        {NUMBERS.map((n) => {
          const picked = picks.includes(n);
          const out = drawn.includes(n);
          return (
            <button
              key={n}
              type="button"
              className={`g-tile${picked ? ' pick' : ''}${out ? (picked ? ' hit' : ' miss') : ''}`}
              disabled={t.locked}
              aria-pressed={picked}
              aria-label={`${n}${out ? (picked ? ', matched' : ', drawn') : ''}`}
              onClick={() => toggle(n)}
            >
              {out && picked ? <Gem /> : null}
              <span>{n}</span>
            </button>
          );
        })}
      </div>
      {row ? (
        <ol className="g-pays" aria-label="What each number of matches pays">
          {row.map((value, count) => (
            <li key={count} className={drawn.length && hits === count ? (settled ? `on ${t.tone}` : 'on') : undefined}>
              <b>{value}×</b>
              <span>{count} hit{count === 1 ? '' : 's'}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="g-hint">Pick up to {KENO_MAX_PICKS} numbers to see what they pay.</p>
      )}
    </GameFrame>
  );
}
