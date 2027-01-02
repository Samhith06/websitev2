'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { publishBalance } from '@/lib/balance-bus';
import { betProblem, messageFor, newKey, useGame, type Limits } from './shared';
import { useLater, useSound } from './useTable';
import type { StepGame } from '@/lib/games';
import type { StepView } from '@/lib/store/step-games';

/**
 * What Mines and Chicken Run share: open a round, take tiles one at a time,
 * cash out. The server holds the round, so a reload picks it up where it was.
 *
 * `send` asks the server and hands back its answer without showing it, so a
 * game can animate first. `show` puts it on screen, with the balance and the
 * history moving at the same moment.
 */
export function useStep(slug: StepGame, limits: Limits, soundOn: boolean) {
  const game = useGame(slug);
  const { state, setState, reload, setError, setSignedOut } = game;
  const [view, setView] = useState<StepView | null>(null);
  const [bet, setBet] = useState(limits.minBet);
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  const sound = useSound(soundOn);
  const later = useLater();

  const balance = state?.balance ?? null;
  useEffect(() => {
    if (balance !== null) publishBalance(balance);
  }, [balance]);

  const show = useCallback(
    (next: StepView) => {
      setView(next);
      setState(
        (prev) =>
          prev && {
            ...prev,
            balance: next.balance,
            nonce: Math.max(prev.nonce, next.nonce + 1),
            rounds: next.settled ? [next.settled, ...prev.rounds].slice(0, 20) : prev.rounds,
          },
      );
    },
    [setState],
  );

  /** The round the server has open, or null. Throws when it cannot be reached. */
  const fetchOpen = useCallback(async (): Promise<StepView | null> => {
    const response = await fetch(`/api/games/step?game=${slug}`);
    if (!response.ok) throw new Error(String(response.status));
    return (await response.json()).round;
  }, [slug]);

  // Pick up a round left open by a reload or another tab.
  useEffect(() => {
    fetchOpen()
      .then((open) => {
        if (!open) return;
        setView(open);
        setBet(open.bet);
      })
      .catch(() => {});
  }, [fetchOpen]);

  /** After a lost reply, ask what really happened rather than guess. */
  const resync = useCallback(async () => {
    try {
      const open = await fetchOpen();
      setView(open);
      if (!open) await reload();
      setError(open ? null : 'That round has finished. You can see how it went in your bets below.');
    } catch {
      setError('The connection dropped. Your round is safe and will be here when you are back.');
    }
  }, [fetchOpen, reload, setError]);

  const send = useCallback(
    async (body: { op: 'open'; traps: number } | { op: 'step'; tile?: number } | { op: 'cashout' }) => {
      if (busy) return null;
      setBusy(true);
      setError(null);
      if (body.op === 'open') key.current ??= newKey(slug);
      try {
        const response = await fetch('/api/games/step', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...body,
            game: slug,
            ...(body.op === 'open' ? { bet, idempotencyKey: key.current } : {}),
            ...(body.op === 'step' ? { at: view?.picks.length ?? 0 } : {}),
          }),
        });
        const data = await response.json();
        if (body.op === 'open') key.current = null;
        if (data.ok !== false) return data as StepView;

        if (data.error === 'not-signed-in') setSignedOut(true);
        // Another tab opened or finished the round: show the real one.
        if (data.error === 'round-open' || data.error === 'no-round') await resync();
        else setError(messageFor(data));
        return null;
      } catch {
        await resync();
        return null;
      } finally {
        setBusy(false);
      }
    },
    [bet, busy, resync, setError, setSignedOut, slug, view],
  );

  return {
    ...game,
    ...sound,
    view,
    show,
    /** Take the finished round off the table, as when the difficulty changes. */
    clear: () => setView(null),
    send,
    busy,
    bet,
    setBet,
    balance,
    later,
    playing: view?.phase === 'playing',
    problem: betProblem(bet, limits, balance),
  };
}
