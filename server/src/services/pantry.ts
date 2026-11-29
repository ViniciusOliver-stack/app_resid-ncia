import { all, get, nowIso, run, tx } from '../db.ts';
import { addDays, currentMonth, daysBetween, today } from '../dates.ts';
import { AppError } from '../http.ts';
import { storeId } from './finance.ts';

export const UNITS = ['un', 'kg', 'g', 'l', 'ml', 'pct', 'cx'] as const;
export type Unit = (typeof UNITS)[number];

type ProductRow = { id: number; name: string; unit: Unit; category: string; created_at: string };

/** Acha o produto pelo nome (sem diferenciar maiúsculas) ou cria. O nome é único. */
export async function findOrCreateProduct(name: string, unit: Unit = 'un', category = 'outros'): Promise<number> {
  const clean = name.trim().replace(/\s+/g, ' ');
  const existing = await get<{ id: number }>('SELECT id FROM products WHERE name = ?', clean);
  if (existing) return existing.id;
  return (await run('INSERT INTO products (name, unit, category, created_at) VALUES (?, ?, ?, ?)', clean, unit, category, nowIso())).id;
}

export async function mustProduct(id: number): Promise<ProductRow> {
  const p = await get<ProductRow>('SELECT * FROM products WHERE id = ?', id);
  if (!p) throw new AppError(404, 'not_found', 'Produto não encontrado.');
  return p;
}

// ───────────── Lista de compras

export async function addToList(input: {
  productId: number; quantity: number; note?: string | null; assigneeId?: number | null; reason?: 'acabando' | 'acabou' | null; createdBy: number;
}): Promise<number | null> {
  const r = await run(
    `INSERT OR IGNORE INTO shopping_items (product_id, quantity, note, assignee_id, reason, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    input.productId, input.quantity, input.note ?? null, input.assigneeId ?? null, input.reason ?? null, input.createdBy, nowIso());
  return r.changes === 1 ? r.id : null; // null: o produto já estava na lista aberta
}

/** Quantidade sugerida: a da última compra. */
const lastQuantity = async (productId: number): Promise<number> =>
  (await get<{ q: number }>('SELECT quantity AS q FROM pantry_lots WHERE product_id = ? ORDER BY bought_on DESC, id DESC LIMIT 1', productId))?.q ?? 1;

// ───────────── Compra: gera lote na despensa e, se pago com VR, o gasto no cartão

export type Purchase = {
  productId: number;
  quantity: number;
  priceCents: number | null;
  store?: string | null;
  vrCardId?: number | null;
  boughtBy: number;
  boughtOn: string;
  actorId: number;
};

export async function recordPurchase(p: Purchase): Promise<{ lotId: number; vrTxId: number | null }> {
  return await tx(async () => {
    const product = await mustProduct(p.productId);
    let vrTxId: number | null = null;
    if (p.vrCardId && p.priceCents) {
      vrTxId = (await run(
        `INSERT INTO vr_transactions (card_id, kind, amount_cents, occurred_on, note, created_by, created_at) VALUES (?, 'gasto', ?, ?, ?, ?, ?)`,
        p.vrCardId, -p.priceCents, p.boughtOn, `Compra: ${product.name}`, p.actorId, nowIso())).id;
    }
    const { id } = await run(
      `INSERT INTO pantry_lots (product_id, quantity, price_cents, store_id, vr_tx_id, bought_by, bought_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      p.productId, p.quantity, p.priceCents, await storeId(p.store), vrTxId, p.boughtBy, p.boughtOn, nowIso());
    return { lotId: id, vrTxId };
  });
}

// ───────────── Estado da despensa

type LotRow = {
  id: number; product_id: number; quantity: number; price_cents: number | null; bought_by: number;
  bought_on: string; low_at: string | null; finished_on: string | null;
};

export type ProductView = {
  id: number;
  name: string;
  unit: Unit;
  category: string;
  /** tem, acabando ou comprar (sem estoque). */
  status: 'tem' | 'acabando' | 'comprar';
  onList: boolean;
  /** Quanto ainda há, somando os lotes abertos. */
  onHand: number;
  activeLot: { id: number; quantity: number; boughtOn: string; boughtBy: number; priceCents: number | null } | null;
  avgDurationDays: number | null;
  expectedEndDate: string | null;
  daysLeft: number | null;
  lastPriceCents: number | null;
  spentCents: number;
  spentThisMonthCents: number;
  purchases: number;
};

const AVG_OF = 3;

