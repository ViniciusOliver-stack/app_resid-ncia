import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, nowIso, run, tx } from '../db.ts';
import { addMonths, currentMonth, isRealDate, today } from '../dates.ts';
import {
  AppError, audit, findUser, idParam, parseBody, requireAuth, requirePasswordChanged, uniqueViolation, type Ctx, type Env,
} from '../http.ts';
import {
  checkPayee, createCharge, creditOf, equalShares, ensureMonth, findCharge, hasAllocations, leftovers, listCharges, pairwiseDebts,
  recalcCharge, registerPayment, releaseCharge, setChargeTags, storeId, useCredit, viewCharges,
} from '../services/finance.ts';
import { formatBRL } from '../money.ts';
import { assertFileType, linkAttachment, storeAttachment } from '../services/attachments.ts';
import { documentReadingEnabled, readBoleto, readComprovante } from '../services/documents.ts';
import { scanLimit } from '../services/gemini.ts';
import { notify } from '../services/notify.ts';

export const finance = new Hono<Env>();
finance.use(requireAuth, requirePasswordChanged);

const cents = z.number().int().positive().max(100_000_000);
const date = z.string().refine(isRealDate, 'Data inválida (use AAAA-MM-DD).');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido (use AAAA-MM).');
const METHODS = ['pix', 'credito', 'debito', 'dinheiro', 'boleto', 'transferencia'] as const;

const isAdmin = (c: Ctx): boolean => c.get('user').role === 'admin';

// ───────────── Cobranças

finance.get('/charges', async (c) => {
  const kind = c.req.query('kind') === 'compra' ? 'compra' : 'fixa';
  if (kind === 'fixa') {
    const m = month.safeParse(c.req.query('month') ?? currentMonth());
    if (!m.success) throw new AppError(400, 'invalid_input', 'Mês inválido.');
    await ensureMonth(m.data);
    return c.json({ month: m.data, charges: await listCharges(`c.kind = 'fixa' AND c.competence = ? AND c.archived_at IS NULL`, m.data) });
  }
  const archived = c.req.query('archived') === '1';
  return c.json({ charges: await listCharges(`c.kind = 'compra' AND (c.archived_at IS NULL) = ?`, archived ? 0 : 1) });
});

/** Tudo que ainda tem valor em aberto (contas fixas do mês e do próximo, mais as compras). */
finance.get('/open', async (c) => {
  const m = currentMonth();
  await ensureMonth(m);
  await ensureMonth(addMonths(m, 1));
  const open = (await listCharges('c.archived_at IS NULL')).filter((ch) => ch.status !== 'paga');
  return c.json({ charges: open });
});

const sharesInput = z.union([
  z.object({ participants: z.array(z.number().int().positive()).min(1) }),
  z.object({ shares: z.array(z.object({ userId: z.number().int().positive(), amountCents: z.number().int().min(0) })).min(1) }),
]);

const tagIds = z.array(z.number().int().positive()).max(8);

// ───────────── Boleto e comprovante por foto

const photo = z.object({
  image: z.object({
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
    data: z.string().min(100).max(1_400_000).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Imagem inválida.'),
  }),
});

/** A leitura por foto está ligada neste servidor? (a tela esconde os botões quando não está) */
finance.get('/scan/status', (c) => c.json({ enabled: documentReadingEnabled() }));

/** Lê o boleto/conta e guarda a foto (ainda sem ligação). Nada vira cobrança até a pessoa conferir e salvar. */
finance.post('/scan/boleto', async (c) => {
  if (!documentReadingEnabled()) throw new AppError(503, 'scan_disabled', 'A leitura por foto não está configurada neste servidor.');
  const user = c.get('user');
  const { image } = await parseBody(c, photo);
  assertFileType(image.data, image.mime); // antes de gastar uma leitura
  await scanLimit(user.id);
  const reading = await readBoleto(image);
  const attachmentId = await storeAttachment('boleto', image.data, user.id);
  await audit(user.id, 'finance.scan', attachmentId, { kind: 'boleto', amountCents: reading.amountCents, fromCode: reading.fromCode });
  return c.json({ ...reading, attachmentId });
});

/** Lê o comprovante e guarda a foto (ainda sem ligação). */
finance.post('/scan/comprovante', async (c) => {
  if (!documentReadingEnabled()) throw new AppError(503, 'scan_disabled', 'A leitura por foto não está configurada neste servidor.');
  const user = c.get('user');
  const { image } = await parseBody(c, photo);
  assertFileType(image.data, image.mime); // antes de gastar uma leitura
  await scanLimit(user.id);
  const reading = await readComprovante(image);
  const attachmentId = await storeAttachment('comprovante', image.data, user.id);
  await audit(user.id, 'finance.scan', attachmentId, { kind: 'comprovante', amountCents: reading.amountCents });
  return c.json({ ...reading, attachmentId });
});

