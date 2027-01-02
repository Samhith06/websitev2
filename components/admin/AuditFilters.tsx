'use client';

import { useRef } from 'react';
import Link from 'next/link';
import type { AuditWhen } from '@/lib/store/audit';

/** Areas whose stored prefix is not already the word the admin nav uses. */
const AREA_LABEL: Record<string, string> = {
  balance: 'Coin balances',
  battle: 'Team battle',
  bingo: 'Slot bingo',
  chat: 'Kick chat',
  chatboard: 'Chat leaderboard',
  game: 'Game settings',
  games: 'Games kill switch',
  hunt: 'Bonus hunt',
  kick: 'Kick bot and links',
  koth: 'King of the hill',
  razed: 'Razed',
  redemption: 'Store claims',
  shop: 'Store items',
  raid: 'Boss raid',
  slots: 'Slot catalog',
  splitsteal: 'Split or Steal',
  tourney: 'Slot tournament',
  xmas: 'Christmas raffle',
};

/** An area added later still reads properly before anybody labels it here. */
const areaLabel = (area: string) =>
  AREA_LABEL[area] ?? area.charAt(0).toUpperCase() + area.slice(1);

/**
 * Search and filter for the audit log. The same GET form as the member and
 * clip lists, so a narrowed log is a link that can be sent to somebody else.
 */
export function AuditFilters({
  q,
  actor,
  area,
  when,
  actors,
  areas,
  narrowed,
}: {
  q: string;
  actor: string;
  area: string;
  when: AuditWhen;
  actors: string[];
  areas: string[];
  narrowed: boolean;
}) {
  const form = useRef<HTMLFormElement>(null);
  const submit = () => form.current?.requestSubmit();

  return (
    <form ref={form} className="ufilters" action="/admin/audit">
      <label className="uf-pick uf-search">
        <span>Search</span>
        <input
          className="inp s"
          name="q"
          defaultValue={q}
          placeholder="Member, action, target or detail…"
        />
      </label>

      <label className="uf-pick">
        <span>Who</span>
        <select className="inp s" name="actor" defaultValue={actor} onChange={submit}>
          <option value="">Anyone</option>
          {actors.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>

      <label className="uf-pick">
        <span>Area</span>
        <select className="inp s" name="area" defaultValue={area} onChange={submit}>
          <option value="">Everything</option>
          {areas
            .map((value) => ({ value, label: areaLabel(value) }))
            .sort((a, b) => a.label.localeCompare(b.label))
            .map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
        </select>
      </label>

      <label className="uf-pick">
        <span>When</span>
        <select className="inp s" name="when" defaultValue={when} onChange={submit}>
          <option value="any">Any time</option>
          <option value="24h">Last 24 hours</option>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
        </select>
      </label>

      <button className="btn sm" type="submit">
        Apply
      </button>
      {narrowed ? (
        <Link className="btn sm" href="/admin/audit">
          Clear
        </Link>
      ) : null}
    </form>
  );
}
