import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, nowIso, run, tx } from '../db.ts';
import { isRealDate, today } from '../dates.ts';
import {
  AppError, audit, idParam, parseBody, parseOptionalBody, requireAuth, requirePasswordChanged, uniqueViolation, type Ctx, type Env,
} from '../http.ts';
import { scanLimit } from '../services/gemini.ts';
import { bestProduct, readReceipt, receiptReadingEnabled } from '../services/receipt.ts';
import { activeUserIds, notify } from '../services/notify.ts';
import {
  UNITS, addToList, findOrCreateProduct, lastQuantity, markFinished, markLow, mustProduct, pantryOverview, recordPurchase, restoreLast,
} from '../services/pantry.ts';

export const pantry = new Hono<Env>();
pantry.use(requireAuth, requirePasswordChanged);

const qty = z.number().positive().max(100_000);
const cents = z.number().int().positive().max(100_000_000);
const date = z.string().refine(isRealDate, 'Data inválida (use AAAA-MM-DD).');
const unit = z.enum(UNITS);
const name = z.string().trim().min(1).max(60);

/** O produto vem por id ou por nome; nome novo cria o produto. */
const productRef = z.object({
  productId: z.number().int().positive().optional(),
  name: name.optional(),
  unit: unit.optional(),
  category: z.string().trim().min(1).max(30).optional(),
}).refine((v) => v.productId !== undefined || v.name !== undefined, 'Informe o produto.');

async function resolveProduct(ref: z.infer<typeof productRef>): Promise<number> {
  if (ref.productId !== undefined) return (await mustProduct(ref.productId)).id;
  return await findOrCreateProduct(ref.name!, ref.unit, ref.category);
}

async function cardForSpending(c: Ctx, cardId: number | null | undefined): Promise<number | null> {
  if (!cardId) return null;
  const card = await get<{ user_id: number }>('SELECT user_id FROM vr_cards WHERE id = ?', cardId);
  if (!card) throw new AppError(404, 'not_found', 'Cartão não encontrado.');
  if (card.user_id !== c.get('user').id && c.get('user').role !== 'admin') {
    throw new AppError(403, 'forbidden', 'Você só gasta o VR do seu próprio cartão.');
  }
  return cardId;
}

/** Avisa o morador a quem um item da lista foi atribuído (se não foi ele mesmo quem atribuiu). */
async function tellAssignee(itemId: number, product: string, assigneeId: number | null, actorId: number, actorName: string): Promise<void> {
  if (!assigneeId || assigneeId === actorId) return;
  await notify([assigneeId], {
    kind: 'lista', link: 'list', dedupeKey: `assigned:${itemId}:${assigneeId}`,
    title: `${actorName} passou ${product} para você`, body: 'Está na lista de compras.',
  });
}

/** Avisa os outros moradores que algo acabou e já entrou na lista. Uma vez por produto e dia. */
async function tellHouse(productId: number, event: string, title: string, body: string, actorId: number): Promise<void> {
  await notify(await activeUserIds(actorId), { kind: 'despensa', link: 'list', title, body, dedupeKey: `pantry-${event}:${productId}:${today()}` });
}

// ───────────── Despensa

pantry.get('/', async (c) => c.json({ ...(await pantryOverview()), units: UNITS, scanEnabled: receiptReadingEnabled() }));

// ───────────── Nota de mercado por foto

const MAX_PHOTOS = 4;
const MAX_PHOTO_BASE64 = 1_400_000; // ~1 MB por foto; o app reduz a imagem antes de enviar