/** Anexa (ou troca) a foto do boleto de uma cobrança que já existe. Vale para quem criou, quem divide a conta e o administrador. */
finance.post('/charges/:id/attachment', async (c) => {
  const user = c.get('user');
  const charge = await findCharge(idParam(c));
  const body = await parseBody(c, z.object({ attachmentId: z.number().int().positive() }));
  const involved = charge.created_by === user.id || isAdmin(c)
    || (await get('SELECT 1 FROM charge_shares WHERE charge_id = ? AND user_id = ?', charge.id, user.id)) !== undefined;
  if (!involved) throw new AppError(403, 'forbidden', 'Só quem divide a conta ou um administrador pode anexar o boleto.');
  await linkAttachment('charges', charge.id, body.attachmentId, user.id);
  await audit(user.id, 'charge.attach', charge.id, { title: charge.title });
  return c.json({ ok: true });
});

// ───────────── Tags (personalizáveis: qualquer morador cria)

finance.get('/tags', async (c) =>
  c.json({ tags: await all<{ id: number; name: string; color: string }>('SELECT id, name, color FROM tags ORDER BY name') }));

finance.post('/tags', async (c) => {
  const body = await parseBody(c, z.object({
    name: z.string().trim().min(1).max(24),
    color: z.enum(['blue', 'purple', 'emerald', 'amber', 'rose', 'cyan', 'orange', 'teal', 'zinc']).default('zinc'),
  }));
  try {
    const { id } = await run('INSERT INTO tags (name, color, created_by, created_at) VALUES (?, ?, ?, ?)', body.name, body.color, c.get('user').id, nowIso());
    await audit(c.get('user').id, 'tag.create', id, { name: body.name });
    return c.json({ tag: { id, name: body.name, color: body.color } }, 201);
  } catch (err) {
    throw uniqueViolation(err) ?? err;
  }
});

finance.post('/charges', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    title: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500).nullable().optional(),
    icon: z.string().trim().min(1).max(30).default('package'),
    totalCents: cents,
    store: z.string().trim().max(60).nullable().optional(),
    dueDate: date.nullable().optional(),
    tagIds: tagIds.default([]),
    division: sharesInput.optional(), // sem isso, o item é só de quem cria
    attachmentId: z.number().int().positive().nullable().optional(), // foto do boleto lida antes (POST /scan/boleto)
    payeeId: z.number().int().positive().nullable().optional(), // quem recebe; sem isso, quem cria. null = ninguém entre os moradores
  }));
  const payeeId = body.payeeId === undefined ? user.id : body.payeeId;
  await checkPayee(payeeId);
  const shares = !body.division
    ? equalShares(body.totalCents, [user.id])
    : 'participants' in body.division
      ? equalShares(body.totalCents, body.division.participants)
      : body.division.shares;
  try {
    const id = await tx(async () => {
      const created = await createCharge({
        kind: 'compra', title: body.title, description: body.description, icon: body.icon, totalCents: body.totalCents,
        store: body.store, dueDate: body.dueDate, createdBy: user.id, payeeId, shares, tagIds: body.tagIds,
      });
      if (body.attachmentId) await linkAttachment('charges', created, body.attachmentId, user.id);
      return created;
    });
    await audit(user.id, 'charge.create', id, { title: body.title, totalCents: body.totalCents, people: shares.length });
    const payeeName = payeeId ? (await findUser(payeeId))?.display_name : undefined;
    for (const s of shares.filter((x) => x.userId !== user.id)) {
      if (s.userId === payeeId) continue; // quem recebe não deve a si mesmo
      await notify([s.userId], {
        kind: 'conta', link: 'purchases', dedupeKey: `charge-new:${id}:${s.userId}`,
        title: `${user.display_name} adicionou ${body.title}`,
        body: `Sua parte: ${formatBRL(s.amountCents)}.${payeeName ? ` Pague a ${payeeName}.` : ''}`,
      });
    }
    return c.json({ charge: (await viewCharges([await findCharge(id)]))[0] }, 201);
  } catch (err) {
    throw uniqueViolation(err) ?? err;
  }
});

async function ownedCharge(c: Ctx) {
  const charge = await findCharge(idParam(c));
  if (charge.created_by !== c.get('user').id && !isAdmin(c)) {
    throw new AppError(403, 'forbidden', 'Só quem criou o item ou um administrador pode alterá-lo.');
  }
  if (charge.kind === 'fixa' && !isAdmin(c)) throw new AppError(403, 'forbidden', 'Contas fixas são do administrador.');
  return charge;
}

