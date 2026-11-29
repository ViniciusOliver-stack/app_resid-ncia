import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, nowIso, run, tx } from '../db.ts';
import { addMonths, currentMonth, isRealDate, today } from '../dates.ts';
import {
  AppError, audit, idParam, parseBody, requireAuth, requirePasswordChanged, requireRole, uniqueViolation, type Env,
} from '../http.ts';
import { splitByWeights } from '../money.ts';
import { linkAttachment } from '../services/attachments.ts';
import {
  billStartMonth, billWeights, chargeForBill, checkTags, ensureMonth, recalcCharge, releaseCharge,
} from '../services/finance.ts';

export const bills = new Hono<Env>();
bills.use(requireAuth, requirePasswordChanged);

const CATEGORIES = ['aluguel', 'condominio', 'consumo', 'assinatura', 'outros'] as const;
const cents = z.number().int().positive().max(100_000_000);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido (use AAAA-MM).');
const date = z.string().refine(isRealDate, 'Data inválida (use AAAA-MM-DD).');
const tagIds = z.array(z.number().int().positive()).max(8);

const participants = z.array(z.object({ userId: z.number().int().positive(), weight: z.number().int().min(1).max(100) }))
  .min(1, 'Escolha quem divide a conta.');

type BillRow = {
  id: number; title: string; category: string; icon: string; amount_cents: number | null;
  due_day: number; active: number; created_by: number; created_at: string; starts_on: string | null;
};

async function billTags(billId: number) {
  return await all<{ id: number; name: string; color: string }>(
    'SELECT t.id, t.name, t.color FROM bill_tags bt JOIN tags t ON t.id = bt.tag_id WHERE bt.bill_id = ? ORDER BY t.name', billId);
}

const view = async (b: BillRow) => ({
  id: b.id, title: b.title, category: b.category, icon: b.icon, amountCents: b.amount_cents,
  dueDay: b.due_day, active: b.active === 1, startsOn: b.starts_on ?? b.created_at.slice(0, 10),
  tags: await billTags(b.id), participants: await billWeights(b.id),
});

const mustFind = async (id: number): Promise<BillRow> => {
  const bill = await get<BillRow>('SELECT * FROM recurring_bills WHERE id = ?', id);
  if (!bill) throw new AppError(404, 'not_found', 'Conta fixa não encontrada.');
  return bill;
};

async function setParticipants(billId: number, list: { userId: number; weight: number }[]): Promise<void> {
  if (new Set(list.map((p) => p.userId)).size !== list.length) {
    throw new AppError(400, 'invalid_input', 'Um morador aparece mais de uma vez.');
  }
  const active = new Set((await all<{ id: number }>('SELECT id FROM users WHERE active = 1')).map((u) => u.id));
  if (list.some((p) => !active.has(p.userId))) throw new AppError(400, 'invalid_input', 'Só moradores ativos podem dividir a conta.');
  await run('DELETE FROM recurring_bill_shares WHERE bill_id = ?', billId);
  for (const p of list) await run('INSERT INTO recurring_bill_shares (bill_id, user_id, weight) VALUES (?, ?, ?)', billId, p.userId, p.weight);
}

async function setTags(billId: number, ids: number[]): Promise<void> {
  await run('DELETE FROM bill_tags WHERE bill_id = ?', billId);
  for (const id of await checkTags(ids)) await run('INSERT INTO bill_tags (bill_id, tag_id) VALUES (?, ?)', billId, id);
}

bills.get('/', async (c) => c.json({
  bills: await Promise.all((await all<BillRow>('SELECT * FROM recurring_bills ORDER BY active DESC, due_day, title')).map(view)),
}));

