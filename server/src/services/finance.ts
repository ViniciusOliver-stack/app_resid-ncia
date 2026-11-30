import { all, get, nowIso, run, tx } from '../db.ts';
import { addMonths, currentMonth, dueDateFor, today } from '../dates.ts';
import { AppError } from '../http.ts';
import { splitByWeights } from '../money.ts';

export type Share = { userId: number; amountCents: number };

type ChargeRow = {
  id: number;
  kind: 'fixa' | 'compra';
  recurring_id: number | null;
  competence: string | null;
  title: string;
  description: string | null;
  icon: string;
  total_cents: number;
  store_id: number | null;
  store_name: string | null;
  due_date: string | null;
  archived_at: string | null;
  created_by: number;
  created_at: string;
  attachment_id: number | null;
  payee_id: number | null;
};

const CHARGE_SELECT = `
  SELECT c.*, s.name AS store_name FROM charges c LEFT JOIN stores s ON s.id = c.store_id`;

// ───────────── Cadastros únicos

export async function storeId(name: string | null | undefined): Promise<number | null> {
  const clean = name?.trim();
  if (!clean) return null;
  await run('INSERT OR IGNORE INTO stores (name) VALUES (?)', clean);
  return (await get<{ id: number }>('SELECT id FROM stores WHERE name = ?', clean))!.id;
}

// ───────────── Leitura de uma cobrança

export type ChargeShareView = { userId: number; amountCents: number; paidCents: number; remainingCents: number };

export type TagView = { id: number; name: string; color: string };

export type ChargeView = {
  id: number;
  kind: 'fixa' | 'compra';
  recurringId: number | null;
  competence: string | null;
  title: string;
  description: string | null;
  icon: string;
  totalCents: number;
  paidCents: number;
  store: string | null;
  dueDate: string | null;
  status: 'paga' | 'pendente' | 'vencida';
  archived: boolean;
  createdBy: number;
  attachmentId: number | null;
  /** Morador que recebe as partes dos outros (quem adiantou a compra). null = ninguém entre os moradores. */
  payeeId: number | null;
  tags: TagView[];
  shares: ChargeShareView[];
};

export async function viewCharges(rows: ChargeRow[]): Promise<ChargeView[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const marks = ids.map(() => '?').join(',');
  const shares = await all<{ charge_id: number; user_id: number; amount_cents: number }>(
    `SELECT charge_id, user_id, amount_cents FROM charge_shares WHERE charge_id IN (${marks}) ORDER BY user_id`, ...ids);
  const paid = await all<{ charge_id: number; beneficiary_id: number; paid: number }>(
    `SELECT charge_id, beneficiary_id, sum(amount_cents) AS paid FROM payment_allocations
     WHERE charge_id IN (${marks}) GROUP BY charge_id, beneficiary_id`, ...ids);
  const paidBy = new Map(paid.map((p) => [`${p.charge_id}:${p.beneficiary_id}`, p.paid]));
  const tagRows = await all<{ charge_id: number; id: number; name: string; color: string }>(
    `SELECT ct.charge_id, t.id, t.name, t.color FROM charge_tags ct JOIN tags t ON t.id = ct.tag_id
     WHERE ct.charge_id IN (${marks}) ORDER BY t.name`, ...ids);
  const now = today();

  return rows.map((r) => {
    const own = shares.filter((s) => s.charge_id === r.id).map((s): ChargeShareView => {
      const paidCents = paidBy.get(`${r.id}:${s.user_id}`) ?? 0;
      return { userId: s.user_id, amountCents: s.amount_cents, paidCents, remainingCents: s.amount_cents - paidCents };
    });
    const paidCents = own.reduce((sum, s) => sum + s.paidCents, 0);
    const settled = paidCents >= r.total_cents;
    return {
      id: r.id, kind: r.kind, recurringId: r.recurring_id, competence: r.competence, title: r.title,
      description: r.description, icon: r.icon, totalCents: r.total_cents, paidCents, store: r.store_name,
      dueDate: r.due_date, archived: r.archived_at !== null, createdBy: r.created_by, attachmentId: r.attachment_id, payeeId: r.payee_id, shares: own,
      tags: tagRows.filter((t) => t.charge_id === r.id).map((t) => ({ id: t.id, name: t.name, color: t.color })),
      status: settled ? 'paga' : r.due_date && r.due_date < now ? 'vencida' : 'pendente',
    };
  });
}