finance.patch('/charges/:id', async (c) => {
  const charge = await ownedCharge(c);
  const body = await parseBody(c, z.object({
    title: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    icon: z.string().trim().min(1).max(30).optional(),
    store: z.string().trim().max(60).nullable().optional(),
    dueDate: date.nullable().optional(),
    totalCents: cents.optional(),
    division: sharesInput.optional(),
    tagIds: tagIds.optional(),
    payeeId: z.number().int().positive().nullable().optional(),
    // Com pagamentos feitos, mudar valor ou divisão exige confirmar: o que foi pago vira crédito.
    releasePayments: z.boolean().optional(),
  }));
  await checkPayee(body.payeeId);
  let released = 0;
  try {
    await tx(async () => {
      const changesMoney = (body.totalCents !== undefined && body.totalCents !== charge.total_cents) || body.division !== undefined;
      if (changesMoney) {
        if (await hasAllocations(charge.id)) {
          if (!body.releasePayments) {
            throw new AppError(409, 'has_payments', 'Já há pagamentos neste item. Confirme para devolvê-los como crédito e aplicar o novo valor.');
          }
          released = await releaseCharge(charge.id);
        }
        const total = body.totalCents ?? charge.total_cents;
        const current = (await all<{ user_id: number }>('SELECT user_id FROM charge_shares WHERE charge_id = ?', charge.id)).map((s) => s.user_id);
        const shares = !body.division
          ? equalShares(total, current)
          : 'participants' in body.division ? equalShares(total, body.division.participants) : body.division.shares;
        await recalcCharge(charge.id, total, shares);
      }
      if (body.tagIds) await setChargeTags(charge.id, body.tagIds);
      await run(
        `UPDATE charges SET title = ?, description = ?, icon = ?, store_id = ?, due_date = ?, payee_id = ? WHERE id = ?`,
        body.title ?? charge.title,
        body.description === undefined ? charge.description : body.description,
        body.icon ?? charge.icon,
        body.store === undefined ? charge.store_id : await storeId(body.store),
        body.dueDate === undefined ? charge.due_date : body.dueDate,
        body.payeeId === undefined || charge.kind === 'fixa' ? charge.payee_id : body.payeeId,
        charge.id);
    });
  } catch (err) {
    throw uniqueViolation(err) ?? err;
  }
  const after = await findCharge(charge.id);
  await audit(c.get('user').id, 'charge.update', charge.id, {
    title: after.title, totalCents: after.total_cents, previousCents: charge.total_cents, releasedCents: released,
  });
  return c.json({ charge: (await viewCharges([after]))[0], releasedCents: released });
});

/** Sem pagamentos, compra some de vez; com pagamentos (ou conta fixa), é arquivada e o histórico fica. */
finance.delete('/charges/:id', async (c) => {
  const charge = await ownedCharge(c);
  if (charge.kind === 'compra' && !await hasAllocations(charge.id)) {
    await run('DELETE FROM charges WHERE id = ?', charge.id);
    await audit(c.get('user').id, 'charge.delete', charge.id, { title: charge.title });
    return c.body(null, 204);
  }
  await run('UPDATE charges SET archived_at = ? WHERE id = ?', nowIso(), charge.id);
  await audit(c.get('user').id, 'charge.archive', charge.id, { title: charge.title });
  return c.body(null, 204);
});

// ───────────── Pagamentos

finance.get('/payments', async (c) => {
  const userId = Number(c.req.query('userId'));
  const rows = await all<{ id: number; payer_id: number; amount_cents: number; method: string; paid_at: string; note: string | null; attachment_id: number | null }>(
    `SELECT id, payer_id, amount_cents, method, paid_at, note, attachment_id FROM payments
     ${Number.isInteger(userId) && userId > 0 ? 'WHERE payer_id = ?' : 'WHERE ? = ?'} ORDER BY paid_at DESC, id DESC LIMIT 100`,
    ...(Number.isInteger(userId) && userId > 0 ? [userId] : [1, 1]));
  const allocs = await all<{ payment_id: number; charge_id: number; title: string; beneficiary_id: number; amount_cents: number; auto: number }>(
    `SELECT a.payment_id, a.charge_id, c.title, a.beneficiary_id, a.amount_cents, a.auto
     FROM payment_allocations a JOIN charges c ON c.id = a.charge_id
     WHERE a.payment_id IN (${rows.map(() => '?').join(',') || 'NULL'})`, ...rows.map((r) => r.id));
  return c.json({
    payments: rows.map((p) => {
      const mine = allocs.filter((a) => a.payment_id === p.id);
      const allocated = mine.reduce((s, a) => s + a.amount_cents, 0);
      return {
        id: p.id, payerId: p.payer_id, amountCents: p.amount_cents, method: p.method, paidAt: p.paid_at, note: p.note, attachmentId: p.attachment_id,
        creditCents: p.amount_cents - allocated,
        allocations: mine.map((a) => ({ chargeId: a.charge_id, title: a.title, beneficiaryId: a.beneficiary_id, amountCents: a.amount_cents, auto: a.auto === 1 })),
      };
    }),
  });
});

