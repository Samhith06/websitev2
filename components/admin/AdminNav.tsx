'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ADMIN_SECTIONS, GROUP_LABELS } from '@/lib/admin-nav';
import type { AdminRole } from '@/lib/admin';

/**
 * The staff sidebar.
 *
 * Counts appear only where there is work waiting, so a badge means "somebody is
 * still waiting on you" rather than "here is a number".
 */
export function AdminNav({
  role,
  pending,
}: {
  role: AdminRole;
  pending: { approvals: number; payouts: number };
}) {
  const pathname = usePathname();
  const sections = ADMIN_SECTIONS.filter((s) => !s.ownerOnly || role === 'owner');
  const counts: Record<string, number> = {
    '/admin': pending.approvals,
    '/admin/payouts': pending.payouts,
  };

  return (
    <nav className="admnav" aria-label="Staff area">
      {sections.map(({ href, label, group }, i) => {
        // Exact match for the index, prefix for the rest — otherwise /admin
        // would light up on every screen.
        const active = href === '/admin' ? pathname === href : pathname.startsWith(href);
        return (
          <Fragment key={href}>
            {group !== sections[i - 1]?.group ? <h2>{GROUP_LABELS[group]}</h2> : null}
            <Link href={href} className={active ? 'on' : undefined} aria-current={active ? 'page' : undefined}>
              {label}
              {counts[href] ? <span className="ct">{counts[href]}</span> : null}
            </Link>
          </Fragment>
        );
      })}
    </nav>
  );
}
