'use client';

import { useState } from 'react';
import { coins } from '@/lib/format';
import { MINES_MAX, MINES_MIN, STEP_TILES, maxSteps, stepMultiplier, capPayout } from '@/lib/games';
import { SFX } from '@/lib/sfx';
import { Gem, Mine } from './art';
import { BetField, GameFrame, Readout, SignInToPlay, WinPanel, type Limits } from './shared';
import { useStep } from './useStep';

const TILES = Array.from({ length: STEP_TILES.mines }, (_, i) => i);

export function Mines({ limits, soundOn }: { limits: Limits; soundOn: boolean }) {
  const s = useStep('mines', limits, soundOn);
  const [mines, setMines] = useState(3);
  /** The tile waiting on the server. */
  const [pending, setPending] = useState<number | null>(null);

  if (s.signedOut) return <SignInToPlay game="mines" />;

  const { view, playing } = s;
  const count = view?.traps ?? mines;
  const over = view && !playing ? view : null;
  /** Gems found, which leaves out the mine that ended a round. */
  const taken = view ? view.picks.length - (view.phase === 'lost' ? 1 : 0) : 0;

  async function open() {
    SFX.bet();
    const next = await s.send({ op: 'open', traps: mines });
    if (next) s.show(next);
  }

  async function take(tile: number) {
    if (!playing || s.busy || view!.picks.includes(tile)) return;
    setPending(tile);
    const next = await s.send({ op: 'step', tile });
    setPending(null);
    if (!next) return;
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

  function random() {
    const left = TILES.filter((tile) => !view!.picks.includes(tile));
    void take(left[Math.floor(Math.random() * left.length)]);
  }

  return (
    <GameFrame
      game="mines"
      rounds={s.state?.rounds ?? null}
      state={s.state}
      rotate={s.rotate}
      muted={s.muted}
      onToggleSound={s.toggleSound}
      rail={
        <>
          <BetField bet={s.bet} setBet={s.setBet} limits={limits} balance={s.balance} disabled={playing || s.busy} />
          <div className="g-field">
            <label htmlFor="mines">
              Mines
              <span>{STEP_TILES.mines - count} gems</span>
            </label>
            <div className="g-slide">
              <input
                id="mines"
                type="range"
                min={MINES_MIN}
                max={MINES_MAX}
                value={count}
                disabled={playing || s.busy}
                onChange={(event) => {
                  setMines(Number(event.target.value));
                  s.clear();
                }}
              />
              <output htmlFor="mines">{count}</output>
            </div>
          </div>

          {playing ? (
            <>
              <button type="button" className="g-btn cash" disabled={s.busy || taken === 0} onClick={cashOut}>
                {taken === 0 ? 'Pick a tile' : `Cash out ${coins(view!.payout)} MC`}
              </button>
              <button type="button" className="g-btn quiet" disabled={s.busy} onClick={random}>
                Pick a random tile
              </button>
            </>
          ) : (
            <button type="button" className="g-btn" disabled={s.busy || Boolean(s.problem)} onClick={open}>
              {s.problem ?? `Bet ${coins(s.bet)} MC`}
            </button>
          )}

          <Readout label="Next gem pays">
            {!playing || taken < maxSteps('mines', count)
              ? `${coins(capPayout(playing ? view!.bet : s.bet, stepMultiplier('mines', count, (playing ? taken : 0) + 1)))} MC`
              : '–'}
          </Readout>
          {s.error ? (
            <p className="g-error" role="alert">
              {s.error}
            </p>
          ) : null}
        </>
      }
    >
      <div className={`g-mines${over ? ' over' : ''}`}>
        {TILES.map((tile) => {
          const picked = view?.picks.includes(tile) ?? false;
          const mine = over?.reveal?.includes(tile) ?? false;
          const face = mine ? 'mine' : picked || over ? 'gem' : 'closed';
          return (
            <button
              key={tile}
              type="button"
              className={`g-cell ${face}${picked ? ' picked' : ''}${pending === tile ? ' wait' : ''}`}
              disabled={!playing || picked || s.busy}
              aria-label={`Tile ${tile + 1}${face === 'closed' ? '' : `, ${face}`}`}
              onClick={() => take(tile)}
            >
              {face === 'mine' ? <Mine /> : face === 'gem' ? <Gem /> : null}
            </button>
          );
        })}
        {over?.phase === 'won' ? <WinPanel multiplier={over.multiplier} payout={over.payout} /> : null}
      </div>
      <Ladder traps={count} taken={taken} />
      <p className="sr-only" role="status">
        {over?.phase === 'lost' ? 'You hit a mine.' : playing ? `${taken} gems found, ${view!.multiplier}×` : ''}
      </p>
    </GameFrame>
  );
}

/** The next few multipliers, with where the player is now. */
function Ladder({ traps, taken }: { traps: number; taken: number }) {
  const last = maxSteps('mines', traps);
  const from = Math.max(1, Math.min(taken, last - 5));
  const steps = Array.from({ length: Math.min(6, last) }, (_, i) => from + i).filter((n) => n <= last);
  return (
    <ol className="g-ladder" aria-label="What each gem pays">
      {steps.map((n) => (
        <li key={n} className={n === taken ? 'on' : n < taken ? 'done' : undefined}>
          <b>{stepMultiplier('mines', traps, n).toLocaleString('en-GB', { minimumFractionDigits: 2 })}×</b>
          <span>{n} gem{n === 1 ? '' : 's'}</span>
        </li>
      ))}
    </ol>
  );
}