finance.post('/payments', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    payerId: z.number().int().positive().optional(),
    amountCents: cents,
    method: z.enum(METHODS),
    paidAt: date.default(() => today()),
    note: z.string().trim().max(200).nullable().optional(),
    // auto: abate das contas em aberto, da mais antiga à mais nova. manual: só onde indicar.
    // credit: guarda tudo para os próximos meses. Em qualquer modo, o que sobra vira crédito.
    mode: z.enum(['auto', 'manual', 'credit']).default('auto'),
    attachmentId: z.number().int().positive().nullable().optional(), // foto do comprovante lida antes (POST /scan/comprovante)
    allocations: z.array(z.object({
      chargeId: z.number().int().positive(),
      beneficiaryId: z.number().int().positive().optional(),
      amountCents: cents,
    })).max(50).default([]),
  }));
  const payerId = body.payerId ?? user.id;
  if (payerId !== user.id && !isAdmin(c)) throw new AppError(403, 'forbidden', 'Você só registra pagamentos em seu nome.');
  const payer = await findUser(payerId);
  if (!payer || payer.active !== 1) throw new AppError(400, 'invalid_input', 'Morador inválido.');
  if (body.mode === 'manual' && body.allocations.length === 0) throw new AppError(400, 'invalid_input', 'Escolha onde abater o valor.');

  const result = await tx(async () => {
    const paid = await registerPayment({
      payerId, amountCents: body.amountCents, method: body.method, paidAt: body.paidAt, note: body.note,
      createdBy: user.id, mode: body.mode,
      allocations: body.allocations.map((a) => ({ chargeId: a.chargeId, beneficiaryId: a.beneficiaryId ?? payerId, amountCents: a.amountCents })),
    });
    if (body.attachmentId) await linkAttachment('payments', paid.id, body.attachmentId, user.id);
    return paid;
  });
  await audit(user.id, 'payment.create', result.id, {
    amountCents: body.amountCents, payerId, mode: body.mode, creditCents: result.creditCents, method: body.method,
  });
  // Pagou a parte de outro morador: ele fica sabendo que agora deve a quem pagou.
  const fronted = new Map<number, { cents: number; titles: Set<string> }>();
  for (const a of body.mode === 'manual' ? body.allocations : []) {
    const beneficiary = a.beneficiaryId ?? payerId;
    if (beneficiary === payerId) continue;
    const entry = fronted.get(beneficiary) ?? { cents: 0, titles: new Set<string>() };
    entry.cents += a.amountCents;
    entry.titles.add((await findCharge(a.chargeId)).title);
    fronted.set(beneficiary, entry);
  }
  for (const [beneficiary, entry] of fronted) {
    await notify([beneficiary], {
      kind: 'acerto', link: 'settle', dedupeKey: `front:${result.id}:${beneficiary}`,
      title: `${payer.display_name} pagou uma parte sua`, body: `${formatBRL(entry.cents)} em ${[...entry.titles].join(', ')}.`,
    });
  }
  return c.json({ paymentId: result.id, creditCents: result.creditCents }, 201);
});

/** Paga partes do próprio morador com o crédito guardado. */
finance.post('/credit/use', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    allocations: z.array(z.object({ chargeId: z.number().int().positive(), amountCents: cents })).min(1).max(50),
  }));
  const used = await useCredit(user.id, body.allocations);
  await audit(user.id, 'credit.use', null, { amountCents: used.usedCents, titles: used.titles });
  return c.json({ usedCents: used.usedCents });
});

finance.delete('/payments/:id', async (c) => {
  const id = idParam(c);
  const payment = await get<{ payer_id: number; amount_cents: number }>('SELECT payer_id, amount_cents FROM payments WHERE id = ?', id);
  if (!payment) throw new AppError(404, 'not_found', 'Pagamento não encontrado.');
  if (payment.payer_id !== c.get('user').id && !isAdmin(c)) throw new AppError(403, 'forbidden', 'Só quem pagou ou um administrador pode desfazer.');
  await run('DELETE FROM payments WHERE id = ?', id); // as alocações saem junto
  await audit(c.get('user').id, 'payment.delete', id, { amountCents: payment.amount_cents, payerId: payment.payer_id });
  return c.body(null, 204);
});

