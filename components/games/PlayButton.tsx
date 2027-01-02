'use client';

import { coins } from '@/lib/format';
import { capPayout } from '@/lib/games';
import type { Table } from './useTable';

/** The one button that stakes coins, always saying how many, or why it will not. */
export function PlayButton({
  table,
  onClick,
  multiplier,
  blocked,
}: {
  table: Table;
  onClick: () => void;
  /** Shown as the payout on a win, where a round has just one. */
  multiplier?: number;
  blocked?: string | null;
}) {
  const problem = blocked ?? table.problem;
  return (
    <>
      <button type="button" className="g-btn" disabled={table.locked || Boolean(problem)} onClick={onClick}>
        {table.locked ? 'Playing…' : (problem ?? `Bet ${coins(table.bet)} MC`)}
      </button>
      {multiplier ? (
        <div className="g-readout">
          <span>Pays on a win</span>
          <b className="gold">{coins(capPayout(table.bet, multiplier))} MC</b>
        </div>
      ) : null}
      {table.error ? (
        <p className="g-error" role="alert">
          {table.error}
        </p>
      ) : null}
    </>
  );
}
