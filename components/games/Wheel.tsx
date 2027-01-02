'use client';

import { useMemo, useState } from 'react';
import { WHEELS, WHEEL_RISKS, WHEEL_RISK_LABELS, wheelTopPayout, type WheelRisk } from '@/lib/games';
import { SFX } from '@/lib/sfx';
import { BetField, GameFrame, Readout, Segmented, SignInToPlay, type Limits } from './shared';
import { PlayButton } from './PlayButton';
import { frame } from './Dice';
import { useTable } from './useTable';

const SPIN_MS = 4300;
const PAINT = ['#5db4ff', '#3ddc97', '#ffd166', '#ffa53b', '#ff5c7a', '#c59bff'];
const BLANK = '#323b52';

/** Each multiplier on a wheel, lowest first, with its colour and how often it lands. */
function prizes(segments: readonly number[]) {
  const values = [...new Set(segments)].sort((a, b) => a - b);
  const paying = values.filter((v) => v > 0);
  return values.map((value) => ({
    value,
    colour: value === 0 ? BLANK : PAINT[paying.indexOf(value) % PAINT.length],
    chance: segments.filter((s) => s === value).length / segments.length,
  }));
}

/** One slice of the disc, clockwise from the top. */
function slice(index: number, count: number): string {
  const at = (i: number) => {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    return `${(200 + Math.cos(angle) * 190).toFixed(2)} ${(200 + Math.sin(angle) * 190).toFixed(2)}`;
  };
  return `M200 200L${at(index)}A190 190 0 0 1 ${at(index + 1)}Z`;
}

export function Wheel({ limits, soundOn }: { limits: Limits; soundOn: boolean }) {
  const t = useTable('wheel', limits, soundOn);
  const [risk, setRisk] = useState<WheelRisk>('medium');
  const [angle, setAngle] = useState(0);
  const [landed, setLanded] = useState<number | null>(null);

  const segments = WHEELS[risk];
  const legend = useMemo(() => prizes(segments), [segments]);
  const colourOf = (value: number) => legend.find((p) => p.value === value)?.colour;

  if (t.signedOut) return <SignInToPlay game="wheel" />;

  function submit() {
    setLanded(null);
    void t.place({ risk }, (result, settle, still) => {
      const index = Number(result.outcome.index);
      const step = 360 / segments.length;
      // Six whole turns, then stop with the pointer over the winning slice.
      setAngle((now) => Math.ceil(now / 360) * 360 + 360 * 6 + (360 - (index * step + step / 2)));
      if (!still) {
        // Clicks that thin out as the wheel slows.
        let elapsed = 0;
        for (let k = 0; k < 34; k++) {
          elapsed += 28 + k * k * 0.62;
          if (elapsed > SPIN_MS - 100) break;
          t.later(() => SFX.reel(1 - k / 34), elapsed);
        }
      }
      t.later(
        () => {
          setLanded(segments[index]);
          settle();
        },
        still ? 0 : SPIN_MS,
      );
    });
  }

  return (
    <GameFrame
      game="wheel"
      {...frame(t)}
      rail={
        <>
          <BetField bet={t.bet} setBet={t.setBet} limits={limits} balance={t.balance} disabled={t.locked} />
          <Segmented
            label="Risk"
            options={WHEEL_RISKS.map((r) => ({ value: r, label: WHEEL_RISK_LABELS[r] }))}
            value={risk}
            disabled={t.locked}
            onChange={(next) => {
              setRisk(next);
              setLanded(null);
              t.setTone('idle');
            }}
          />
          <PlayButton table={t} onClick={submit} />
          <Readout label="Top prize">{wheelTopPayout(risk)}×</Readout>
        </>
      }
    >
      <div className="g-wheel">
        <svg viewBox="0 0 40 40" className="g-pointer" aria-hidden>
          <path d="M20 38 5 8q-2-6 5-6h20q7 0 5 6z" fill="#ffd166" stroke="#201a05" strokeWidth="2" />
        </svg>
        <svg viewBox="0 0 400 400" className="g-disc" style={{ transform: `rotate(${angle}deg)` }} aria-hidden>
          <circle cx="200" cy="200" r="198" fill="#2a3144" />
          {segments.map((value, i) => (
            <g key={i}>
              <path d={slice(i, segments.length)} fill={colourOf(value)} stroke="#0e121b" strokeWidth="3" />
              {value > 0 ? (
                <text
                  x="200"
                  y="36"
                  transform={`rotate(${((i + 0.5) * 360) / segments.length} 200 200)`}
                  textAnchor="middle"
                  className="g-slice"
                >
                  {value}
                </text>
              ) : null}
            </g>
          ))}
          <circle cx="200" cy="200" r="92" fill="#171b26" stroke="#0e121b" strokeWidth="8" />
        </svg>
        <div className={`g-hub ${t.tone}`} aria-live="polite">
          {landed === null ? '' : `${landed}×`}
        </div>
      </div>
      <ul className="g-legend">
        {legend.map(({ value, colour, chance }) => (
          <li key={value} className={landed === value ? 'on' : undefined} style={{ borderColor: colour }}>
            <b>{value}×</b>
            <span>{(chance * 100).toFixed(1)}%</span>
          </li>
        ))}
      </ul>
    </GameFrame>
  );
}
