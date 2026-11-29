import { all, get, nowIso, run } from '../db.ts';
import { addDays, addMonths, currentMonth, dateOf, daysBetween, dueDateFor, today } from '../dates.ts';

export type CardRow = {
  id: number;
  user_id: number;
  label: string;
  recharge_day: number;
  recharge_amount_cents: number;
  created_at: string;
};

const WINDOW_DAYS = 30;
const HORIZON_DAYS = 120;
const CHART_DAYS = 60;

type Recharge = { date: string; amountCents: number };

/** Próximas recargas do cartão depois de `from`, uma por mês. */
export function upcomingRecharges(card: Pick<CardRow, 'recharge_day' | 'recharge_amount_cents'>, from: string, months = 6): Recharge[] {
  if (card.recharge_amount_cents <= 0) return [];
  const out: Recharge[] = [];
  const start = from.slice(0, 7);
  for (let i = 0; i <= months; i++) {
    const date = dueDateFor(addMonths(start, i), card.recharge_day);
    if (date > from) out.push({ date, amountCents: card.recharge_amount_cents });
  }
  return out;
}

/**
 * Cria, sem repetir, as recargas que já deveriam ter caído. Só a partir do dia seguinte ao
 * cadastro do cartão: o saldo de antes entra como ajuste inicial, não como recarga.
 */
export async function ensureRecharges(): Promise<void> {
  const now = today();
  for (const card of await all<CardRow>('SELECT * FROM vr_cards WHERE recharge_amount_cents > 0')) {
    const created = dateOf(card.created_at);
    for (let m = created.slice(0, 7); m <= currentMonth(); m = addMonths(m, 1)) {
      const date = dueDateFor(m, card.recharge_day);
      if (date <= created || date > now) continue;
      await run(
        `INSERT OR IGNORE INTO vr_transactions (card_id, kind, amount_cents, occurred_on, note, created_by, created_at, auto)
         VALUES (?, 'recarga', ?, ?, 'Recarga automática', ?, ?, 1)`,
        card.id, card.recharge_amount_cents, date, card.user_id, nowIso());
    }
  }
}

export const balanceOf = async (cardId: number): Promise<number> =>
  (await get<{ n: number }>('SELECT coalesce(sum(amount_cents), 0) AS n FROM vr_transactions WHERE card_id = ?', cardId))!.n;

/** Gasto médio por dia nos últimos 30 dias. A janela encurta quando o cartão é recente. */
export async function dailyRate(cardId: number, card: Pick<CardRow, 'created_at'>, now = today()): Promise<{ centsPerDay: number; windowDays: number; spendCount: number }> {
  const since = addDays(now, -(WINDOW_DAYS - 1));
  const spent = (await get<{ total: number; n: number; first: string | null }>(
    `SELECT coalesce(-sum(amount_cents), 0) AS total, count(*) AS n, min(occurred_on) AS first FROM vr_transactions
     WHERE card_id = ? AND kind = 'gasto' AND occurred_on BETWEEN ? AND ?`, cardId, since, now))!;
  const firstAny = (await get<{ d: string | null }>('SELECT min(occurred_on) AS d FROM vr_transactions WHERE card_id = ?', cardId))!.d;
  const origin = [dateOf(card.created_at), firstAny].filter((d): d is string => !!d).sort()[0]!;
  const windowDays = Math.max(1, Math.min(WINDOW_DAYS, daysBetween(origin, now) + 1));
  return { centsPerDay: spent.total / windowDays, windowDays, spendCount: spent.n };
}

export type Projection = {
  series: { date: string; balanceCents: number }[];
  /** Primeiro dia em que o saldo fica negativo, já contando as recargas. null = cobre o horizonte todo. */
  shortfallDate: string | null;
  /** Quando o saldo zeraria se nenhuma recarga caísse. */
  runoutDate: string | null;
};

/** Simula o saldo dia a dia: gasto médio saindo e as recargas entrando nas datas delas. */
export function simulate(balanceCents: number, centsPerDay: number, recharges: Recharge[], from = today()): Projection {
  const series: Projection['series'] = [];
  let shortfallDate: string | null = null;
  let balance = balanceCents;
  for (let d = 0; d <= HORIZON_DAYS; d++) {
    const date = addDays(from, d);
    if (d > 0) {
      balance -= centsPerDay;
      for (const r of recharges) if (r.date === date) balance += r.amountCents;
    }
    if (shortfallDate === null && balance < 0) shortfallDate = date;
    if (d <= CHART_DAYS) series.push({ date, balanceCents: Math.round(balance) });
  }
  const runoutDate = centsPerDay <= 0 ? null : balanceCents <= 0 ? from : addDays(from, Math.floor(balanceCents / centsPerDay));
  return { series, shortfallDate, runoutDate };
}