export async function findCharge(id: number): Promise<ChargeRow> {
  const row = await get<ChargeRow>(`${CHARGE_SELECT} WHERE c.id = ?`, id);
  if (!row) throw new AppError(404, 'not_found', 'Cobrança não encontrada.');
  return row;
}

export const listCharges = async (where: string, ...params: (string | number)[]): Promise<ChargeView[]> =>
  await viewCharges(await all<ChargeRow>(`${CHARGE_SELECT} WHERE ${where} ORDER BY c.due_date IS NULL, c.due_date, c.id`, ...params));

export const hasAllocations = async (chargeId: number): Promise<boolean> =>
  (await get('SELECT 1 FROM payment_allocations WHERE charge_id = ?', chargeId)) !== undefined;

// ───────────── Tags

export async function checkTags(tagIds: number[]): Promise<number[]> {
  const unique = [...new Set(tagIds)];
  if (unique.length === 0) return unique;
  const found = await all<{ id: number }>(`SELECT id FROM tags WHERE id IN (${unique.map(() => '?').join(',')})`, ...unique);
  if (found.length !== unique.length) throw new AppError(400, 'invalid_input', 'Tag inexistente.');
  return unique;
}

export async function setChargeTags(chargeId: number, tagIds: number[]): Promise<void> {
  await run('DELETE FROM charge_tags WHERE charge_id = ?', chargeId);
  for (const id of await checkTags(tagIds)) await run('INSERT INTO charge_tags (charge_id, tag_id) VALUES (?, ?)', chargeId, id);
}

export const billTagIds = async (billId: number): Promise<number[]> =>
  (await all<{ tag_id: number }>('SELECT tag_id FROM bill_tags WHERE bill_id = ?', billId)).map((r) => r.tag_id);

// ───────────── Divisão

/** Quem recebe precisa ser um morador ativo. */
export async function checkPayee(payeeId: number | null | undefined): Promise<void> {
  if (!payeeId) return;
  if (!(await get('SELECT 1 FROM users WHERE id = ? AND active = 1', payeeId))) {
    throw new AppError(400, 'invalid_input', 'Quem recebe precisa ser um morador ativo.');
  }
}

export async function validateShares(totalCents: number, shares: Share[]): Promise<void> {
  if (shares.length === 0) throw new AppError(400, 'invalid_input', 'Escolha pelo menos um morador para dividir.');
  if (new Set(shares.map((s) => s.userId)).size !== shares.length) {
    throw new AppError(400, 'invalid_input', 'Um morador aparece mais de uma vez na divisão.');
  }
  const sum = shares.reduce((s, x) => s + x.amountCents, 0);
  if (sum !== totalCents) {
    throw new AppError(400, 'shares_mismatch', 'A soma das partes precisa ser igual ao valor total.');
  }
  const active = (await all<{ id: number }>('SELECT id FROM users WHERE active = 1')).map((u) => u.id);
  if (shares.some((s) => !active.includes(s.userId))) {
    throw new AppError(400, 'invalid_input', 'Só moradores ativos podem entrar na divisão.');
  }
}

export function equalShares(totalCents: number, userIds: number[]): Share[] {
  return splitByWeights(totalCents, userIds.map((userId) => ({ userId, weight: 1 })));
}

// ───────────── Criar cobrança

export type NewCharge = {
  kind: 'fixa' | 'compra';
  recurringId?: number;
  competence?: string;
  title: string;
  description?: string | null;
  icon: string;
  totalCents: number;
  store?: string | null;
  dueDate?: string | null;
  createdBy: number;
  payeeId?: number | null;
  shares: Share[];
  tagIds?: number[];
};

