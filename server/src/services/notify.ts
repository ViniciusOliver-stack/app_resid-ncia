import { all, nowIso, run } from '../db.ts';
import { queuePush } from './push.ts';

export type Notification = {
  kind: 'aviso' | 'conta' | 'vr' | 'despensa' | 'lista' | 'acerto' | 'sistema';
  title: string;
  body?: string | null;
  /** Aba do app que a notificação abre. */
  link?: 'bills' | 'purchases' | 'settle' | 'vr' | 'pantry' | 'list' | 'notices' | null;
  /** Identifica o evento: o mesmo alerta nunca é criado duas vezes para a mesma pessoa. */
  dedupeKey: string;
};

export const activeUserIds = async (except?: number): Promise<number[]> =>
  (await all<{ id: number }>('SELECT id FROM users WHERE active = 1')).map((u) => u.id).filter((id) => id !== except);

/** Cria a notificação para cada pessoa (se ainda não existir) e dispara o push. Devolve quantas foram criadas. */
export async function notify(userIds: number[], n: Notification): Promise<number> {
  let created = 0;
  for (const userId of new Set(userIds)) {
    const r = await run(
      `INSERT OR IGNORE INTO notifications (user_id, kind, title, body, link, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      userId, n.kind, n.title, n.body ?? null, n.link ?? null, n.dedupeKey, nowIso());
    if (r.changes === 1) {
      created++;
      queuePush(userId, { title: n.title, body: n.body, link: n.link, tag: n.dedupeKey });
    }
  }
  return created;
}