export type Confidence = 'sem_dados' | 'baixa' | 'boa';

const confidenceOf = (windowDays: number, spendCount: number): Confidence =>
  spendCount === 0 ? 'sem_dados' : windowDays < 14 || spendCount < 3 ? 'baixa' : 'boa';

export type CardView = {
  id: number;
  userId: number;
  label: string;
  rechargeDay: number;
  rechargeAmountCents: number;
  balanceCents: number;
  nextRechargeDate: string | null;
  centsPerDay: number;
  confidence: Confidence;
  runoutDate: string | null;
  shortfallDate: string | null;
  /** Dias inteiros sem VR antes da próxima recarga; 0 quando o dinheiro chega até lá. */
  uncoveredDays: number;
  monthlyRechargeCents: number;
  monthlySpendCents: number;
};

export type HouseView = Omit<CardView, 'id' | 'userId' | 'label' | 'rechargeDay' | 'rechargeAmountCents'> & {
  series: Projection['series'];
};

/**
 * Dias inteiros sem VR antes da próxima recarga. `runoutDate` é o último dia com dinheiro, então
 * ficar sem VR vai do dia seguinte até o dia anterior à recarga: recarga logo no dia seguinte = 0 dias.
 */
export function uncoveredDaysBefore(ratePerDay: number, runoutDate: string | null, nextRecharge: string | null): number {
  if (ratePerDay <= 0 || !runoutDate || !nextRecharge) return 0;
  return Math.max(0, daysBetween(runoutDate, nextRecharge) - 1);
}

async function analyse(balance: number, rate: number, recharges: Recharge[], now: string) {
  const projection = simulate(balance, rate, recharges, now);
  const next = recharges[0]?.date ?? null;
  return { projection, next, uncoveredDays: uncoveredDaysBefore(rate, projection.runoutDate, next) };
}

export async function vrOverview(): Promise<{ cards: CardView[]; house: HouseView }> {
  await ensureRecharges();
  const now = today();
  const rows = await all<CardRow>('SELECT * FROM vr_cards ORDER BY id');
  const cards: CardView[] = [];
  const allRecharges: Recharge[] = [];
  let balance = 0;
  let rate = 0;
  let windowMin = WINDOW_DAYS;
  let spends = 0;
  let monthlyRecharge = 0;

  for (const card of rows) {
    const bal = await balanceOf(card.id);
    const r = await dailyRate(card.id, card, now);
    const recharges = upcomingRecharges(card, now);
    const { projection, next, uncoveredDays } = await analyse(bal, r.centsPerDay, recharges, now);
    cards.push({
      id: card.id, userId: card.user_id, label: card.label, rechargeDay: card.recharge_day,
      rechargeAmountCents: card.recharge_amount_cents, balanceCents: bal, nextRechargeDate: next,
      centsPerDay: Math.round(r.centsPerDay), confidence: confidenceOf(r.windowDays, r.spendCount),
      runoutDate: projection.runoutDate, shortfallDate: projection.shortfallDate, uncoveredDays,
      monthlyRechargeCents: card.recharge_amount_cents, monthlySpendCents: Math.round(r.centsPerDay * 30),
    });
    allRecharges.push(...recharges);
    balance += bal;
    rate += r.centsPerDay;
    windowMin = Math.min(windowMin, r.windowDays);
    spends += r.spendCount;
    monthlyRecharge += card.recharge_amount_cents;
  }

  allRecharges.sort((a, b) => a.date.localeCompare(b.date));
  const { projection, next, uncoveredDays } = await analyse(balance, rate, allRecharges, now);
  const house: HouseView = {
    balanceCents: balance, nextRechargeDate: next, centsPerDay: Math.round(rate),
    confidence: rows.length === 0 ? 'sem_dados' : confidenceOf(windowMin, spends),
    runoutDate: projection.runoutDate, shortfallDate: projection.shortfallDate, uncoveredDays,
    monthlyRechargeCents: monthlyRecharge, monthlySpendCents: Math.round(rate * 30), series: projection.series,
  };
  return { cards, house };
}
