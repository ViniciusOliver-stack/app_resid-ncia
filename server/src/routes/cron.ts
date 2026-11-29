import { timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import { config } from '../config.ts';
import { AppError, purgeOldRateLimits, type Env } from '../http.ts';
import { purgeExpiredSessions } from '../security/session.ts';
import { purgeOrphanAttachments } from '../services/attachments.ts';
import { purgeOldNotifications, runAlerts } from '../services/alerts.ts';

/**
 * Tarefas periódicas, chamadas pelo Vercel Cron (ou por qualquer agendador externo) com
 * `Authorization: Bearer <CRON_SECRET>`. Sem CRON_SECRET configurado, a rota fica desligada.
 */
export const cron = new Hono<Env>();

function isAuthorized(header: string | undefined): boolean {
  const secret = config.cronSecret;
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

cron.get('/alerts', async (c) => {
  if (!isAuthorized(c.req.header('authorization'))) throw new AppError(401, 'unauthenticated', 'Não autorizado.');
  const created = await runAlerts();
  await purgeExpiredSessions();
  await purgeOldNotifications();
  await purgeOldRateLimits();
  await purgeOrphanAttachments();
  return c.json({ created });
});
