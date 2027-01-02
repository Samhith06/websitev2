'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { publishBalance } from '@/lib/balance-bus';
import { SFX, initSound, setSound, soundEnabled } from '@/lib/sfx';
import { betProblem, prefersStill, useGame, type Limits, type PlayResult } from './shared';
import type { GameSlug } from '@/lib/types';

/** `push` is a round that handed back exactly what was staked. */
export type Tone = 'idle' | 'win' | 'push' | 'lose';

/** Muting, remembered per device and starting from the account's setting. */
export function useSound(soundOn: boolean) {
  const [muted, setMuted] = useState(!soundOn);
  useEffect(() => {
    initSound(soundOn);
    setMuted(!soundEnabled());
  }, [soundOn]);
  return {
    muted,
    toggleSound: () => {
      setSound(muted);
      setMuted(!muted);
    },
  };
}

/** Timeouts that are all dropped when the game goes away. */
export function useLater() {
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    const list = timers.current;
    return () => list.forEach(clearTimeout);
  }, []);
  return useCallback((fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  }, []);
}

/**
 * What every game but blackjack, Mines and Chicken Run shares: a stake, one request, and an
 * animation that lands on the answer that came back.
 *
 * Nothing here decides an outcome. A round settles on the server the instant
 * the response arrives, but the player is still watching the wheel slow down,
 * so the settled round is held out of the history and the balance until the
 * animation reaches it. Otherwise both would announce the result early.
 */
export function useTable(slug: GameSlug, limits: Limits, soundOn: boolean) {
  const game = useGame(slug);
  const { state, busy, play } = game;
  const [bet, setBet] = useState(limits.minBet);
  const [tone, setTone] = useState<Tone>('idle');
  const [animating, setAnimating] = useState(false);
  const [held, setHeld] = useState<string | null>(null);
  const sound = useSound(soundOn);
  const later = useLater();

  const round = held ? state?.rounds.find((r) => r.id === held) : undefined;
  // The server moved the balance by `payout - bet`, so undoing that gives
  // exactly what the player had before they pressed the button. Null until the
  // first load: "we don't know yet" must not read as "you have nothing".
  const balance = state ? state.balance - (round ? round.payout - round.bet : 0) : null;

  // The header's coin pill is rendered on the server and cannot see a round.
  useEffect(() => {
    if (balance !== null) publishBalance(balance);
  }, [balance]);

  /**
   * Stake and reveal. `reveal` animates and then calls `settle`, which is the
   * only thing that gives the answer away: the colour, the sound, the history.
   */
  async function place(
    payload: Record<string, unknown>,
    reveal: (result: PlayResult, settle: () => void, still: boolean) => void,
  ) {
    if (busy || animating) return;
    setTone('idle');
    setAnimating(true);
    SFX.bet();

    const result = await play({ bet, ...payload });
    if (!result) return setAnimating(false);
    setHeld(result.id);

    reveal(
      result,
      () => {
        const net = result.payout - result.bet;
        setTone(net > 0 ? 'win' : net === 0 ? 'push' : 'lose');
        if (net < 0) SFX.lose();
        else if (result.multiplier >= 10) SFX.bigwin();
        else SFX.win(result.multiplier);
        setHeld(null);
        setAnimating(false);
      },
      prefersStill(),
    );
  }

  return {
    ...game,
    ...sound,
    bet,
    setBet,
    balance,
    tone,
    setTone,
    later,
    place,
    limits,
    /** No second bet while the first is still landing. */
    locked: busy || animating,
    problem: betProblem(bet, limits, balance),
    rounds: state ? state.rounds.filter((r) => r.id !== held) : null,
  };
}

export type Table = ReturnType<typeof useTable>;
