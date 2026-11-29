import { all } from '../db.ts';

// Eventos de acesso e cadastro de moradores: só o administrador enxerga.
const ADMIN_ONLY = `(action LIKE 'user.%' OR action LIKE 'login%' OR action LIKE 'password.%' OR action LIKE '2fa.%')`;

type Row = { id: number; at: string; actor_id: number | null; action: string; target_id: number | null; detail: string | null };

export type ActivityEvent = {
  id: number;
  at: string;
  actorId: number | null;
  action: string;
  targetId: number | null;
  detail: Record<string, unknown> | string | null;
};

function parseDetail(detail: string | null): ActivityEvent['detail'] {
  if (detail === null) return null;
  try {
    const parsed: unknown = JSON.parse(detail);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : detail;
  } catch {
    return detail;
  }
}

export async function listActivity(opts: { isAdmin: boolean; userId?: number; before?: number; limit: number }): Promise<{ events: ActivityEvent[]; nextBefore: number | null }> {
  const where: string[] = [];
  const params: number[] = [];
  if (!opts.isAdmin) where.push(`NOT ${ADMIN_ONLY}`);
  if (opts.userId && Number.isInteger(opts.userId)) { where.push('actor_id = ?'); params.push(opts.userId); }
  if (opts.before && Number.isInteger(opts.before)) { where.push('id < ?'); params.push(opts.before); }

  const rows = await all<Row>(
    `SELECT id, at, actor_id, action, target_id, detail FROM audit_log
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`, ...params, opts.limit + 1);
  const page = rows.slice(0, opts.limit);
  return {
    events: page.map((r) => ({ id: r.id, at: r.at, actorId: r.actor_id, action: r.action, targetId: r.target_id, detail: parseDetail(r.detail) })),
    nextBefore: rows.length > opts.limit ? page[page.length - 1]!.id : null,
  };
}
