import { serve } from '@hono/node-server';
import { app } from './app.ts';
import { config } from './config.ts';
import { get } from './db.ts';
import { flushPushes } from './services/push.ts';
import { purgeOldNotifications, runAlerts } from './services/alerts.ts';
import { purgeExpiredSessions } from './security/session.ts';
import { purgeOldRateLimits } from './http.ts';
import { purgeOrphanAttachments } from './services/attachments.ts';

async function housekeeping(): Promise<void> {
  try {
    await purgeExpiredSessions();
    await purgeOldRateLimits();
    await purgeOrphanAttachments();
  } catch (err) {
    console.error('Falha na limpeza periódica:', err);
  }
}
void housekeeping();
setInterval(() => void housekeeping(), 6 * 3_600_000).unref();

// Alertas automáticos: ao subir e a cada 15 minutos. A deduplicação impede avisos repetidos.
async function alerts(): Promise<void> {
  try {
    const created = await runAlerts();
    if (created > 0) console.log(`${created} notificação(ões) automática(s) criada(s).`);
  } catch (err) {
    console.error('Falha nos alertas automáticos:', err);
  }
}
void alerts();
setInterval(() => void alerts(), 15 * 60_000).unref();
void purgeOldNotifications();
setInterval(() => void purgeOldNotifications(), 24 * 3_600_000).unref();

const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, async (info) => {
  console.log(`Casa API em http://${info.address}:${info.port}`);
  if ((await get<{ n: number }>('SELECT count(*) AS n FROM users'))!.n === 0) {
    console.log('Nenhum usuário cadastrado. Crie o administrador: npm run create-admin -w server -- <login> "<Nome>"');
  }
});

// Ao desligar, termina os envios de push que ainda estavam em andamento.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    void flushPushes().finally(() => process.exit(0));
  });
}
