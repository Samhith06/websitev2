'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Info, RefreshCw, ShieldCheck, Volume2, VolumeX, X } from 'lucide-react';
import { coins } from '@/lib/format';
import { CHICKEN_LABELS, GAME_NAMES, LIMITS, chickenLevel } from '@/lib/games';
import { isRed, type Card as PlayingCardValue } from '@/lib/cards';
import type { GameSlug } from '@/lib/types';

/* -------------------------------------------------------------------------- */
/* The session                                                                */
/* -------------------------------------------------------------------------- */

export type Limits = { minBet: number; maxBet: number };

export type GameRound = {
  id: string;
  game: GameSlug;
  bet: number;
  multiplier: number;
  payout: number;
  nonce: number;
  clientSeed?: string;
  outcome: unknown;
  createdAt: string;
};

export type Seeds = {
  serverSeedHash: string;
  clientSeed: string;
  nonce: number;
  previousServerSeed?: string;
  previousServerSeedHash?: string;
};

export type GameState = Seeds & {
  balance: number;
  wageredToday: number;
  netToday: number;
  rounds: GameRound[];
};

export type PlayResult = {
  // The round's own id, so a caller animating the result can say which
  // settled round it is still holding back from the history.
  id: string;
  multiplier: number;
  payout: number;
  bet: number;
  nonce: number;
  outcome: Record<string, unknown>;
};

/**
 * Retire the current seed pair and show the old one.
 *
 * The server refuses while a hand or a board is open, because the old seed
 * would give away how it ends.
 */
async function rotateSeed(
  clientSeed?: string,
): Promise<{ ok: true; seeds: Seeds } | { ok: false; detail: string }> {
  try {
    const response = await fetch('/api/games/seed', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientSeed }),
    });
    const data = await response.json();
    if (!data.ok) return { ok: false, detail: data.detail ?? 'The seed could not be changed.' };
    return {
      ok: true,
      seeds: {
        serverSeedHash: data.serverSeedHash,
        clientSeed: data.clientSeed,
        nonce: data.nonce,
        previousServerSeed: data.revealedServerSeed,
        previousServerSeedHash: data.revealedServerSeedHash,
      },
    };
  } catch {
    return { ok: false, detail: 'Could not reach the server. Your seed has not changed.' };
  }
}

export function useGame(game: GameSlug) {
  const [state, setState] = useState<GameState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const keyRef = useRef<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const response = await fetch('/api/games/seed');
      // The endpoints need an account, so this is the ordinary path for
      // anyone not signed in rather than an error.
      if (response.status === 401) return setSignedOut(true);
      setState(await response.json());
    } catch {
      setError('Could not reach the server. Nothing has been staked.');
    }
  }, []);

  useEffect(() => void reload(), [reload]);

  /**
   * One idempotency key per intended round, made before the request and
   * cleared only once the round settles. A repeated tap while a round is in
   * flight reuses it, so the server returns the same round rather than opening
   * a second one.
   */
  const play = useCallback(
    async (payload: Record<string, unknown> & { bet: number }): Promise<PlayResult | null> => {
      if (busy) return null;
      setBusy(true);
      setError(null);
      keyRef.current ??= newKey(game);

      try {
        const response = await fetch('/api/games/play', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...payload, game, idempotencyKey: keyRef.current }),
        });
        const data = await response.json();
        keyRef.current = null;

        if (!data.ok) {
          if (data.error === 'not-signed-in') setSignedOut(true);
          setError(messageFor(data));
          return null;
        }

        setState((prev) =>
          prev && {
            ...prev,
            balance: data.balance,
            wageredToday: data.wageredToday,
            netToday: data.netToday,
            nonce: data.nextNonce,
            rounds: [data.round, ...prev.rounds].slice(0, 20),
          },
        );
        return data.round;
      } catch {
        // The key is kept: if the bet did land, pressing again returns that
        // round instead of staking a second one.
        setError('The connection dropped. Press the button again to see how the round went.');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [busy, game],
  );

  const rotate = useCallback(async (clientSeed?: string): Promise<string | null> => {
    const result = await rotateSeed(clientSeed);
    if (!result.ok) return result.detail;
    setState((prev) => prev && { ...prev, ...result.seeds });
    return null;
  }, []);

  return { state, setState, reload, busy, error, setError, signedOut, setSignedOut, play, rotate };
}

