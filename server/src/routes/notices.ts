import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, nowIso, run, tx } from '../db.ts';
import {
  AppError, audit, idParam, parseBody, requireAuth, requirePasswordChanged, type Env,
} from '../http.ts';
import { activeUserIds, notify } from '../services/notify.ts';

export const notices = new Hono<Env>();
notices.use(requireAuth, requirePasswordChanged);

type Row = { id: number; body: string; created_by: number; created_at: string; done_at: string | null; done_by: number | null };

async function view(rows: Row[]) {
  if (rows.length === 0) return [];
  const marks = rows.map(() => '?').join(',');
  const recipients = await all<{ notice_id: number; user_id: number }>(
    `SELECT notice_id, user_id FROM notice_recipients WHERE notice_id IN (${marks}) ORDER BY user_id`, ...rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id, body: r.body, createdBy: r.created_by, createdAt: r.created_at, doneAt: r.done_at, doneBy: r.done_by,
    recipients: recipients.filter((x) => x.notice_id === r.id).map((x) => x.user_id),
  }));
}

notices.get('/', async (c) => {
  const open = await all<Row>('SELECT * FROM notices WHERE done_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 100');
  const done = await all<Row>('SELECT * FROM notices WHERE done_at IS NOT NULL ORDER BY done_at DESC, id DESC LIMIT 30');
  return c.json({ open: await view(open), done: await view(done) });
});

notices.post('/', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    body: z.string().trim().min(1, 'Escreva o aviso.').max(500),
    all: z.boolean().optional(),
    recipientIds: z.array(z.number().int().positive()).max(20).default([]),
  }));
  const active = await activeUserIds();
  const recipients = body.all ? active : [...new Set(body.recipientIds)];
  if (recipients.length === 0) throw new AppError(400, 'invalid_input', 'Escolha para quem é o aviso.');
  if (recipients.some((id) => !active.includes(id))) throw new AppError(400, 'invalid_input', 'Só moradores ativos podem receber avisos.');

  const id = await tx(async () => {
    const { id } = await run('INSERT INTO notices (body, created_by, created_at) VALUES (?, ?, ?)', body.body, user.id, nowIso());
    for (const r of recipients) await run('INSERT INTO notice_recipients (notice_id, user_id) VALUES (?, ?)', id, r);
    return id;
  });
  await notify(recipients.filter((r) => r !== user.id), {
    kind: 'aviso', link: 'notices', dedupeKey: `notice:${id}`,
    title: `${user.display_name} enviou um aviso`, body: body.body,
  });
  await audit(user.id, 'notice.create', id, { body: body.body.slice(0, 80), recipients: recipients.length, everyone: !!body.all });
  return c.json({ id }, 201);
});

async function mustNotice(id: number): Promise<Row> {
  const row = await get<Row>('SELECT * FROM notices WHERE id = ?', id);
  if (!row) throw new AppError(404, 'not_found', 'Aviso não encontrado.');
  return row;
}

/** Quem pode encerrar: quem recebeu, quem escreveu ou um administrador. */
async function canClose(notice: Row, userId: number, role: string): Promise<boolean> {
  return role === 'admin' || notice.created_by === userId
    || (await get('SELECT 1 FROM notice_recipients WHERE notice_id = ? AND user_id = ?', notice.id, userId)) !== undefined;
}

notices.post('/:id/done', async (c) => {
  const user = c.get('user');
  const notice = await mustNotice(idParam(c));
  if (!await canClose(notice, user.id, user.role)) throw new AppError(403, 'forbidden', 'Esse aviso não é para você.');
  if (notice.done_at) throw new AppError(409, 'closed', 'Esse aviso já foi concluído.');
  await run('UPDATE notices SET done_at = ?, done_by = ? WHERE id = ?', nowIso(), user.id, notice.id);
  if (notice.created_by !== user.id) {
    await notify([notice.created_by], {
      kind: 'aviso', link: 'notices', dedupeKey: `notice-done:${notice.id}`,
      title: `${user.display_name} concluiu o aviso`, body: notice.body,
    });
  }
  await audit(user.id, 'notice.done', notice.id, { body: notice.body.slice(0, 80), authorId: notice.created_by });
  return c.json({ ok: true });
});

notices.post('/:id/reopen', async (c) => {
  const user = c.get('user');
  const notice = await mustNotice(idParam(c));
  if (!await canClose(notice, user.id, user.role)) throw new AppError(403, 'forbidden', 'Esse aviso não é para você.');
  if (!notice.done_at) throw new AppError(409, 'open', 'Esse aviso já está aberto.');
  await run('UPDATE notices SET done_at = NULL, done_by = NULL WHERE id = ?', notice.id);
  return c.json({ ok: true });
});

notices.delete('/:id', async (c) => {
  const user = c.get('user');
  const notice = await mustNotice(idParam(c));
  if (notice.created_by !== user.id && user.role !== 'admin') throw new AppError(403, 'forbidden', 'Só quem escreveu ou um administrador apaga o aviso.');
  await run('DELETE FROM notices WHERE id = ?', notice.id);
  await audit(user.id, 'notice.delete', notice.id, { body: notice.body.slice(0, 80) });
  return c.body(null, 204);
});
