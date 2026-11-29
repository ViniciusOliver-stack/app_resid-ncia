import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { secureHeaders } from 'hono/secure-headers';
import { config } from './config.ts';
import { migrate } from './db.ts';
import { AppError, sameOrigin, type Env } from './http.ts';
import { flushPushes } from './services/push.ts';
import { runAlertsIfDue } from './services/alerts.ts';
import { activity } from './routes/activity.ts';
import { attachments } from './routes/attachments.ts';
import { auth } from './routes/auth.ts';
import { bills } from './routes/bills.ts';
import { finance } from './routes/finance.ts';
import { notices } from './routes/notices.ts';
import { notifications, push } from './routes/notifications.ts';
import { overview } from './routes/overview.ts';
import { pantry } from './routes/pantry.ts';
import { cron } from './routes/cron.ts';
import { vr } from './routes/vr.ts';
import { users } from './routes/users.ts';

await migrate();

export const app = new Hono<Env>();

app.use(secureHeaders({
  contentSecurityPolicy: {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'blob:'],
    connectSrc: ["'self'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"],
  },
  strictTransportSecurity: config.production ? 'max-age=31536000; includeSubDomains' : false,
  referrerPolicy: 'no-referrer',
  xFrameOptions: 'DENY',
}));

const api = new Hono<Env>();
// A leitura de nota recebe fotos (a Vercel aceita no máximo 4,5 MB por requisição); o resto da API é só JSON pequeno.
const SCAN_BODY_MAX = 4 * 1024 * 1024 + 400 * 1024;
const smallBody = bodyLimit({ maxSize: 64 * 1024 });
const photoBody = bodyLimit({ maxSize: SCAN_BODY_MAX });
api.use((c, next) => (c.req.path.includes('/scan') ? photoBody(c, next) : smallBody(c, next)));
api.use(sameOrigin);
api.use(async (c, next) => {
  await next();
  if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store');
});
// Na Vercel a função congela quando a resposta sai: termina os envios de push antes e
// aproveita a requisição para rodar os alertas atrasados (ver runAlertsIfDue).
if (config.serverless) {
  api.use(async (c, next) => {
    await next();
    try {
      await runAlertsIfDue();
      await flushPushes();
    } catch (err) {
      console.error('Tarefas após a requisição falharam:', err);
    }
  });
}
api.route('/cron', cron);
api.route('/attachments', attachments);
api.route('/auth', auth);
api.route('/users', users);
api.route('/bills', bills);
api.route('/activity', activity);
api.route('/overview', overview);
api.route('/notices', notices);
api.route('/notifications', notifications);
api.route('/push', push);
api.route('/vr', vr);
api.route('/pantry', pantry);
api.route('/finance', finance);
api.all('*', () => {
  throw new AppError(404, 'not_found', 'Rota não encontrada.');
});
app.route('/api', api);

// Em produção o próprio servidor entrega o front já compilado.
if (existsSync(config.webDist)) {
  const root = relative(process.cwd(), config.webDist) || '.';
  app.use('*', serveStatic({ root }));
  app.get('*', serveStatic({ root, path: 'index.html' }));
}

app.onError((err, c) => {
  if (err instanceof AppError) return c.json({ error: { code: err.code, message: err.message } }, err.status);
  if ('status' in err && err.status === 413) {
    return c.json({ error: { code: 'too_large', message: 'Requisição grande demais.' } }, 413);
  }
  console.error(err);
  return c.json({ error: { code: 'internal', message: 'Erro interno. Tente novamente.' } }, 500);
});