export async function createCharge(input: NewCharge): Promise<number> {
  await validateShares(input.totalCents, input.shares);
  return await tx(async () => {
    const { id } = await run(
      `INSERT INTO charges (kind, recurring_id, competence, title, description, icon, total_cents, store_id, due_date, created_by, created_at, payee_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.kind, input.recurringId ?? null, input.competence ?? null, input.title, input.description ?? null,
      input.icon, input.totalCents, await storeId(input.store), input.dueDate ?? null, input.createdBy, nowIso(),
      input.payeeId ?? null,
    );
    for (const s of input.shares) {
      await run('INSERT INTO charge_shares (charge_id, user_id, amount_cents) VALUES (?, ?, ?)', id, s.userId, s.amountCents);
    }
    await setChargeTags(id, input.tagIds ?? []);
    // O crédito abate sozinho as contas fixas de um mês novo. Em compras ele só é usado quando
    // o morador escolhe ("Pagar minha parte" → "Usar meu crédito"), para ele manter o controle.
    if (input.kind === 'fixa') for (const s of input.shares) await applyCredit(s.userId, id);
    return id;
  });
}

// ───────────── Pagamentos e crédito

/** Quanto do dinheiro de cada pagamento ainda não foi alocado a nenhuma cobrança. */
export async function leftovers(payerId: number): Promise<{ id: number; paidOn: string; leftover: number }[]> {
  return (await all<{ id: number; paid_at: string; leftover: number }>(
    `SELECT p.id, p.paid_at, p.amount_cents - coalesce((SELECT sum(a.amount_cents) FROM payment_allocations a WHERE a.payment_id = p.id), 0) AS leftover
     FROM payments p WHERE p.payer_id = ? ORDER BY p.paid_at, p.id`, payerId))
    .filter((p) => p.leftover > 0)
    .map((p) => ({ id: p.id, paidOn: p.paid_at, leftover: p.leftover }));
}

export const creditOf = async (userId: number): Promise<number> => (await leftovers(userId)).reduce((s, p) => s + p.leftover, 0);

export const remainingOfShare = async (chargeId: number, userId: number): Promise<number> => {
  const row = await get<{ amount: number; paid: number }>(
    `SELECT s.amount_cents AS amount,
            coalesce((SELECT sum(a.amount_cents) FROM payment_allocations a WHERE a.charge_id = s.charge_id AND a.beneficiary_id = s.user_id), 0) AS paid
     FROM charge_shares s WHERE s.charge_id = ? AND s.user_id = ?`, chargeId, userId);
  return row ? row.amount - row.paid : 0;
};

async function allocate(paymentId: number, chargeId: number, beneficiaryId: number, amountCents: number, auto: boolean): Promise<void> {
  await run(
    `INSERT INTO payment_allocations (payment_id, charge_id, beneficiary_id, amount_cents, auto, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (payment_id, charge_id, beneficiary_id) DO UPDATE SET amount_cents = amount_cents + excluded.amount_cents`,
    paymentId, chargeId, beneficiaryId, amountCents, auto ? 1 : 0, nowIso());
}

/** Usa o crédito do morador (do mais antigo ao mais novo) para abater a parte dele em uma cobrança. */
export async function applyCredit(userId: number, chargeId: number, limit = Infinity, auto = true): Promise<number> {
  let need = Math.min(await remainingOfShare(chargeId, userId), limit);
  let applied = 0;
  for (const p of await leftovers(userId)) {
    if (need <= 0) break;
    const take = Math.min(need, p.leftover);
    await allocate(p.id, chargeId, userId, take, auto);
    need -= take;
    applied += take;
  }
  return applied;
}

/** Partes em aberto do morador, da conta que vence primeiro para a última. */
export async function openSharesOf(userId: number): Promise<{ chargeId: number; remaining: number }[]> {
  const rows = await all<{ charge_id: number }>(
    `SELECT c.id AS charge_id FROM charge_shares s JOIN charges c ON c.id = s.charge_id
     WHERE s.user_id = ? AND c.archived_at IS NULL ORDER BY c.due_date IS NULL, c.due_date, c.id`, userId);
  const withRemaining = await Promise.all(rows.map(async (r) => ({ chargeId: r.charge_id, remaining: await remainingOfShare(r.charge_id, userId) })));
  return withRemaining.filter((r) => r.remaining > 0);
}

/** Paga partes do próprio morador com o crédito guardado, sem dinheiro novo. */
export async function useCredit(userId: number, items: { chargeId: number; amountCents: number }[]): Promise<{ usedCents: number; titles: string[] }> {
  return await tx(async () => {
    const wanted = items.reduce((sum, i) => sum + i.amountCents, 0);
    if (wanted > await creditOf(userId)) throw new AppError(400, 'over_credit', 'O valor passa do seu crédito disponível.');
    const titles: string[] = [];
    for (const item of items) {
      const charge = await findCharge(item.chargeId);
      if (charge.archived_at) throw new AppError(409, 'archived', `"${charge.title}" está arquivada.`);
      if (await get('SELECT 1 FROM charge_shares WHERE charge_id = ? AND user_id = ?', item.chargeId, userId) === undefined) {
        throw new AppError(400, 'not_in_charge', `Você não participa de "${charge.title}".`);
      }
      if (item.amountCents > await remainingOfShare(item.chargeId, userId)) {
        throw new AppError(400, 'over_remaining', `O valor passa do que falta em "${charge.title}".`);
      }
      await applyCredit(userId, item.chargeId, item.amountCents, false);
      titles.push(charge.title);
    }
    return { usedCents: wanted, titles };
  });
}

/** Desfaz todos os abatimentos de uma cobrança. O dinheiro volta a ser crédito de quem pagou. */
export async function releaseCharge(chargeId: number): Promise<number> {
  const paid = (await get<{ n: number }>('SELECT coalesce(sum(amount_cents), 0) AS n FROM payment_allocations WHERE charge_id = ?', chargeId))!.n;
  await run('DELETE FROM payment_allocations WHERE charge_id = ?', chargeId);
  return paid;
}

/** Troca valor e divisão de uma cobrança. Chame releaseCharge antes: o que estava pago vira crédito. */
export async function recalcCharge(chargeId: number, totalCents: number, shares: Share[]): Promise<void> {
  await validateShares(totalCents, shares);
  await run('DELETE FROM charge_shares WHERE charge_id = ?', chargeId);
  for (const s of shares) await run('INSERT INTO charge_shares (charge_id, user_id, amount_cents) VALUES (?, ?, ?)', chargeId, s.userId, s.amountCents);
  await run('UPDATE charges SET total_cents = ? WHERE id = ?', totalCents, chargeId);
}

export type PaymentInput = {
  payerId: number;
  amountCents: number;
  method: string;
  paidAt: string;
  note?: string | null;
  createdBy: number;
  /** auto: abate das contas em aberto do pagante; manual: só nas escolhidas; credit: tudo vira crédito. */
  mode: 'auto' | 'manual' | 'credit';
  allocations: { chargeId: number; beneficiaryId: number; amountCents: number }[];
};

export async function registerPayment(input: PaymentInput): Promise<{ id: number; creditCents: number }> {
  return await tx(async () => {
    const { id } = await run(
      `INSERT INTO payments (payer_id, amount_cents, method, paid_at, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      input.payerId, input.amountCents, input.method, input.paidAt, input.note ?? null, input.createdBy, nowIso());

    let left = input.amountCents;
    if (input.mode === 'manual') {
      for (const a of input.allocations) {
        const charge = await findCharge(a.chargeId);
        if (charge.archived_at) throw new AppError(409, 'archived', `"${charge.title}" está arquivada.`);
        const remaining = await remainingOfShare(a.chargeId, a.beneficiaryId);
        if (remaining === 0 && await get('SELECT 1 FROM charge_shares WHERE charge_id = ? AND user_id = ?', a.chargeId, a.beneficiaryId) === undefined) {
          throw new AppError(400, 'not_in_charge', `Essa pessoa não participa de "${charge.title}".`);
        }
        if (a.amountCents > remaining) {
          throw new AppError(400, 'over_remaining', `O valor passa do que falta em "${charge.title}".`);
        }
        if (a.amountCents > left) throw new AppError(400, 'over_payment', 'As partes somam mais que o valor pago.');
        await allocate(id, a.chargeId, a.beneficiaryId, a.amountCents, false);
        left -= a.amountCents;
      }
    } else if (input.mode === 'auto') {
      for (const open of await openSharesOf(input.payerId)) {
        if (left <= 0) break;
        const take = Math.min(left, open.remaining);
        await allocate(id, open.chargeId, input.payerId, take, false);
        left -= take;
      }
    }
    return { id, creditCents: left };
  });
}

// ───────────── Contas fixas: gera a cobrança do mês

type BillRow = {
  id: number; title: string; category: string; icon: string; amount_cents: number | null; due_day: number;
  created_by: number; created_at: string; starts_on: string | null;
};

/** Mês (AAAA-MM) a partir do qual a conta passa a valer. */
export const billStartMonth = (bill: Pick<BillRow, 'starts_on' | 'created_at'>): string =>
  (bill.starts_on ?? bill.created_at.slice(0, 10)).slice(0, 7);

export const billWeights = async (billId: number): Promise<{ userId: number; weight: number }[]> =>
  (await all<{ user_id: number; weight: number }>('SELECT user_id, weight FROM recurring_bill_shares WHERE bill_id = ? ORDER BY user_id', billId))
    .map((r) => ({ userId: r.user_id, weight: r.weight }));

export async function chargeForBill(bill: BillRow, month: string, totalCents: number, createdBy: number): Promise<number> {
  const active = new Set((await all<{ id: number }>('SELECT id FROM users WHERE active = 1')).map((u) => u.id));
  const weights = (await billWeights(bill.id)).filter((w) => active.has(w.userId));
  if (weights.length === 0) throw new AppError(409, 'no_participants', `"${bill.title}" não tem moradores ativos na divisão.`);
  return await createCharge({
    kind: 'fixa', recurringId: bill.id, competence: month, title: bill.title, icon: bill.icon, totalCents,
    dueDate: dueDateFor(month, bill.due_day), createdBy, shares: splitByWeights(totalCents, weights),
    tagIds: await billTagIds(bill.id),
  });
}

/** Cria, sem repetir, as cobranças do mês das contas de valor fixo. Só até o mês que vem. */
export async function ensureMonth(month: string): Promise<void> {
  if (month > addMonths(currentMonth(), 1)) return;
  const bills = await all<BillRow>(
    `SELECT id, title, category, icon, amount_cents, due_day, created_by, created_at, starts_on FROM recurring_bills
     WHERE active = 1 AND amount_cents IS NOT NULL
       AND id NOT IN (SELECT recurring_id FROM charges WHERE competence = ? AND recurring_id IS NOT NULL)`, month);
  for (const bill of bills) {
    // Nenhuma cobrança nasce antes do mês de início da conta.
    if (billStartMonth(bill) > month) continue;
    try {
      await chargeForBill(bill, month, bill.amount_cents!, bill.created_by);
    } catch (err) {
      if (!(err instanceof AppError && err.code === 'no_participants')) throw err;
    }
  }
}

// ───────────── Saldos entre moradores

export type Debt = { from: number; to: number; cents: number };

/** Quem deve a quem, já descontados os acertos. Uma linha por par, no sentido do saldo líquido. */
export async function pairwiseDebts(): Promise<Debt[]> {
  const owed = await all<{ debtor: number; creditor: number; cents: number }>(
    `SELECT a.beneficiary_id AS debtor, p.payer_id AS creditor, sum(a.amount_cents) AS cents
     FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
     WHERE a.beneficiary_id <> p.payer_id GROUP BY a.beneficiary_id, p.payer_id`);
  const settled = await all<{ from_user: number; to_user: number; cents: number }>(
    'SELECT from_user, to_user, sum(amount_cents) AS cents FROM settlements GROUP BY from_user, to_user');

  const net = new Map<string, number>(); // chave "menor:maior"; positivo = o menor id deve ao maior
  const add = (debtor: number, creditor: number, cents: number) => {
    const key = debtor < creditor ? `${debtor}:${creditor}` : `${creditor}:${debtor}`;
    net.set(key, (net.get(key) ?? 0) + (debtor < creditor ? cents : -cents));
  };
  for (const o of owed) add(o.debtor, o.creditor, o.cents);
  for (const s of settled) add(s.to_user, s.from_user, s.cents); // quem repassou deve menos

  const debts: Debt[] = [];
  for (const [key, cents] of net) {
    if (cents === 0) continue;
    const [low, high] = key.split(':').map(Number) as [number, number];
    debts.push(cents > 0 ? { from: low, to: high, cents } : { from: high, to: low, cents: -cents });
  }
  return debts;
}
