import 'server-only';
import { rows, write } from '@/lib/db';

/**
 * The audit log.
 *
 * Append-only, and non-negotiable once real money is being approved: every mod
 * and admin action lands here with who did it and what it touched, so a bad
 * call is traceable rather than deniable. Nothing in this module deletes or
 * updates a row, and nothing should ever be added that does.
 */

export type AuditEntry = {
  id: number;
  actor: string;
  action: string;
  target: string;
  /** The member's name, when the target is a user id. */
  member: string | null;
  detail: Record<string, unknown> | null;
  createdAt: string;
};

export async function record(input: {
  actor: string;
  actorDiscordId?: string | null;
  action: string;
  target?: string;
  detail?: Record<string, unknown>;
}): Promise<void> {
  await write(
    `INSERT INTO audit_log (admin_name, admin_discord_id, action, target, detail)
     VALUES ($1, $2, $3, $4, $5)`,
    [
      input.actor,
      input.actorDiscordId ?? null,
      input.action,
      input.target ?? '',
      input.detail ? JSON.stringify(input.detail) : null,
    ],
  );
}

export type AuditWhen = 'any' | '24h' | '7d' | '30d';

const WHEN_INTERVAL: Record<Exclude<AuditWhen, 'any'>, string> = {
  '24h': '24 hours',
  '7d': '7 days',
  '30d': '30 days',
};

/** The part of an action before its first dot: `clip.pinned` is a `clip` action. */
const AREA = `split_part(a.action, '.', 1)`;

/**
 * The member an entry is about, for the actions whose target is a user id.
 * Most targets are ids of something else, so without this list raffle 42 would
 * be shown, and found, as whoever happens to be user 42.
 */
const MEMBER_JOIN = `
       LEFT JOIN users u
              ON u.id::text = a.target
             AND (a.action LIKE 'balance.%'
               OR a.action LIKE 'razed.link.%'
               OR a.action LIKE 'kick.link.%'
               OR a.action LIKE 'milestone.lifetime.%'
               OR a.action IN ('badge.granted', 'badge.revoked', 'badge.rechecked'))`;

/**
 * One page of the log, newest first. The filters run in SQL over the whole
 * table, so an old entry is found however much has been logged since.
 */
export async function searchAudit(opts: {
  query?: string;
  actor?: string;
  area?: string;
  when?: AuditWhen;
  limit?: number;
  offset?: number;
} = {}): Promise<{ entries: AuditEntry[]; total: number }> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const offset = Math.max(opts.offset ?? 0, 0);
  const query = (opts.query ?? '').trim();
  const when = opts.when ?? 'any';

  const params: unknown[] = [];
  const where: string[] = [];

  if (query) {
    // Action names contain underscores, which LIKE would read as wildcards.
    params.push(`%${query.replace(/[\\%_]/g, '\\$&')}%`);
    const like = `$${params.length}`;
    where.push(
      `(a.admin_name ILIKE ${like}
        OR a.action ILIKE ${like}
        OR a.target ILIKE ${like}
        OR a.detail::text ILIKE ${like}
        OR u.discord_username ILIKE ${like})`,
    );
  }
  if (opts.actor) {
    params.push(opts.actor);
    where.push(`a.admin_name = $${params.length}`);
  }
  if (opts.area) {
    params.push(opts.area);
    where.push(`${AREA} = $${params.length}`);
  }
  if (when !== 'any') {
    params.push(WHEN_INTERVAL[when]);
    where.push(`a.created_at >= now() - $${params.length}::interval`);
  }

  const from = `FROM audit_log a ${MEMBER_JOIN}
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;

  const [found, count] = await Promise.all([
    rows<{
      id: string;
      admin_name: string;
      action: string;
      target: string;
      member: string | null;
      detail: Record<string, unknown> | null;
      created_at: Date;
    }>(
      `SELECT a.id::text, a.admin_name, a.action, a.target,
              u.discord_username AS member, a.detail, a.created_at
         ${from}
        ORDER BY a.created_at DESC, a.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    ),
    rows<{ n: string }>(`SELECT COUNT(*)::text AS n ${from}`, params),
  ]);

  return {
    entries: found.map((r) => ({
      id: Number(r.id),
      actor: r.admin_name,
      action: r.action,
      target: r.target,
      member: r.member,
      detail: r.detail,
      createdAt: r.created_at.toISOString(),
    })),
    total: Number(count[0]?.n ?? 0),
  };
}

/** What the filter menus offer: only people and areas the log actually holds. */
export async function auditFilterOptions(): Promise<{ actors: string[]; areas: string[] }> {
  const [actors, areas] = await Promise.all([
    // `razed.link.changed` is the one action members log themselves, so its
    // actors would fill a menu of staff with members. Search still finds them.
    rows<{ name: string }>(
      `SELECT DISTINCT a.admin_name AS name FROM audit_log a
        WHERE a.action <> 'razed.link.changed' ORDER BY 1`,
    ),
    rows<{ area: string }>(`SELECT DISTINCT ${AREA} AS area FROM audit_log a ORDER BY 1`),
  ]);
  return { actors: actors.map((r) => r.name), areas: areas.map((r) => r.area) };
}