/** Lê as fotos da nota e SUGERE os itens. Não grava nada: quem confere e salva é a pessoa (POST /receipt). */
pantry.post('/scan', async (c) => {
  if (!receiptReadingEnabled()) throw new AppError(503, 'scan_disabled', 'A leitura por foto não está configurada neste servidor.');
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    images: z.array(z.object({
      mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/xml']),
      data: z.string().min(40).max(MAX_PHOTO_BASE64).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Imagem inválida.'),
    })).min(1).max(MAX_PHOTOS),
  }));
  // Protege a cota gratuita do Google: poucas notas por hora por pessoa.
  await scanLimit(user.id);

  const read = await readReceipt(body.images);
  const products = await all<{ id: number; name: string }>('SELECT id, name FROM products');
  const items = read.items.map((it) => {
    const match = bestProduct(it.name, products);
    return { ...it, productId: match?.id ?? null, productName: match?.name ?? null };
  });
  await audit(user.id, 'pantry.scan', null, { photos: body.images.length, items: items.length, totalCents: read.totalCents });
  return c.json({ store: read.store, date: read.date, totalCents: read.totalCents, items });
});

/** Grava a nota já conferida: cada linha vira lote na despensa (e, pago com VR, gasto no cartão). Tudo ou nada. */
pantry.post('/receipt', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    store: z.string().trim().max(60).nullable().optional(),
    boughtOn: date.default(() => today()),
    vrCardId: z.number().int().positive().nullable().optional(),
    items: z.array(z.object({
      quantity: qty,
      priceCents: cents.nullable().optional(),
    }).and(productRef)).min(1).max(200),
  }));
  const vrCardId = await cardForSpending(c, body.vrCardId);
  if (vrCardId && body.items.some((i) => !i.priceCents)) {
    throw new AppError(400, 'invalid_input', 'Para descontar do VR, todos os itens precisam de valor.');
  }

  const result = await tx(async () => {
    let totalCents = 0;
    let created = 0;
    for (const entry of body.items) {
      const existing = entry.productId === undefined
        ? await get('SELECT 1 FROM products WHERE name = ?', entry.name!.trim().replace(/\s+/g, ' '))
        : true;
      const productId = await resolveProduct(entry);
      if (!existing) created++;
      const out = await recordPurchase({
        productId, quantity: entry.quantity, priceCents: entry.priceCents ?? null, store: body.store, vrCardId,
        boughtBy: user.id, boughtOn: body.boughtOn, actorId: user.id,
      });
      await run(`UPDATE shopping_items SET status = 'comprado', lot_id = ?, closed_at = ? WHERE product_id = ? AND status = 'aberto'`, out.lotId, nowIso(), productId);
      totalCents += entry.priceCents ?? 0;
    }
    return { totalCents, created };
  });
  await audit(user.id, 'pantry.receipt', null, {
    count: body.items.length, newProducts: result.created, totalCents: result.totalCents, store: body.store ?? null, vr: vrCardId !== null,
  });
  return c.json({ count: body.items.length, totalCents: result.totalCents, newProducts: result.created }, 201);
});

/** Entrada direta de estoque, sem passar pela lista ("já tenho", ou compra avulsa). */
pantry.post('/stock', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    quantity: qty,
    priceCents: cents.nullable().optional(),
    store: z.string().trim().max(60).nullable().optional(),
    vrCardId: z.number().int().positive().nullable().optional(),
    boughtOn: date.default(() => today()),
  }).and(productRef));
  const vrCardId = await cardForSpending(c, body.vrCardId);
  const result = await tx(async () => {
    const productId = await resolveProduct(body);
    const out = await recordPurchase({
      productId, quantity: body.quantity, priceCents: body.priceCents ?? null, store: body.store, vrCardId,
      boughtBy: user.id, boughtOn: body.boughtOn, actorId: user.id,
    });
    // Comprou o que estava na lista? Então ela se resolve sozinha.
    await run(`UPDATE shopping_items SET status = 'comprado', lot_id = ?, closed_at = ? WHERE product_id = ? AND status = 'aberto'`, out.lotId, nowIso(), productId);
    return { productId, ...out };
  });
  await audit(user.id, 'pantry.stock', result.productId, {
    product: (await mustProduct(result.productId)).name, quantity: body.quantity, priceCents: body.priceCents ?? null, vr: vrCardId !== null,
  });
  return c.json(result, 201);
});