bills.post('/', requireRole('admin'), async (c) => {
  const body = await parseBody(c, z.object({
    title: z.string().trim().min(1).max(60),
    category: z.enum(CATEGORIES),
    icon: z.string().trim().min(1).max(30).default('receipt'),
    amountCents: cents.nullable(), // null = valor muda todo mês
    dueDay: z.number().int().min(1).max(31),
    startsOn: date.default(() => today()),
    tagIds: tagIds.default([]),
    participants,
  }));
  try {
    const id = await tx(async () => {
      const { id } = await run(
        `INSERT INTO recurring_bills (title, category, icon, amount_cents, due_day, starts_on, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        body.title, body.category, body.icon, body.amountCents, body.dueDay, body.startsOn, c.get('user').id, nowIso());
      await setParticipants(id, body.participants);
      await setTags(id, body.tagIds);
      return id;
    });
    await audit(c.get('user').id, 'bill.create', id, { title: body.title, amountCents: body.amountCents, startsOn: body.startsOn });
    await ensureMonth(currentMonth());
    return c.json({ bill: await view(await mustFind(id)) }, 201);
  } catch (err) {
    throw uniqueViolation(err) ?? err;
  }
});

bills.patch('/:id', requireRole('admin'), async (c) => {
  const id = idParam(c);
  const body = await parseBody(c, z.object({
    title: z.string().trim().min(1).max(60).optional(),
    category: z.enum(CATEGORIES).optional(),
    icon: z.string().trim().min(1).max(30).optional(),
    amountCents: cents.nullable().optional(),
    dueDay: z.number().int().min(1).max(31).optional(),
    startsOn: date.optional(),
    active: z.boolean().optional(),
    tagIds: tagIds.optional(),
    participants: participants.optional(),
    // Obrigatório quando o valor ou a divisão mudam: a partir de que mês a mudança vale.
    effectiveFrom: z.enum(['current', 'next']).optional(),
  }));

  let released = 0;
  let touched = 0;
  let archivedBefore = 0;
  let keptPaid = 0;
  try {
    await tx(async () => {
      const b = await mustFind(id);
      const newAmount = body.amountCents === undefined ? b.amount_cents : body.amountCents;
      const oldWeights = await billWeights(id);
      const sameWeights = !body.participants
        || (body.participants.length === oldWeights.length
          && body.participants.every((p) => oldWeights.some((o) => o.userId === p.userId && o.weight === p.weight)));
      const moneyChanged = newAmount !== b.amount_cents || !sameWeights;

      if (moneyChanged && newAmount !== null && !body.effectiveFrom) {
        throw new AppError(400, 'effective_from_required', 'Diga se a mudança vale a partir do mês atual ou do seguinte.');
      }

      await run(
        `UPDATE recurring_bills SET title = ?, category = ?, icon = ?, amount_cents = ?, due_day = ?, starts_on = ?, active = ? WHERE id = ?`,
        body.title ?? b.title, body.category ?? b.category, body.icon ?? b.icon, newAmount, body.dueDay ?? b.due_day,
        body.startsOn ?? b.starts_on ?? b.created_at.slice(0, 10), body.active === undefined ? b.active : Number(body.active), id);
      if (body.participants) await setParticipants(id, body.participants);
      if (body.tagIds) await setTags(id, body.tagIds);

      // Empurrou o início da conta para a frente (ex.: criou em novembro por engano e acertou para dezembro)?
      // As cobranças de meses anteriores ao novo início, que ninguém pagou, saem da lista (ficam arquivadas).
      // As que já têm pagamento não são mexidas sozinhas: dinheiro pago só some por decisão da pessoa.
      if (body.startsOn) {
        const start = billStartMonth(await mustFind(id));
        const before = await all<{ id: number; paid: number }>(
          `SELECT c.id, (SELECT count(*) FROM payment_allocations a WHERE a.charge_id = c.id) AS paid
           FROM charges c WHERE c.recurring_id = ? AND c.competence < ? AND c.archived_at IS NULL`, id, start);
        for (const ch of before) {
          if (ch.paid > 0) { keptPaid++; continue; }
          await run('UPDATE charges SET archived_at = ? WHERE id = ?', nowIso(), ch.id);
          archivedBefore++;
        }
      }

      if (moneyChanged && newAmount !== null && body.effectiveFrom) {
        const from = body.effectiveFrom === 'current' ? currentMonth() : addMonths(currentMonth(), 1);
        const active = new Set((await all<{ id: number }>('SELECT id FROM users WHERE active = 1')).map((u) => u.id));
        const weights = (await billWeights(id)).filter((w) => active.has(w.userId));
        if (weights.length === 0) throw new AppError(409, 'no_participants', 'A conta precisa de pelo menos um morador ativo.');
        const existing = await all<{ id: number }>(
          `SELECT id FROM charges WHERE recurring_id = ? AND competence >= ? AND archived_at IS NULL`, id, from);
        for (const ch of existing) {
          released += await releaseCharge(ch.id); // o que já foi pago vira crédito de quem pagou
          await recalcCharge(ch.id, newAmount, splitByWeights(newAmount, weights));
          touched++;
        }
      }
    });
  } catch (err) {
    throw uniqueViolation(err) ?? err;
  }
  const after = await mustFind(id);
  await audit(c.get('user').id, 'bill.update', id, {
    title: after.title, amountCents: after.amount_cents, effectiveFrom: body.effectiveFrom ?? null, releasedCents: released, charges: touched,
  });
  return c.json({ bill: await view(after), releasedCents: released, updatedCharges: touched, archivedCharges: archivedBefore, keptPaidCharges: keptPaid });
});

/** Informa o valor do mês de uma conta variável (luz, água, gás). */
bills.post('/:id/charge', requireRole('admin'), async (c) => {
  const bill = await mustFind(idParam(c));
  const body = await parseBody(c, z.object({ month, amountCents: cents, attachmentId: z.number().int().positive().nullable().optional() }));
  if (bill.amount_cents !== null) throw new AppError(409, 'fixed_amount', 'Essa conta tem valor fixo e é gerada sozinha.');
  if (body.month < billStartMonth(bill)) throw new AppError(400, 'before_start', 'Esse mês é anterior ao início da conta.');
  if (await get('SELECT 1 FROM charges WHERE recurring_id = ? AND competence = ?', bill.id, body.month)) {
    throw new AppError(409, 'duplicate', 'Essa conta já tem cobrança neste mês.');
  }
  try {
    const id = await tx(async () => {
      const created = await chargeForBill(bill, body.month, body.amountCents, c.get('user').id);
      if (body.attachmentId) await linkAttachment('charges', created, body.attachmentId, c.get('user').id);
      return created;
    });
    await audit(c.get('user').id, 'bill.month', id, { title: bill.title, month: body.month, amountCents: body.amountCents });
    return c.json({ chargeId: id }, 201);
  } catch (err) {
    throw uniqueViolation(err) ?? err;
  }
});