// ───────────── Resumo do mês, saldos e acertos

finance.get('/summary', async (c) => {
  const m = month.safeParse(c.req.query('month') ?? currentMonth());
  if (!m.success) throw new AppError(400, 'invalid_input', 'Mês inválido.');
  await ensureMonth(m.data);
  const charges = await listCharges(`c.competence = ? AND c.archived_at IS NULL`, m.data);
  const users = (await all<{ id: number }>('SELECT id FROM users WHERE active = 1')).map((u) => u.id);
  return c.json({
    month: m.data,
    members: await Promise.all(users.map(async (userId) => {
      const mine = charges.flatMap((ch) => ch.shares.filter((s) => s.userId === userId));
      return {
        userId,
        owedCents: mine.reduce((s, x) => s + x.amountCents, 0),
        paidCents: mine.reduce((s, x) => s + x.paidCents, 0),
        remainingCents: mine.reduce((s, x) => s + x.remainingCents, 0),
        creditCents: await creditOf(userId),
      };
    })),
  });
});

finance.get('/balances', async (c) => {
  const me = c.get('user').id;
  return c.json({
    debts: (await pairwiseDebts()).map((d) => ({ fromId: d.from, toId: d.to, cents: d.cents })),
    myCreditCents: await creditOf(me),
    myCredits: await leftovers(me),
  });
});

finance.get('/settlements', async (c) => {
  const rows = await all<{ id: number; from_user: number; to_user: number; amount_cents: number; settled_on: string; note: string | null }>(
    'SELECT id, from_user, to_user, amount_cents, settled_on, note FROM settlements ORDER BY settled_on DESC, id DESC LIMIT 100');
  return c.json({ settlements: rows.map((r) => ({ id: r.id, fromId: r.from_user, toId: r.to_user, amountCents: r.amount_cents, settledOn: r.settled_on, note: r.note })) });
});

finance.post('/settlements', async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({
    fromId: z.number().int().positive().optional(),
    toId: z.number().int().positive(),
    amountCents: cents,
    settledOn: date.default(() => today()),
    note: z.string().trim().max(200).nullable().optional(),
  }));
  const fromId = body.fromId ?? user.id;
  if (fromId !== user.id && !isAdmin(c)) throw new AppError(403, 'forbidden', 'Você só registra repasses feitos por você.');
  if (fromId === body.toId) throw new AppError(400, 'invalid_input', 'Escolha outra pessoa para receber.');
  if (!(await findUser(fromId))?.active || !(await findUser(body.toId))?.active) throw new AppError(400, 'invalid_input', 'Morador inválido.');
  const owed = (await pairwiseDebts()).find((d) => d.from === fromId && d.to === body.toId)?.cents ?? 0;
  if (body.amountCents > owed) throw new AppError(400, 'over_debt', 'O repasse passa do que está em aberto entre os dois.');
  const { id } = await run(
    `INSERT INTO settlements (from_user, to_user, amount_cents, settled_on, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    fromId, body.toId, body.amountCents, body.settledOn, body.note ?? null, user.id, nowIso());
  await audit(user.id, 'settlement.create', id, { amountCents: body.amountCents, fromId, toId: body.toId });
  await notify([body.toId], {
    kind: 'acerto', link: 'settle', dedupeKey: `settle:${id}`,
    title: `${(await findUser(fromId))!.display_name} repassou ${formatBRL(body.amountCents)} a você`, body: body.note ?? null,
  });
  return c.json({ id }, 201);
});

finance.delete('/settlements/:id', async (c) => {
  const id = idParam(c);
  const row = await get<{ created_by: number; amount_cents: number; from_user: number; to_user: number }>(
    'SELECT created_by, amount_cents, from_user, to_user FROM settlements WHERE id = ?', id);
  if (!row) throw new AppError(404, 'not_found', 'Repasse não encontrado.');
  if (row.created_by !== c.get('user').id && !isAdmin(c)) throw new AppError(403, 'forbidden', 'Só quem registrou ou um administrador pode desfazer.');
  await run('DELETE FROM settlements WHERE id = ?', id);
  await audit(c.get('user').id, 'settlement.delete', id, { amountCents: row.amount_cents, fromId: row.from_user, toId: row.to_user });
  return c.body(null, 204);
});