pantry.patch('/products/:id', async (c) => {
  const id = idParam(c);
  const product = await mustProduct(id);
  const body = await parseBody(c, z.object({ name: name.optional(), unit: unit.optional(), category: z.string().trim().min(1).max(30).optional() }));
  try {
    await run('UPDATE products SET name = ?, unit = ?, category = ? WHERE id = ?', body.name ?? product.name, body.unit ?? product.unit, body.category ?? product.category, id);
  } catch (err) {
    throw uniqueViolation(err) ?? err;
  }
  return c.json({ ok: true });
});

pantry.post('/products/:id/low', async (c) => {
  const id = idParam(c);
  const user = c.get('user');
  const result = await markLow(id, user.id);
  const name = (await mustProduct(id)).name;
  await audit(user.id, 'pantry.low', id, { product: name, addedToList: result.addedToList });
  if (result.addedToList) await tellHouse(id, 'acabando', `${name} está acabando`, `${user.display_name} marcou. Já está na lista de compras.`, user.id);
  return c.json(result);
});

pantry.post('/products/:id/finished', async (c) => {
  const id = idParam(c);
  const body = await parseOptionalBody(c, z.object({ on: date.optional() }));
  const user = c.get('user');
  const result = await markFinished(id, user.id, body.on);
  const name = (await mustProduct(id)).name;
  await audit(user.id, 'pantry.finished', id, { product: name, durationDays: result.durationDays, addedToList: result.addedToList });
  if (result.addedToList) await tellHouse(id, 'acabou', `${name} acabou`, `${user.display_name} marcou. Já está na lista de compras.`, user.id);
  return c.json(result);
});

pantry.post('/products/:id/restore', async (c) => {
  const id = idParam(c);
  await restoreLast(id);
  await audit(c.get('user').id, 'pantry.restore', id, { product: (await mustProduct(id)).name });
  return c.json({ ok: true });
});

pantry.post('/products/:id/list', async (c) => {
  const id = idParam(c);
  const product = await mustProduct(id);
  const added = await addToList({ productId: id, quantity: await lastQuantity(id), createdBy: c.get('user').id });
  if (added === null) throw new AppError(409, 'duplicate', `${product.name} já está na lista.`);
  await audit(c.get('user').id, 'shopping.add', added, { product: product.name });
  return c.json({ id: added }, 201);
});

// ───────────── Lista de compras

type ItemRow = {
  id: number; product_id: number; quantity: number; note: string | null; assignee_id: number | null; status: string;
  reason: string | null; created_by: number; created_at: string; closed_at: string | null; name: string; unit: string;
};

const itemView = (r: ItemRow) => ({
  id: r.id, productId: r.product_id, name: r.name, unit: r.unit, quantity: r.quantity, note: r.note, assigneeId: r.assignee_id,
  status: r.status, reason: r.reason, createdBy: r.created_by, createdAt: r.created_at, closedAt: r.closed_at,
});

const ITEM_SELECT = `SELECT s.*, p.name, p.unit FROM shopping_items s JOIN products p ON p.id = s.product_id`;

pantry.get('/shopping', async (c) => {
  const open = await all<ItemRow>(`${ITEM_SELECT} WHERE s.status = 'aberto' ORDER BY p.name`);
  const bought = await all<ItemRow>(`${ITEM_SELECT} WHERE s.status = 'comprado' ORDER BY s.closed_at DESC LIMIT 20`);
  return c.json({ open: open.map(itemView), bought: bought.map(itemView) });
});

