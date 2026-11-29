import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import { config } from '../config.ts';
import { all, detached, run } from '../db.ts';

type Vapid = { publicKey: string; privateKey: string };

let vapid: Vapid | undefined;

/**
 * Chaves VAPID identificam este servidor perante o serviço de push do navegador.
 * Vêm do ambiente ou são geradas uma vez e guardadas ao lado do banco. Trocar as chaves
 * invalida as inscrições existentes (cada aparelho precisa ativar de novo).
 */
function getVapid(): Vapid {
  if (vapid) return vapid;
  const { VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv } = process.env;
  if (pub && priv) return (vapid = { publicKey: pub, privateKey: priv });
  if (config.dbPath === ':memory:' && !config.remote) return (vapid = generateVAPIDKeys());
  if (config.remote) {
    throw new Error('Defina VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY (gere com: npm run vapid -w server). Sem disco, as chaves não podem ficar em arquivo.');
  }
  const file = resolve(dirname(config.dbPath), 'vapid.json');
  if (existsSync(file)) return (vapid = JSON.parse(readFileSync(file, 'utf8')) as Vapid);
  vapid = generateVAPIDKeys();
  writeFileSync(file, JSON.stringify(vapid), { mode: 0o600 });
  return vapid;
}

export const publicKey = (): string => getVapid().publicKey;

export type PushPayload = { title: string; body?: string | null; link?: string | null; tag?: string };
type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export type PushSender = (sub: Subscription, payload: string) => Promise<void>;

const defaultSender: PushSender = async (sub, payload) => {
  const keys = getVapid();
  const subject = config.origin.startsWith('https://') ? config.origin : 'mailto:casa@localhost.invalid';
  setVapidDetails(subject, keys.publicKey, keys.privateKey);
  await sendNotification(sub, payload, { TTL: 60 * 60 * 24, urgency: 'normal' });
};

let sender: PushSender = defaultSender;
/** Permite trocar o envio real por um falso nos testes. */
export const setPushSender = (fn: PushSender | undefined): void => void (sender = fn ?? defaultSender);

const pending = new Set<Promise<unknown>>();
/** Espera os envios em andamento (usado nos testes e no desligamento). */
export const flushPushes = (): Promise<unknown> => Promise.allSettled([...pending]);

export async function pushToUser(userId: number, payload: PushPayload): Promise<number> {
  const subs = await all<{ id: number; endpoint: string; p256dh: string; auth: string }>(
    'SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?', userId);
  const body = JSON.stringify(payload);
  let sent = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await sender({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body);
      sent++;
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      // 404/410: o aparelho cancelou ou o navegador descartou a inscrição.
      if (status === 404 || status === 410) await run('DELETE FROM push_subscriptions WHERE id = ?', s.id);
      else console.error('Falha ao enviar push:', status ?? (err as Error).message);
    }
  }));
  return sent;
}

export function queuePush(userId: number, payload: PushPayload): void {
  // Fora da transação em curso: o envio roda depois dela e não pode reaproveitá-la.
  const job = detached(() => pushToUser(userId, payload)).catch((err) => console.error('Push:', err)).finally(() => pending.delete(job));
  pending.add(job);
}
