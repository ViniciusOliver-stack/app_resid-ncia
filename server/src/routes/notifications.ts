import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, nowIso, run } from '../db.ts';
import { AppError, parseBody, parseOptionalBody, requireAuth, requirePasswordChanged, type Env } from '../http.ts';
import { notify } from '../services/notify.ts';
import { publicKey } from '../services/push.ts';

export const notifications = new Hono<Env>();
notifications.use(requireAuth, requirePasswordChanged);

const unreadOf = async (userId: number): Promise<number> =>
  (await get<{ n: number }>('SELECT count(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', userId))!.n;

notifications.get('/', async (c) => {
  const userId = c.get('user').id;
  const rows = await all<{ id: number; kind: string; title: string; body: string | null; link: string | null; created_at: string; read_at: string | null }>(
    `SELECT id, kind, title, body, link, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 60`, userId);
  return c.json({
    unread: await unreadOf(userId),
    notifications: rows.map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, link: r.link, createdAt: r.created_at, read: r.read_at !== null })),
  });
});

notifications.get('/count', async (c) => c.json({ unread: await unreadOf(c.get('user').id) }));

/** Sem `ids`, marca todas como lidas. Sempre filtra pelo dono. */
notifications.post('/read', async (c) => {
  const userId = c.get('user').id;
  const body = await parseOptionalBody(c, z.object({ ids: z.array(z.number().int().positive()).max(200).optional() }));
  if (body.ids?.length) {
    await run(`UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND id IN (${body.ids.map(() => '?').join(',')})`, nowIso(), userId, ...body.ids);
  } else {
    await run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', nowIso(), userId);
  }
  return c.json({ unread: await unreadOf(userId) });
});

// ───────────── Push (PWA)

export const push = new Hono<Env>();
push.use(requireAuth, requirePasswordChanged);

push.get('/key', (c) => c.json({ publicKey: publicKey() }));

push.get('/status', async (c) =>
  c.json({ devices: (await get<{ n: number }>('SELECT count(*) AS n FROM push_subscriptions WHERE user_id = ?', c.get('user').id))!.n }));

push.post('/subscribe', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    endpoint: z.url().max(1000).refine((u) => u.startsWith('https://'), 'Endpoint inválido.'),
    keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
  }));
  // Um aparelho que troca de conta passa a pertencer à conta nova.
  await run(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    user.id, body.endpoint, body.keys.p256dh, body.keys.auth, nowIso());
  return c.json({ ok: true }, 201);
});

push.post('/unsubscribe', async (c) => {
  const body = await parseBody(c, z.object({ endpoint: z.string().max(1000) }));
  await run('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', body.endpoint, c.get('user').id);
  return c.body(null, 204);
});

push.post('/test', async (c) => {
  const user = c.get('user');
  if (await get('SELECT 1 FROM push_subscriptions WHERE user_id = ?', user.id) === undefined) {
    throw new AppError(409, 'no_device', 'Nenhum aparelho seu está com as notificações ativas.');
  }
  await notify([user.id], { kind: 'sistema', title: 'Teste de notificação', body: 'Se você está lendo isto, o push está funcionando.', link: 'notices', dedupeKey: `test:${Date.now()}` });
  return c.json({ ok: true });
});
