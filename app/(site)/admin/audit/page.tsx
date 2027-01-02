import Link from 'next/link';
import { auditFilterOptions, searchAudit, type AuditWhen } from '@/lib/store/audit';
import { AuditFilters } from '@/components/admin/AuditFilters';
import { dateTime, relativeTime } from '@/lib/format';
import { staffRole } from '@/lib/admin-gate';

export const metadata = { title: 'Audit log' };
export const dynamic = 'force-dynamic';

const PAGE = 100;

const WHENS: AuditWhen[] = ['any', '24h', '7d', '30d'];

/** Append-only. Nothing in the codebase deletes or updates a row here. */
export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    actor?: string;
    area?: string;
    when?: string;
    page?: string;
  }>;
}) {
  // The layout's sign-in screen hides this page but would not stop its data being sent.
  if (!(await staffRole())) return null;
  const params = await searchParams;
  const { actors, areas } = await auditFilterOptions();

  // Anything the menus do not offer is dropped, so what the form shows is
  // always what the list is filtered by.
  const q = params.q?.trim() ?? '';
  const actor = actors.find((a) => a === params.actor) ?? '';
  const area = areas.find((a) => a === params.area) ?? '';
  const when = WHENS.find((w) => w === params.when) ?? 'any';
  const pageNum = Math.max(1, Math.floor(Number(params.page)) || 1);

  const { entries, total } = await searchAudit({
    query: q,
    actor,
    area,
    when,
    limit: PAGE,
    offset: (pageNum - 1) * PAGE,
  });

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const narrowed = Boolean(q || actor || area) || when !== 'any';

  /** Every link out of here keeps the filter — only the page number moves. */
  const linkTo = (page: number) =>
    `/admin/audit?${new URLSearchParams({
      ...(q ? { q } : {}),
      ...(actor ? { actor } : {}),
      ...(area ? { area } : {}),
      ...(when !== 'any' ? { when } : {}),
      page: String(page),
    })}`;

  return (
    <>
      <div className="sec-head">
        <div>
          <span className="eyebrow">
            Append-only · {total} {narrowed ? 'matching ' : ''}
            {total === 1 ? 'entry' : 'entries'}
          </span>
          <h1>Audit log</h1>
          <div className="sh-sub">
            Every staff action, with who did it and what it touched. Nothing here can be deleted.
          </div>
        </div>
      </div>

      {/* Keyed on the filter so Clear and the back button reset the controls too. */}
      <AuditFilters
        key={JSON.stringify([q, actor, area, when])}
        q={q}
        actor={actor}
        area={area}
        when={when}
        actors={actors}
        areas={areas}
        narrowed={narrowed}
      />

      {entries.length === 0 ? (
        <div className="emptyq">
          {narrowed ? 'No entries match that filter.' : 'Nothing logged yet.'}
        </div>
      ) : (
        <div className="tw">
          <table>
            <thead>
              <tr>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
                <th>Detail</th>
                <th>When</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    <span className={`tag ${entry.actor === 'system' ? '' : 'blue'}`}>
                      {entry.actor}
                    </span>
                  </td>
                  <td className="n">{entry.action}</td>
                  <td className="n" style={{ color: 'var(--muted)' }}>
                    {entry.target || '—'}
                    {entry.member ? (
                      <>
                        {' · '}
                        <Link href={`/admin/users/${entry.target}`}>{entry.member}</Link>
                      </>
                    ) : null}
                  </td>
                  <td className="small muted" style={{ maxWidth: 280 }}>
                    {entry.detail
                      ? Object.entries(entry.detail)
                          .map(([k, v]) => `${k}: ${String(v)}`)
                          .join(' · ')
                      : '—'}
                  </td>
                  <td className="n" style={{ color: 'var(--muted)' }} title={dateTime(entry.createdAt)}>
                    {relativeTime(entry.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 14, alignItems: 'center' }}>
          {pageNum > 1 ? (
            <Link className="btn sm" href={linkTo(pageNum - 1)}>
              ← Previous
            </Link>
          ) : null}
          <span className="small muted">
            Page {pageNum} of {pages}
          </span>
          {pageNum < pages ? (
            <Link className="btn sm" href={linkTo(pageNum + 1)}>
              Next →
            </Link>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
