'use client';

import { useState, useTransition } from 'react';
import {
  cancelXmasRaffleAction,
  closeXmasRaffleTickets,
  openXmasRaffle,
  pullXmasWinner,
  reopenXmasRaffleTickets,
  syncXmasRaffle,
  undoXmasWinner,
  type Outcome,
} from '@/app/(site)/admin/actions';

type Note = { ok: boolean; text: string } | null;

function useAction() {
  const [note, setNote] = useState<Note>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Outcome>) =>
    start(async () => {
      const result = await fn();
      setNote(result.ok ? { ok: true, text: result.message } : { ok: false, text: result.error });
    });
  return { note, pending, run };
}

function NoteText({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <span className="small" style={{ color: note.ok ? 'var(--green)' : 'var(--red)' }}>
      {note.text}
    </span>
  );
}

/** The prizes as planned: 1st takes 60% of the monthly bonus, 2nd and 3rd split a bonus buy with the other 40%. */
const PRIZE_DEFAULTS = [
  ['1', '1st place', '60%', "of Matty's monthly bonus"],
  ['2', '2nd place', 'Bonus buy', "Split with 3rd: a bonus buy funded by 40% of Matty's monthly bonus"],
  ['3', '3rd place', 'Bonus buy', "Split with 2nd: a bonus buy funded by 40% of Matty's monthly bonus"],
] as const;

const row = { display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' } as const;

export function OpenXmasForm({ periodLabel, year }: { periodLabel: string; year: number }) {
  const { note, pending, run } = useAction();
  return (
    <form className="card" style={{ marginBottom: 18 }} action={(data: FormData) => run(() => openXmasRaffle(data))}>
      <h3 style={{ fontSize: 15, marginBottom: 4 }}>Open the Christmas raffle</h3>
      <p className="small muted" style={{ marginBottom: 14 }}>
        Tickets are earned on the current leaderboard (<b>{periodLabel}</b>): one per the amount below wagered under the
        code. They are issued on every Razed sync (every 10 minutes) and numbered #1, #2, #3… with no number used twice.
      </p>
      <div style={row}>
        <div className="field" style={{ flex: '2 1 220px', marginBottom: 0 }}>
          <label htmlFor="xr-title">Name</label>
          <input id="xr-title" name="title" className="inp" defaultValue="The Christmas Raffle" maxLength={80} />
        </div>
        <div className="field" style={{ flex: '1 1 120px', marginBottom: 0 }}>
          <label htmlFor="xr-wager">$ wagered per ticket</label>
          <input id="xr-wager" name="ticketWager" className="inp" inputMode="decimal" defaultValue="500" required />
        </div>
        <div className="field" style={{ flex: '1 1 150px', marginBottom: 0 }}>
          <label htmlFor="xr-date">Draw date</label>
          <input id="xr-date" name="drawAt" className="inp" type="date" defaultValue={`${year}-12-25`} />
        </div>
      </div>
      <p className="small muted" style={{ margin: '14px 0 0' }}>
        Each prize has a short headline, shown big, and a line under it saying what it is.
      </p>
      {PRIZE_DEFAULTS.map(([n, label, prize, note]) => (
        <div key={n} style={{ ...row, marginTop: 10 }}>
          <div className="field" style={{ flex: '1 1 160px', marginBottom: 0 }}>
            <label htmlFor={`xr-p${n}`}>{label}</label>
            <input id={`xr-p${n}`} name={`prize${n}`} className="inp" defaultValue={prize} maxLength={40} required />
          </div>
          <div className="field" style={{ flex: '3 1 320px', marginBottom: 0 }}>
            <label htmlFor={`xr-n${n}`}>What it is</label>
            <input id={`xr-n${n}`} name={`note${n}`} className="inp" defaultValue={note} maxLength={120} />
          </div>
        </div>
      ))}
      <div style={{ ...row, marginTop: 14 }}>
        <button className="btn gold sm" type="submit" disabled={pending}>
          {pending ? 'Opening…' : 'Open the raffle'}
        </button>
      </div>
      <div style={{ marginTop: 10 }}>
        <NoteText note={note} />
      </div>
    </form>
  );
}

export function TicketSwitches({ raffleId, isOwner }: { raffleId: number; isOwner: boolean }) {
  const { note, pending, run } = useAction();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={row}>
        <button className="btn sm" disabled={pending} onClick={() => run(() => syncXmasRaffle(raffleId))}>
          {pending ? 'Working…' : 'Issue tickets now'}
        </button>
        <button
          className="btn gold sm"
          disabled={pending}
          onClick={() => {
            if (
              window.confirm(
                'Close the tickets? One last sync runs, then no more tickets are issued and the range is fixed for the draw.',
              )
            ) {
              run(() => closeXmasRaffleTickets(raffleId));
            }
          }}
        >
          Close tickets for the draw
        </button>
        {isOwner ? <CancelButton raffleId={raffleId} run={run} pending={pending} /> : null}
      </div>
      <NoteText note={note} />
    </div>
  );
}

