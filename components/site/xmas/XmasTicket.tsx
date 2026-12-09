/**
 * One raffle ticket.
 *
 * A stub on the left carries the number; a perforation and two punched
 * notches separate it from the body, which carries the raffle's name. The
 * colour (berry, pine, midnight) follows the number, so a run of tickets
 * reads as a festive strip rather than a wall of one colour. A winning ticket
 * is gold foil.
 *
 * `compact` drops the body to just the stub, for someone holding hundreds.
 */
const TONES = ['berry', 'pine', 'night'] as const;

export function ticketLabel(n: number): string {
  return String(n).padStart(4, '0');
}

export function XmasTicket({
  number,
  title,
  drawLabel,
  compact = false,
  winning = false,
  place,
  delay = 0,
}: {
  number: number;
  title: string;
  drawLabel?: string;
  compact?: boolean;
  winning?: boolean;
  /** 1st, 2nd or 3rd, on a winning ticket. */
  place?: string;
  /** Stagger for the deal-in animation, in seconds. */
  delay?: number;
}) {
  const tone = winning ? 'gold' : TONES[number % TONES.length];
  return (
    <div
      className={`xt xt-${tone}${compact ? ' xt-compact' : ''}`}
      style={{ animationDelay: `${delay}s` }}
      aria-label={`Ticket number ${number}${place ? `, ${place} place` : ''}`}
    >
      <div className="xt-in">
      <div className="xt-stub">
        <span className="xt-no">No.</span>
        <span className="xt-num">{ticketLabel(number)}</span>
      </div>
      {compact ? null : (
        <div className="xt-body">
          <span className="xt-kicker">{place ? `${place} place` : 'Admit one to the draw'}</span>
          <span className="xt-title">{title}</span>
          {drawLabel ? <span className="xt-when">{drawLabel}</span> : null}
          <svg className="xt-flake" viewBox="0 0 24 24" aria-hidden>
            <path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M12 5l-2.2-2M12 5l2.2-2M12 19l-2.2 2M12 19l2.2 2M5.6 8.3 3 8.8M5.6 8.3 4.9 5.7M18.4 15.7l2.6-.5M18.4 15.7l.7 2.6M5.6 15.7 3 15.2M5.6 15.7l-.7 2.6M18.4 8.3l2.6.5M18.4 8.3l.7-2.6" />
          </svg>
        </div>
      )}
      <span className="xt-shine" aria-hidden />
      </div>
    </div>
  );
}
