'use client';

import { useEffect, useRef, useState } from 'react';
import { coins } from '@/lib/format';
import {
  CHICKEN_CARS, CHICKEN_LABELS, CHICKEN_LEVELS, STEP_TILES, chickenLevel, maxSteps, stepMultiplier,
  type ChickenLevel,
} from '@/lib/games';
import { SFX } from '@/lib/sfx';
import { Car, Chicken } from './art';
import {
  BetField, GameFrame, Readout, Segmented, SignInToPlay, WinPanel, prefersStill, type Limits,
} from './shared';
import { useStep } from './useStep';
import type { StepView } from '@/lib/store/step-games';

const HOP_MS = 340;
const CRASH_MS = 520;

export function ChickenRun({ limits, soundOn }: { limits: Limits; soundOn: boolean }) {
  const s = useStep('chicken', limits, soundOn);
  const [level, setLevel] = useState<ChickenLevel>('easy');
  /** A hop on its way to being shown: the lane, and whether a car is in it. */
  const [hop, setHop] = useState<{ lane: number; hit: boolean } | null>(null);
  const road = useRef<HTMLDivElement>(null);

  const { view, playing } = s;
  const shownLevel = playing || view ? chickenLevel(view!.traps) : level;
  const traps = CHICKEN_CARS[playing ? shownLevel : level];
  const over = view && !playing ? view : null;
  const crossed = view?.picks.length ?? 0;
  /** The lane the chicken stands in, or -1 on the kerb. */
  const at = hop ? hop.lane : crossed - 1;
  const crashed = hop?.hit || over?.phase === 'lost';

  // Keep the chicken in sight with the lanes ahead of it on screen.
  useEffect(() => {
    const box = road.current;
    const lane = box?.querySelector<HTMLElement>('.g-lane');
    if (!box || !lane) return;
    box.scrollTo({
      left: Math.max(0, (at - 1) * lane.offsetWidth),
      behavior: prefersStill() ? 'auto' : 'smooth',
    });
  }, [at]);

  if (s.signedOut) return <SignInToPlay game="chicken" />;

  const lanes = maxSteps('chicken', traps);
  const locked = s.busy || hop !== null;

  async function open() {
    SFX.bet();
    const next = await s.send({ op: 'open', traps: CHICKEN_CARS[level] });
    if (next) s.show(next);
  }

  async function cross() {
    if (!playing || locked) return;
    const next = await s.send({ op: 'step' });
    if (!next || next.picks.length === view!.picks.length) return;
    if (prefersStill()) return finish(next);

    const hit = next.phase === 'lost';
    SFX.pick(next.picks.length);
    setHop({ lane: next.picks.length - 1, hit });
    s.later(() => finish(next), hit ? CRASH_MS : HOP_MS);
  }

  function finish(next: StepView) {
    setHop(null);
    s.show(next);
    if (next.phase === 'lost') SFX.lose();
    else if (next.phase === 'won') SFX.bigwin();
    else SFX.pop(next.picks.length);
  }

  async function cashOut() {
    const next = await s.send({ op: 'cashout' });
    if (!next) return;
    s.show(next);
    if (next.multiplier >= 10) SFX.bigwin();
    else SFX.win(next.multiplier);
  }

  const pays = (n: number) =>
    `${stepMultiplier('chicken', traps, n).toLocaleString('en-GB', { minimumFractionDigits: 2 })}×`;

  return (
    <GameFrame
      game="chicken"
      rounds={s.state?.rounds ?? null}
      state={s.state}
      rotate={s.rotate}
      muted={s.muted}
      onToggleSound={s.toggleSound}
      rail={
        <>
          <BetField bet={s.bet} setBet={s.setBet} limits={limits} balance={s.balance} disabled={playing || locked} />
          <Segmented
            label="Difficulty"
            options={CHICKEN_LEVELS.map((value) => ({ value, label: CHICKEN_LABELS[value] }))}
            value={playing ? shownLevel : level}
            disabled={playing || locked}
            onChange={(next) => {
              setLevel(next);
              if (over) s.clear();
            }}
          />
          {playing ? (
            <>
              <button type="button" className="g-btn" disabled={locked} onClick={cross}>
                Cross to {pays(crossed + 1)}
              </button>
              <button type="button" className="g-btn cash" disabled={locked || crossed === 0} onClick={cashOut}>
                {crossed === 0 ? 'Cross a lane to cash out' : `Cash out ${coins(view!.payout)} MC`}
              </button>
            </>
          ) : (
            <button type="button" className="g-btn" disabled={locked || Boolean(s.problem)} onClick={open}>
              {s.problem ?? `Bet ${coins(s.bet)} MC`}
            </button>
          )}
          <Readout label="Cars">
            {traps} in {STEP_TILES.chicken} lanes
          </Readout>
          <Readout label="Cross every lane">{pays(lanes)}</Readout>
          {s.error ? (
            <p className="g-error" role="alert">
              {s.error}
            </p>
          ) : null}
        </>
      }
    >
      <div className="g-road" ref={road} tabIndex={0} aria-label="The road">
        <div className="g-kerb" />
        {Array.from({ length: lanes }, (_, lane) => {
          const safe = lane < crossed && !(over?.phase === 'lost' && lane === crossed - 1);
          const next = playing && !hop && lane === crossed;
          const trap = Boolean(over?.reveal?.includes(lane));
          const crash = lane === at && crashed;
          const label = pays(lane + 1);
          return (
            <div className={`g-lane${safe ? ' safe' : ''}${trap ? ' trap' : ''}`} key={lane}>
              {/* Passing traffic, for looks. It follows the lane's number, so it
                  says nothing about where the real cars are. */}
              {!over && lane > at ? (
                <div
                  className="g-traffic"
                  style={{
                    animationDuration: `${2.4 + ((lane * 7) % 5) * 0.45}s`,
                    animationDelay: `-${((lane * 13) % 9) * 0.4}s`,
                  }}
                  aria-hidden
                >
                  <Car paint={lane * 3} />
                </div>
              ) : null}
              {crash ? (
                <div className="g-crash" aria-hidden>
                  <Car paint={0} />
                </div>
              ) : trap ? (
                <div className="g-parked" aria-hidden>
                  <Car paint={lane} />
                </div>
              ) : null}
              {safe && !over ? <div className="g-barrier" aria-hidden /> : null}
              {next ? (
                <button type="button" className="g-disc-btn" disabled={locked} onClick={cross} aria-label={`Cross to ${label}`}>
                  {label}
                </button>
              ) : (
                <div className="g-disc-btn">{label}</div>
              )}
            </div>
          );
        })}
        <div className="g-far" />
        <div
          className={`g-bird${crashed ? ' hit' : ''}`}
          style={{ '--lane': at } as React.CSSProperties}
          aria-hidden
        >
          <div key={at} className={at >= 0 ? 'hop' : undefined}>
            <Chicken />
          </div>
        </div>
      </div>
      {over?.phase === 'won' ? <WinPanel multiplier={over.multiplier} payout={over.payout} /> : null}
      <p className="sr-only" role="status">
        {over?.phase === 'lost' ? 'The chicken was hit.' : playing ? `${crossed} lanes crossed` : ''}
      </p>
    </GameFrame>
  );
}