export const newKey = (game: GameSlug) =>
  `${game}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function messageFor(data: { error: string; limit?: number; shortfall?: number; detail?: string }) {
  switch (data.error) {
    case 'not-signed-in':
      return 'Sign in with Discord to play. Coins belong to an account.';
    case 'insufficient-coins':
      return data.shortfall
        ? `Not enough coins. You are ${coins(data.shortfall)} MC short.`
        : 'Not enough coins for that bet.';
    case 'bet-below-minimum':
      return data.limit ? `Minimum bet is ${coins(data.limit)} MC.` : data.detail!;
    case 'bet-above-maximum':
      return data.limit ? `Maximum bet is ${coins(data.limit)} MC.` : data.detail!;
    default:
      return data.detail ?? 'That round could not be played.';
  }
}

/** Anyone who has asked their system to stop moving things gets the answer at once. */
export const prefersStill = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/* -------------------------------------------------------------------------- */
/* The frame every game sits in                                               */
/* -------------------------------------------------------------------------- */

export function GameFrame({
  game,
  rail,
  children,
  rounds,
  state,
  rotate,
  muted,
  onToggleSound,
  rules,
}: {
  game: GameSlug;
  /** The controls, on the left. On a phone they drop under the stage. */
  rail: ReactNode;
  /** The stage. */
  children: ReactNode;
  /** Settled rounds the player has already seen land. Null while loading. */
  rounds: GameRound[] | null;
  state: Seeds | null;
  rotate: (clientSeed?: string) => Promise<string | null>;
  muted: boolean;
  onToggleSound: () => void;
  /** The card tables' payouts and house rules, behind a button. */
  rules?: ReactNode;
}) {
  const [showRules, setShowRules] = useState(false);
  const fair = useRef<HTMLDialogElement>(null);
  const openFair = () => fair.current?.showModal();
  const recent = (rounds ?? []).filter((round) => round.game === game).slice(0, 6);
  return (
    <>
      <div className="g-frame">
        <div className="g-rail">{rail}</div>
        <div className={`g-stage on-${game}`}>
          <div className="g-recent" aria-label="Your last rounds">
            {recent.map((round) => (
              <span key={round.id} className={round.payout > round.bet ? 'up' : undefined}>
                {round.multiplier.toFixed(2)}×
              </span>
            ))}
          </div>
          {children}
          <div className="g-tools">
            <button type="button" onClick={openFair} disabled={!state} aria-label="Change seed" title="Change seed">
              <RefreshCw size={20} aria-hidden />
              <span>Change seed</span>
            </button>
            <button
              type="button"
              onClick={onToggleSound}
              aria-label="Sound"
              aria-pressed={!muted}
              title={muted ? 'Turn sound on' : 'Turn sound off'}
            >
              {muted ? <VolumeX size={22} aria-hidden /> : <Volume2 size={22} aria-hidden />}
            </button>
          </div>
        </div>
      </div>
      <div className="g-foot">
        <span>99% RTP. Wins round down to whole coins, up to {coins(LIMITS.maxWinPerRound)} MC.</span>
        {rules ? (
          <button type="button" onClick={() => setShowRules(!showRules)} aria-expanded={showRules}>
            <Info size={17} aria-hidden />
            Payouts and rules
          </button>
        ) : null}
        <button type="button" onClick={openFair} disabled={!state}>
          <ShieldCheck size={17} aria-hidden />
          Provably fair
        </button>
      </div>
      {showRules ? <section className="g-rules">{rules}</section> : null}
      <dialog
        ref={fair}
        className="g-dialog"
        aria-labelledby="fair-title"
        // The panel fills the dialog, so a click on the dialog itself is the backdrop.
        onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
      >
        {state ? (
          <FairPanel game={game} state={state} rotate={rotate} onClose={() => fair.current?.close()} />
        ) : null}
      </dialog>
      <History rounds={rounds} />
    </>
  );
}

/**
 * The hash is shown before a round is played, and rotating reveals the seed
 * behind it. Without the reveal this panel would be decoration.
 */
function FairPanel({
  game,
  state,
  rotate,
  onClose,
}: {
  game: GameSlug;
  state: Seeds;
  rotate: (clientSeed?: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [clientSeed, setClientSeed] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);

  return (
    <section className="g-fair">
      <header>
        <h2 id="fair-title">Change seed</h2>
        <button type="button" onClick={onClose} aria-label="Close">
          <X size={20} aria-hidden />
        </button>
      </header>
      <p>
        The hash below locks in the server seed before you play. Change the seed and the old one is
        revealed, so you can recompute every round you played on it.
      </p>
      <div className="g-seeds">
        <SeedValue label="Server seed (hashed)" value={state.serverSeedHash} />
        <SeedValue label="Client seed" value={state.clientSeed} />
        <SeedValue label="Next round number (nonce)" value={String(state.nonce)} />
        {state.previousServerSeed ? (
          <SeedValue label="Previous server seed, revealed" value={state.previousServerSeed} />
        ) : null}
      </div>
      <form
        className="g-rotate"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy(true);
          setChanged(false);
          const refused = await rotate(clientSeed.trim() || undefined);
          setProblem(refused);
          setChanged(!refused);
          if (!refused) setClientSeed('');
          setBusy(false);
        }}
      >
        <label>
          New client seed (optional)
          <input
            value={clientSeed}
            maxLength={64}
            placeholder="Leave empty to keep yours"
            onChange={(event) => setClientSeed(event.target.value)}
          />
        </label>
        <button type="submit" className="g-btn quiet" disabled={busy}>
          {busy ? 'Changing…' : 'Change seed and reveal the old one'}
        </button>
        <Link href={`/verify?game=${game}`}>Verify a round</Link>
      </form>
      {problem ? (
        <p className="g-error" role="alert">
          {problem}
        </p>
      ) : null}
      {changed ? (
        <p className="g-changed" role="status">
          Seed changed. The old one is revealed above, and your next bet uses the new one.
        </p>
      ) : null}
    </section>
  );
}

function SeedValue({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="g-seed">
      <span>{label}</span>
      <code>{value}</code>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            /* the value is on screen and selectable */
          }
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/** Settled rounds only. One still being animated is filtered out by the caller. */
function History({ rounds }: { rounds: GameRound[] | null }) {
  return (
    <section className="g-history">
      <h2>Your bets</h2>
      {!rounds || rounds.length === 0 ? (
        <p>{rounds ? 'Your rounds will show up here once you play.' : 'Loading your rounds…'}</p>
      ) : (
        <div className="g-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Game</th>
                <th scope="col">Bet</th>
                <th scope="col">Multiplier</th>
                <th scope="col">Profit</th>
                <th scope="col">
                  <span className="sr-only">Verify</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rounds.slice(0, 10).map((round) => {
                const net = round.payout - round.bet;
                return (
                  <tr key={round.id}>
                    <th scope="row">
                      {GAME_NAMES[round.game]}
                      {detailOf(round)}
                    </th>
                    <td>{coins(round.bet)}</td>
                    <td>{round.multiplier.toFixed(2)}×</td>
                    <td className={net > 0 ? 'up' : net < 0 ? 'down' : undefined}>
                      {net > 0 ? '+' : net < 0 ? '−' : ''}
                      {coins(Math.abs(net))}
                    </td>
                    <td>{verifyLink(round)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const trapsIn = (round: GameRound) =>
  (round.outcome as { traps?: unknown[] } | null)?.traps?.length ?? 0;

function detailOf(round: GameRound) {
  if (round.game === 'mines') return <small>{trapsIn(round)} mines</small>;
  if (round.game === 'chicken') return <small>{CHICKEN_LABELS[chickenLevel(trapsIn(round))]}</small>;
  return null;
}

/** Blackjack needs the moves as well as the seeds, so the verifier cannot take it. */
function verifyLink(round: GameRound) {
  if (round.game === 'blackjack') return null;
  const query = new URLSearchParams({ game: round.game, nonce: String(round.nonce) });
  if (round.clientSeed) query.set('clientSeed', round.clientSeed);
  if (trapsIn(round)) query.set('traps', String(trapsIn(round)));
  return <Link href={`/verify?${query}`}>Verify</Link>;
}

/* -------------------------------------------------------------------------- */
/* Controls                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * The stake.
 *
 * What is typed is left alone until the field is left, then pulled inside the
 * limits. Correcting every keystroke would turn a typed "50" into "100".
 */
export function BetField({
  id = 'bet',
  label = 'Bet amount',
  note,
  bet,
  setBet,
  limits,
  balance,
  disabled,
}: {
  id?: string;
  label?: string;
  /** Beside the label. The limits, unless a side bet has something better to say. */
  note?: string;
  bet: number;
  setBet: (bet: number) => void;
  limits: Limits;
  balance: number | null;
  disabled?: boolean;
}) {
  const [text, setText] = useState(String(bet));
  useEffect(() => setText((now) => (Number(now) === bet ? now : String(bet))), [bet]);

  const clamp = (amount: number) => {
    const most = Math.max(limits.minBet, Math.min(limits.maxBet, balance ?? limits.maxBet));
    return Math.max(limits.minBet, Math.min(most, Math.floor(amount) || 0));
  };

  return (
    <div className="g-field">
      <label htmlFor={id}>
        {label}
        <span>{note ?? `${coins(limits.minBet)} to ${coins(limits.maxBet)} MC`}</span>
      </label>
      <div className="g-bet">
        <input
          id={id}
          inputMode="numeric"
          value={text}
          disabled={disabled}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, '').slice(0, 7);
            setText(digits);
            setBet(Number(digits));
          }}
          onBlur={() => {
            const fixed = clamp(Number(text));
            setBet(fixed);
            setText(String(fixed));
          }}
        />
        <button type="button" disabled={disabled} aria-label={`Halve: ${label}`} onClick={() => setBet(clamp(bet / 2))}>
          ½
        </button>
        <button type="button" disabled={disabled} aria-label={`Double: ${label}`} onClick={() => setBet(clamp(bet * 2 || 1))}>
          2×
        </button>
        <button type="button" disabled={disabled} aria-label={`Maximum: ${label}`} onClick={() => setBet(clamp(limits.maxBet))}>
          Max
        </button>
      </div>
    </div>
  );
}

/** Why a bet cannot be placed, or null when it can. */
export function betProblem(bet: number, limits: Limits, balance: number | null): string | null {
  if (balance === null) return 'Loading…';
  if (bet < limits.minBet) return `Minimum bet is ${coins(limits.minBet)} MC`;
  if (bet > limits.maxBet) return `Maximum bet is ${coins(limits.maxBet)} MC`;
  if (bet > balance) return 'Not enough coins';
  return null;
}

export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="g-field" role="group" aria-label={label}>
      <div className="g-label">{label}</div>
      <div className="g-seg">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            disabled={disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Readout({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="g-readout">
      <span>{label}</span>
      <b>{children}</b>
    </div>
  );
}

/** What a win paid, over the stage. Losses get no panel of their own. */
export function WinPanel({ multiplier, payout }: { multiplier: number; payout: number }) {
  return (
    <div className="g-win" role="status">
      <b>{multiplier.toFixed(2)}×</b>
      <span>{coins(payout)} MC</span>
    </div>
  );
}

export function SignInToPlay({ game }: { game: GameSlug }) {
  return (
    <div className="gate">
      <h2>Sign in to play</h2>
      <p>Games are played entirely with Matty Coins earned from watching the stream.</p>
      <a className="btn pri discord" href={`/api/auth/signin?callbackUrl=/games/${game}`}>
        Sign in with Discord
      </a>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Chips and playing cards                                                    */
/* -------------------------------------------------------------------------- */

const CHIP_COLOURS: Array<[number, string]> = [
  [100, '#7a4fd0'], [50, '#e0ab22'], [20, '#1f9e6c'], [10, '#1f78e0'], [5, '#d63c5a'], [0, '#65708a'],
];

/** A casino chip, coloured by what it is worth. */
export function Chip({ amount }: { amount: number }) {
  const colour = CHIP_COLOURS.find(([from]) => amount >= from)![1];
  return (
    <span className="g-chip" style={{ '--chip': colour } as React.CSSProperties}>
      {amount}
    </span>
  );
}

const SUIT_GLYPH: Record<PlayingCardValue['s'], string> = {
  S: '♠', H: '♥', D: '♦', C: '♣',
};
const SUIT_NAME: Record<PlayingCardValue['s'], string> = {
  S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs',
};

/** One card, sliding in. Shared by both card games. */
export function PlayingCard({ card, faceDown }: { card: PlayingCardValue; faceDown?: boolean }) {
  if (faceDown) return <div className="g-pc down" role="img" aria-label="Face-down card" />;
  return (
    <div className={`g-pc${isRed(card) ? ' red' : ''}`} role="img" aria-label={`${card.r} of ${SUIT_NAME[card.s]}`}>
      <b>{card.r}</b>
      <i>{SUIT_GLYPH[card.s]}</i>
      <span>{SUIT_GLYPH[card.s]}</span>
    </div>
  );
}
