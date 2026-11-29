import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, nowIso, run, tx } from '../db.ts';
import { isRealDate, today } from '../dates.ts';
import {
  AppError, audit, idParam, parseBody, requireAuth, requirePasswordChanged, type Ctx, type Env,
} from '../http.ts';
import { balanceOf, vrOverview, ensureRecharges, type CardRow } from '../services/vr.ts';

export const vr = new Hono<Env>();
vr.use(requireAuth, requirePasswordChanged);

const cents = z.number().int().positive().max(100_000_000);
const date = z.string().refine(isRealDate, 'Data inválida (use AAAA-MM-DD).');
const day = z.number().int().min(1).max(31);

async function mustCard(id: number): Promise<CardRow> {
  const card = await get<CardRow>('SELECT * FROM vr_cards WHERE id = ?', id);
  if (!card) throw new AppError(404, 'not_found', 'Cartão não encontrado.');
  return card;
}

/** Só o dono do cartão (ou um administrador) mexe nele. */
async function ownCard(c: Ctx, id: number): Promise<CardRow> {
  const card = await mustCard(id);
  if (card.user_id !== c.get('user').id && c.get('user').role !== 'admin') {
    throw new AppError(403, 'forbidden', 'Esse cartão é de outro morador.');
  }
  return card;
}

// Todos enxergam saldo e projeção: o VR sustenta as compras da casa.
vr.get('/', async (c) => c.json(await vrOverview()));

vr.post('/cards', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    userId: z.number().int().positive().optional(),
    label: z.string().trim().min(1).max(40).default('VR'),
    rechargeDay: day,
    rechargeAmountCents: z.number().int().min(0).max(100_000_000),
    initialBalanceCents: z.number().int().min(0).max(100_000_000).default(0),
  }));
  const ownerId = body.userId ?? user.id;
  if (ownerId !== user.id && user.role !== 'admin') throw new AppError(403, 'forbidden', 'Você só cadastra o seu cartão.');
  if (!await get('SELECT 1 FROM users WHERE id = ? AND active = 1', ownerId)) throw new AppError(400, 'invalid_input', 'Morador inválido.');
  if (await get('SELECT 1 FROM vr_cards WHERE user_id = ?', ownerId)) throw new AppError(409, 'duplicate', 'Esse morador já tem um cartão.');

  const id = await tx(async () => {
    const { id } = await run(
      'INSERT INTO vr_cards (user_id, label, recharge_day, recharge_amount_cents, created_at) VALUES (?, ?, ?, ?, ?)',
      ownerId, body.label, body.rechargeDay, body.rechargeAmountCents, nowIso());
    if (body.initialBalanceCents > 0) {
      await run(`INSERT INTO vr_transactions (card_id, kind, amount_cents, occurred_on, note, created_by, created_at) VALUES (?, 'ajuste', ?, ?, 'Saldo inicial', ?, ?)`,
        id, body.initialBalanceCents, today(), user.id, nowIso());
    }
    return id;
  });
  await audit(user.id, 'vr.card.create', id, { ownerId, rechargeDay: body.rechargeDay, rechargeAmountCents: body.rechargeAmountCents });
  return c.json({ id }, 201);
});

vr.patch('/cards/:id', async (c) => {
  const card = await ownCard(c, idParam(c));
  const body = await parseBody(c, z.object({
    label: z.string().trim().min(1).max(40).optional(),
    rechargeDay: day.optional(),
    rechargeAmountCents: z.number().int().min(0).max(100_000_000).optional(),
  }));
  await run('UPDATE vr_cards SET label = ?, recharge_day = ?, recharge_amount_cents = ? WHERE id = ?',
    body.label ?? card.label, body.rechargeDay ?? card.recharge_day, body.rechargeAmountCents ?? card.recharge_amount_cents, card.id);
  await audit(c.get('user').id, 'vr.card.update', card.id, {
    ownerId: card.user_id, rechargeDay: body.rechargeDay ?? card.recharge_day, rechargeAmountCents: body.rechargeAmountCents ?? card.recharge_amount_cents,
  });
  return c.json({ ok: true });
});

vr.get('/cards/:id/transactions', async (c) => {
  const card = await mustCard(idParam(c));
  await ensureRecharges();
  const rows = await all<{ id: number; kind: string; amount_cents: number; occurred_on: string; note: string | null; auto: number; created_by: number; lot: number | null }>(
    `SELECT t.id, t.kind, t.amount_cents, t.occurred_on, t.note, t.auto, t.created_by,
            (SELECT id FROM pantry_lots WHERE vr_tx_id = t.id) AS lot
     FROM vr_transactions t WHERE t.card_id = ? ORDER BY t.occurred_on DESC, t.id DESC LIMIT 100`, card.id);
  return c.json({
    balanceCents: await balanceOf(card.id),
    transactions: rows.map((t) => ({
      id: t.id, kind: t.kind, amountCents: t.amount_cents, occurredOn: t.occurred_on, note: t.note,
      auto: t.auto === 1, createdBy: t.created_by, fromPurchase: t.lot !== null,
    })),
  });
});

vr.post('/cards/:id/transactions', async (c) => {
  const card = await ownCard(c, idParam(c));
  const body = await parseBody(c, z.object({
    kind: z.enum(['gasto', 'recarga', 'ajuste']),
    amountCents: z.number().int().min(-100_000_000).max(100_000_000).refine((n) => n !== 0, 'Informe um valor.'),
    occurredOn: date.default(() => today()),
    note: z.string().trim().max(120).nullable().optional(),
  }));
  if (body.kind !== 'ajuste' && body.amountCents < 0) throw new AppError(400, 'invalid_input', 'Informe o valor sem sinal.');
  const signed = body.kind === 'gasto' ? -body.amountCents : body.amountCents;
  try {
    const { id } = await run(
      `INSERT INTO vr_transactions (card_id, kind, amount_cents, occurred_on, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      card.id, body.kind, signed, body.occurredOn, body.note ?? null, c.get('user').id, nowIso());
    await audit(c.get('user').id, 'vr.tx.create', id, { kind: body.kind, amountCents: Math.abs(signed), ownerId: card.user_id });
    return c.json({ id }, 201);
  } catch (err) {
    if (err instanceof Error && /UNIQUE/.test(err.message)) throw new AppError(409, 'duplicate', 'Já existe uma recarga lançada neste dia.');
    throw err;
  }
});

vr.delete('/transactions/:id', async (c) => {
  const id = idParam(c);
  const tr = await get<{ card_id: number; auto: number; kind: string; amount_cents: number }>(
    'SELECT card_id, auto, kind, amount_cents FROM vr_transactions WHERE id = ?', id);
  if (!tr) throw new AppError(404, 'not_found', 'Lançamento não encontrado.');
  const card = await ownCard(c, tr.card_id);
  if (tr.auto === 1) throw new AppError(409, 'auto_recharge', 'Recargas automáticas não podem ser apagadas. Registre um ajuste se o valor foi outro.');
  await run('DELETE FROM vr_transactions WHERE id = ?', id);
  await audit(c.get('user').id, 'vr.tx.delete', id, { kind: tr.kind, amountCents: Math.abs(tr.amount_cents), ownerId: card.user_id });
  return c.body(null, 204);
});
