import { Hono } from 'hono';
import { all, get } from '../db.ts';
import { addMonths, currentMonth, daysBetween, today } from '../dates.ts';
import { requireAuth, requirePasswordChanged, type Env } from '../http.ts';
import { creditOf, ensureMonth, listCharges, pairwiseDebts } from '../services/finance.ts';
import { listActivity } from '../services/activity.ts';
import { pantryOverview } from '../services/pantry.ts';
import { vrOverview } from '../services/vr.ts';

export const overview = new Hono<Env>();
overview.use(requireAuth, requirePasswordChanged);

const DUE_WINDOW_DAYS = 7;

/** Tudo o que a tela inicial precisa, em uma chamada só e já filtrado para quem abriu o app. */
overview.get('/', async (c) => {
  const user = c.get('user');
  const now = today();
  const month = currentMonth();
  await ensureMonth(month);
  await ensureMonth(addMonths(month, 1));

  // ── Contas
  const monthCharges = await listCharges(`c.competence = ? AND c.archived_at IS NULL`, month);
  const sum = (userId?: number) => {
    const shares = monthCharges.flatMap((ch) => ch.shares.filter((s) => userId === undefined || s.userId === userId));
    return {
      owedCents: shares.reduce((s, x) => s + x.amountCents, 0),
      paidCents: shares.reduce((s, x) => s + x.paidCents, 0),
      remainingCents: shares.reduce((s, x) => s + x.remainingCents, 0),
    };
  };

  // Compras da casa (móveis, eletrodomésticos...) não têm mês: o que falta pagar delas vai à parte.
  const purchases = await listCharges(`c.kind = 'compra' AND c.archived_at IS NULL`);
  const myPurchases = purchases.flatMap((ch) => ch.shares.filter((s) => s.userId === user.id));

  const dueSoon = (await listCharges('c.archived_at IS NULL AND c.due_date IS NOT NULL'))
    .flatMap((ch) => {
      const mine = ch.shares.find((s) => s.userId === user.id);
      if (!mine || mine.remainingCents <= 0 || !ch.dueDate) return [];
      const daysLeft = daysBetween(now, ch.dueDate);
      return daysLeft <= DUE_WINDOW_DAYS ? [{ chargeId: ch.id, title: ch.title, kind: ch.kind, dueDate: ch.dueDate, daysLeft, remainingCents: mine.remainingCents }] : [];
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .slice(0, 6);

  // ── VR
  const vr = await vrOverview();

  // ── Despensa e lista
  const products = (await pantryOverview()).products;
  // Só o que já foi comprado alguma vez: produto que apenas está na lista ainda não é "estoque acabando".
  const attention = products
    .filter((p) => p.purchases > 0 && (p.status !== 'tem' || (p.daysLeft !== null && p.daysLeft <= 2)))
    .sort((a, b) => Number(b.status === 'comprar') - Number(a.status === 'comprar') || (a.daysLeft ?? 99) - (b.daysLeft ?? 99))
    .slice(0, 5)
    .map((p) => ({ id: p.id, name: p.name, status: p.status, onList: p.onList, daysLeft: p.daysLeft }));
  const list = (await get<{ open: number; mine: number }>(
    `SELECT count(*) AS open, coalesce(sum(assignee_id = ?), 0) AS mine FROM shopping_items WHERE status = 'aberto'`, user.id))!;

  // ── Avisos
  const forMe = await all<{ id: number; body: string; created_by: number; created_at: string }>(
    `SELECT n.id, n.body, n.created_by, n.created_at FROM notices n JOIN notice_recipients r ON r.notice_id = n.id
     WHERE n.done_at IS NULL AND r.user_id = ? ORDER BY n.created_at DESC LIMIT 3`, user.id);
  const forMeTotal = (await get<{ n: number }>(
    `SELECT count(*) AS n FROM notices n JOIN notice_recipients r ON r.notice_id = n.id WHERE n.done_at IS NULL AND r.user_id = ?`, user.id))!.n;
  const unread = (await get<{ n: number }>('SELECT count(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', user.id))!.n;

  return c.json({
    month,
    me: { ...sum(user.id), creditCents: await creditOf(user.id) },
    house: sum(),
    purchases: {
      remainingCents: myPurchases.reduce((s, x) => s + x.remainingCents, 0),
      open: purchases.filter((ch) => ch.status !== 'paga' && ch.shares.some((s) => s.userId === user.id && s.remainingCents > 0)).length,
    },
    dueSoon,
    debts: (await pairwiseDebts()).filter((d) => d.from === user.id || d.to === user.id).map((d) => ({ fromId: d.from, toId: d.to, cents: d.cents })),
    vr: { house: vr.house, mine: vr.cards.find((card) => card.userId === user.id) ?? null, cards: vr.cards.length },
    pantry: {
      total: products.length,
      acabando: products.filter((p) => p.status === 'acabando').length,
      comprar: products.filter((p) => p.status === 'comprar' && p.purchases > 0).length,
      attention,
    },
    shopping: { open: list.open, mine: list.mine },
    notices: { forMe: forMeTotal, latest: forMe.map((n) => ({ id: n.id, body: n.body, createdBy: n.created_by, createdAt: n.created_at })) },
    unread,
    activity: (await listActivity({ isAdmin: false, limit: 6 })).events,
  });
});