function CancelButton({
  raffleId,
  run,
  pending,
}: {
  raffleId: number;
  run: (fn: () => Promise<Outcome>) => void;
  pending: boolean;
}) {
  return (
    <button
      className="btn ghost sm"
      disabled={pending}
      onClick={() => {
        if (window.confirm('Cancel the Christmas raffle? Every ticket is void and nobody wins.')) {
          run(() => cancelXmasRaffleAction(raffleId));
        }
      }}
    >
      Cancel raffle
    </button>
  );
}

export function ReopenSwitch({ raffleId, canReopen, isOwner }: { raffleId: number; canReopen: boolean; isOwner: boolean }) {
  const { note, pending, run } = useAction();
  if (!isOwner) return null;
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      {canReopen ? (
        <button className="btn ghost sm" disabled={pending} onClick={() => run(() => reopenXmasRaffleTickets(raffleId))}>
          Reopen tickets
        </button>
      ) : null}
      <CancelButton raffleId={raffleId} run={run} pending={pending} />
      <NoteText note={note} />
    </div>
  );
}

/**
 * One place's slot in the draw: a number box while it is empty, the winner and
 * an undo once it is filled. "Random" fills the box from 1..total for an admin
 * who has nothing else to pick with; it is only a suggestion until pulled.
 */
export function DrawSlot({
  raffleId,
  place,
  label,
  prize,
  total,
  winner,
  open,
}: {
  raffleId: number;
  place: number;
  label: string;
  prize: string;
  total: number;
  winner: { ticketNumber: number; razedUsername: string; member: string | null; tickets: number } | null;
  /** Whether drawing is allowed right now. */
  open: boolean;
}) {
  const { note, pending, run } = useAction();
  const [value, setValue] = useState('');

  return (
    <div className={`xdraw-slot${winner ? ' filled' : ''}`}>
      <h3>
        {label} place <span>{prize}</span>
      </h3>
      {winner ? (
        <>
          <div>
            <div style={{ fontSize: 28, fontWeight: 900, color: 'var(--gold)' }}>#{winner.ticketNumber}</div>
            <div>
              <b>{winner.razedUsername}</b>
              {winner.member ? <span className="muted"> · {winner.member}</span> : null}
            </div>
            <div className="small muted">
              Held {winner.tickets} ticket{winner.tickets === 1 ? '' : 's'}
            </div>
          </div>
          <div>
            <button
              className="btn ghost sm"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`Undo ${label} place (ticket #${winner.ticketNumber})?`)) {
                  run(() => undoXmasWinner(raffleId, place));
                }
              }}
            >
              Undo
            </button>
          </div>
        </>
      ) : (
        <form
          action={() => {
            if (!value.trim()) return;
            run(() => pullXmasWinner(raffleId, place, value));
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
        >
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor={`xd-${place}`}>Ticket number (1 – {total.toLocaleString('en-US')})</label>
            <input
              id={`xd-${place}`}
              className="inp"
              inputMode="numeric"
              placeholder="e.g. 214"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={!open || pending}
              style={{ fontSize: 20, fontWeight: 800 }}
            />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn gold sm" type="submit" disabled={!open || pending || !value.trim()}>
              {pending ? 'Pulling…' : 'Pull winner'}
            </button>
            <button
              className="btn sm"
              type="button"
              disabled={!open || pending || total < 1}
              onClick={() => {
                const buf = new Uint32Array(1);
                crypto.getRandomValues(buf);
                setValue(String((buf[0] % total) + 1));
              }}
            >
              Random number
            </button>
          </div>
        </form>
      )}
      <NoteText note={note} />
    </div>
  );
}
