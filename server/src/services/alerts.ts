import { all, run } from '../db.ts';
import { addDays, currentMonth, daysBetween, today } from '../dates.ts';
import { formatBRL } from '../money.ts';
import { activeUserIds, notify } from './notify.ts';
import { pantryOverview } from './pantry.ts';
import { vrOverview } from './vr.ts';

const SOON_DAYS = 3;
const LATE_REMINDER_DAYS = 7;
const PANTRY_WARN_DAYS = 2;
const VR_WARN_DAYS = 5;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Contas com vencimento chegando ou vencidas, para quem ainda tem parte em aberto. */
async function dueAlerts(now: string): Promise<number> {
  const rows = await all<{ id: number; title: string; due_date: string; user_id: number; remaining: number }>(
    `SELECT c.id, c.title, c.due_date, s.user_id,
            s.amount_cents - coalesce((SELECT sum(a.amount_cents) FROM payment_allocations a WHERE a.charge_id = c.id AND a.beneficiary_id = s.user_id), 0) AS remaining
     FROM charges c JOIN charge_shares s ON s.charge_id = c.id JOIN users u ON u.id = s.user_id
     WHERE c.archived_at IS NULL AND c.due_date IS NOT NULL AND u.active = 1 AND c.due_date BETWEEN ? AND ?`,
    addDays(now, -90), addDays(now, SOON_DAYS));

  let created = 0;
  for (const r of rows) {
    if (r.remaining <= 0) continue;
    const days = daysBetween(now, r.due_date);
    const link = 'bills' as const;
    const body = `Sua parte em aberto: ${formatBRL(r.remaining)}.`;
    if (days > 0) {
      created += await notify([r.user_id], {
        kind: 'conta', link, body, dedupeKey: `due-soon:${r.id}:${r.user_id}`,
        title: days === 1 ? `${r.title} vence amanhã` : `${r.title} vence em ${days} dias`,
      });
    } else if (days === 0) {
      created += await notify([r.user_id], { kind: 'conta', link, body, dedupeKey: `due-today:${r.id}:${r.user_id}`, title: `${r.title} vence hoje` });
    } else {
      // Vencida: avisa no dia seguinte e repete a cada 7 dias enquanto não for paga.
      const late = -days;
      created += await notify([r.user_id], {
        kind: 'conta', link, body, dedupeKey: `late:${r.id}:${r.user_id}:${Math.floor((late - 1) / LATE_REMINDER_DAYS)}`,
        title: `${r.title} está vencida há ${plural(late, 'dia', 'dias')}`,
      });
    }
  }
  return created;
}

/** VR que acaba antes da próxima recarga, ou que ficou negativo. Avisa o dono do cartão. */
async function vrAlerts(now: string): Promise<number> {
  let created = 0;
  for (const card of (await vrOverview()).cards) {
    if (card.balanceCents < 0) {
      created += await notify([card.userId], {
        kind: 'vr', link: 'vr', dedupeKey: `vr-neg:${card.id}:${currentMonth()}`,
        title: 'Seu VR está negativo', body: `O saldo é ${formatBRL(card.balanceCents)}.`,
      });
      continue;
    }
    if (card.confidence === 'sem_dados' || card.uncoveredDays <= 0 || !card.runoutDate || !card.nextRechargeDate) continue;
    const left = daysBetween(now, card.runoutDate);
    if (left > VR_WARN_DAYS) continue;
    created += await notify([card.userId], {
      kind: 'vr', link: 'vr', dedupeKey: `vr-gap:${card.id}:${card.nextRechargeDate}`,
      title: left <= 0 ? 'Seu VR deve acabar hoje' : `Seu VR deve acabar em ${plural(left, 'dia', 'dias')}`,
      body: `A próxima recarga é dia ${card.nextRechargeDate.split('-').reverse().slice(0, 2).join('/')}: ficam ${plural(card.uncoveredDays, 'dia', 'dias')} sem VR.`,
    });
  }
  return created;
}

/** Produto que deve acabar em breve (pela média das compras anteriores) e ainda não está na lista. */
async function pantryAlerts(): Promise<number> {
  let created = 0;
  const everyone = await activeUserIds();
  for (const p of (await pantryOverview()).products) {
    if (p.status === 'comprar' || p.onList || p.daysLeft === null || p.daysLeft > PANTRY_WARN_DAYS || !p.activeLot) continue;
    created += await notify(everyone, {
      kind: 'despensa', link: 'pantry', dedupeKey: `pantry-end:${p.id}:${p.activeLot.id}`,
      title: p.daysLeft <= 0 ? `${p.name} deve acabar hoje` : `${p.name} deve acabar em ${plural(p.daysLeft, 'dia', 'dias')}`,
      body: 'Pela média das últimas compras. Vale colocar na lista.',
    });
  }
  return created;
}

/** Roda todos os alertas automáticos. Seguro de repetir: a deduplicação impede notificação dupla. */
export async function runAlerts(now = today()): Promise<number> {
  return await dueAlerts(now) + await vrAlerts(now) + await pantryAlerts();
}

/** Apaga notificações lidas com mais de 90 dias, para a tabela não crescer sem fim. */
export async function purgeOldNotifications(): Promise<void> {
  const cutoff = new Date(Date.now() - 90 * 86_400_000).toISOString();
  await run('DELETE FROM notifications WHERE read_at IS NOT NULL AND created_at < ?', cutoff);
}

const ALERTS_EVERY_MS = 15 * 60_000;

/**
 * Na Vercel não há processo ligado para rodar de 15 em 15 minutos, e o plano gratuito só permite
 * um cron por dia. Então quem abre o app "puxa" os alertas quando já passou o intervalo.
 * A troca de horário é atômica: só uma requisição vence a disputa e roda os alertas.
 */
export async function runAlertsIfDue(): Promise<void> {
  const now = Date.now();
  await run(`INSERT OR IGNORE INTO app_state (key, value) VALUES ('alerts_last', '0')`);
  const claimed = await run(
    `UPDATE app_state SET value = ? WHERE key = 'alerts_last' AND CAST(value AS INTEGER) <= ?`,
    String(now), now - ALERTS_EVERY_MS);
  if (claimed.changes === 1) await runAlerts();
}