pantry.post('/shopping', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    quantity: qty.default(1),
    note: z.string().trim().max(120).nullable().optional(),
    assigneeId: z.number().int().positive().nullable().optional(),
  }).and(productRef));
  if (body.assigneeId && !await get('SELECT 1 FROM users WHERE id = ? AND active = 1', body.assigneeId)) {
    throw new AppError(400, 'invalid_input', 'Morador inválido.');
  }
  const productId = await resolveProduct(body);
  const id = await addToList({ productId, quantity: body.quantity, note: body.note, assigneeId: body.assigneeId, createdBy: user.id });
  if (id === null) throw new AppError(409, 'duplicate', `${(await mustProduct(productId)).name} já está na lista.`);
  await audit(user.id, 'shopping.add', id, { product: (await mustProduct(productId)).name, quantity: body.quantity });
  await tellAssignee(id, (await mustProduct(productId)).name, body.assigneeId ?? null, user.id, user.display_name);
  return c.json({ id }, 201);
});

async function openItem(id: number): Promise<ItemRow> {
  const item = await get<ItemRow>(`${ITEM_SELECT} WHERE s.id = ?`, id);
  if (!item) throw new AppError(404, 'not_found', 'Item não encontrado.');
  if (item.status !== 'aberto') throw new AppError(409, 'closed', 'Esse item já foi comprado ou removido.');
  return item;
}

pantry.patch('/shopping/:id', async (c) => {
  const item = await openItem(idParam(c));
  const body = await parseBody(c, z.object({
    quantity: qty.optional(),
    note: z.string().trim().max(120).nullable().optional(),
    assigneeId: z.number().int().positive().nullable().optional(),
  }));
  await run('UPDATE shopping_items SET quantity = ?, note = ?, assignee_id = ? WHERE id = ?',
    body.quantity ?? item.quantity, body.note === undefined ? item.note : body.note,
    body.assigneeId === undefined ? item.assignee_id : body.assigneeId, item.id);
  if (body.assigneeId !== undefined && body.assigneeId !== item.assignee_id) {
    await audit(c.get('user').id, 'shopping.assign', item.id, { product: item.name, assigneeId: body.assigneeId });
    await tellAssignee(item.id, item.name, body.assigneeId, c.get('user').id, c.get('user').display_name);
  }
  return c.json({ ok: true });
});

pantry.delete('/shopping/:id', async (c) => {
  const item = await openItem(idParam(c));
  await run(`UPDATE shopping_items SET status = 'cancelado', closed_at = ? WHERE id = ?`, nowIso(), item.id);
  await audit(c.get('user').id, 'shopping.remove', item.id, { product: item.name });
  return c.body(null, 204);
});

/** Fecha uma ida ao mercado: cada item vira lote na despensa e, pago com VR, gasto no cartão. */
pantry.post('/shopping/checkout', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    items: z.array(z.object({ itemId: z.number().int().positive(), priceCents: cents.nullable().optional(), quantity: qty.optional() })).min(1).max(100),
    store: z.string().trim().max(60).nullable().optional(),
    vrCardId: z.number().int().positive().nullable().optional(),
    boughtOn: date.default(() => today()),
  }));
  const vrCardId = await cardForSpending(c, body.vrCardId);
  if (new Set(body.items.map((i) => i.itemId)).size !== body.items.length) throw new AppError(400, 'invalid_input', 'Item repetido.');

  const total = await tx(async () => {
    let sum = 0;
    for (const entry of body.items) {
      const item = await openItem(entry.itemId);
      const price = entry.priceCents ?? null;
      const out = await recordPurchase({
        productId: item.product_id, quantity: entry.quantity ?? item.quantity, priceCents: price, store: body.store, vrCardId,
        boughtBy: user.id, boughtOn: body.boughtOn, actorId: user.id,
      });
      await run(`UPDATE shopping_items SET status = 'comprado', lot_id = ?, closed_at = ? WHERE id = ?`, out.lotId, nowIso(), item.id);
      sum += price ?? 0;
    }
    return sum;
  });
  await audit(user.id, 'shopping.checkout', null, { count: body.items.length, totalCents: total, store: body.store ?? null, vr: vrCardId !== null });
  return c.json({ count: body.items.length, totalCents: total });
});