export async function pantryOverview(): Promise<{ products: ProductView[]; spentThisMonthCents: number }> {
  const now = today();
  const month = currentMonth();
  const products = await all<ProductRow>('SELECT * FROM products ORDER BY name');
  const lots = await all<LotRow>('SELECT id, product_id, quantity, price_cents, bought_by, bought_on, low_at, finished_on FROM pantry_lots ORDER BY bought_on, id');
  const listed = new Set((await all<{ product_id: number }>(`SELECT product_id FROM shopping_items WHERE status = 'aberto'`)).map((r) => r.product_id));

  const views = products.map((p): ProductView => {
    const mine = lots.filter((l) => l.product_id === p.id);
    const open = mine.filter((l) => l.finished_on === null);
    const active = open[0] ?? null;
    const finished = mine.filter((l) => l.finished_on !== null).sort((a, b) => b.finished_on!.localeCompare(a.finished_on!)).slice(0, AVG_OF);
    const durations = finished.map((l) => Math.max(1, daysBetween(l.bought_on, l.finished_on!)));
    const avg = durations.length ? Math.round(durations.reduce((s, d) => s + d, 0) / durations.length) : null;
    const expected = active && avg !== null ? addDays(active.bought_on, avg) : null;
    const priced = mine.filter((l) => l.price_cents !== null);
    return {
      id: p.id, name: p.name, unit: p.unit, category: p.category,
      status: !active ? 'comprar' : active.low_at ? 'acabando' : 'tem',
      onList: listed.has(p.id),
      onHand: open.reduce((s, l) => s + l.quantity, 0),
      activeLot: active && { id: active.id, quantity: active.quantity, boughtOn: active.bought_on, boughtBy: active.bought_by, priceCents: active.price_cents },
      avgDurationDays: avg,
      expectedEndDate: expected,
      daysLeft: expected ? daysBetween(now, expected) : null,
      lastPriceCents: priced.length ? priced[priced.length - 1]!.price_cents : null,
      spentCents: priced.reduce((s, l) => s + l.price_cents!, 0),
      spentThisMonthCents: priced.filter((l) => l.bought_on.startsWith(month)).reduce((s, l) => s + l.price_cents!, 0),
      purchases: mine.length,
    };
  });
  return { products: views, spentThisMonthCents: views.reduce((s, v) => s + v.spentThisMonthCents, 0) };
}

/** Lote em uso: o mais antigo que ainda não acabou. */
async function activeLot(productId: number): Promise<LotRow | undefined> {
  return await get<LotRow>(
    `SELECT id, product_id, quantity, price_cents, bought_by, bought_on, low_at, finished_on FROM pantry_lots
     WHERE product_id = ? AND finished_on IS NULL ORDER BY bought_on, id LIMIT 1`, productId);
}

const openLots = async (productId: number): Promise<number> =>
  (await get<{ n: number }>('SELECT count(*) AS n FROM pantry_lots WHERE product_id = ? AND finished_on IS NULL', productId))!.n;

/** Marca "acabando". Se era o último lote, o produto já entra na lista de compras. */
export async function markLow(productId: number, userId: number): Promise<{ addedToList: boolean }> {
  return await tx(async () => {
    const lot = await activeLot(productId);
    if (!lot) throw new AppError(409, 'no_stock', 'Não há estoque deste produto para marcar.');
    if (lot.low_at === null) await run('UPDATE pantry_lots SET low_at = ? WHERE id = ?', nowIso(), lot.id);
    const added = await openLots(productId) === 1 && (await addToList({ productId, quantity: await lastQuantity(productId), reason: 'acabando', createdBy: userId })) !== null;
    return { addedToList: added };
  });
}

/** Marca "acabou" (a duração do lote alimenta a previsão). Sem estoque restante, vai para a lista. */
export async function markFinished(productId: number, userId: number, on = today()): Promise<{ addedToList: boolean; durationDays: number }> {
  return await tx(async () => {
    const lot = await activeLot(productId);
    if (!lot) throw new AppError(409, 'no_stock', 'Não há estoque deste produto para marcar.');
    const date = on < lot.bought_on ? lot.bought_on : on;
    await run('UPDATE pantry_lots SET finished_on = ? WHERE id = ?', date, lot.id);
    const added = await openLots(productId) === 0 && (await addToList({ productId, quantity: await lastQuantity(productId), reason: 'acabou', createdBy: userId })) !== null;
    return { addedToList: added, durationDays: Math.max(1, daysBetween(lot.bought_on, date)) };
  });
}

/** Desfaz o último "acabou" (clique errado). */
export async function restoreLast(productId: number): Promise<void> {
  const last = await get<{ id: number }>(
    'SELECT id FROM pantry_lots WHERE product_id = ? AND finished_on IS NOT NULL ORDER BY finished_on DESC, id DESC LIMIT 1', productId);
  if (!last) throw new AppError(409, 'nothing_to_restore', 'Nada para desfazer.');
  await run('UPDATE pantry_lots SET finished_on = NULL WHERE id = ?', last.id);
}

export { lastQuantity };
