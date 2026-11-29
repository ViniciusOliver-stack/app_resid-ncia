import { Hono } from 'hono';
import { requireAuth, requirePasswordChanged, type Env } from '../http.ts';
import { listActivity } from '../services/activity.ts';

export const activity = new Hono<Env>();
activity.use(requireAuth, requirePasswordChanged);

activity.get('/', async (c) => {
  const userId = Number(c.req.query('userId'));
  const before = Number(c.req.query('before'));
  return c.json(await listActivity({
    isAdmin: c.get('user').role === 'admin',
    userId: userId > 0 ? userId : undefined,
    before: before > 0 ? before : undefined,
    limit: Math.min(Math.max(Number(c.req.query('limit')) || 40, 1), 100),
  }));
});
