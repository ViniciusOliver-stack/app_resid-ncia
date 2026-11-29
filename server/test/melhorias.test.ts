import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'casa-test-')), 'casa.db');
const { app } = await import('../src/app.ts');
const { nowIso, run } = await import('../src/db.ts');
const { hashPassword } = await import('../src/security/password.ts');
const { currentMonth, addMonths } = await import('../src/dates.ts');

const ORIGIN = 'http://localhost:5173';
const PASSWORD = 'girafa-lilas-toca-violao-77';

class Client {
  cookie = '';
  async call(method: string, path: string, body?: unknown) {
    const res = await app.request(`/api${path}`, {
      method,
      headers: {
        origin: ORIGIN,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!;
    const json = res.status === 204 ? null : await res.json();
    return { status: res.status, json: json as any };
  }
}

const vini = new Client();
const ana = new Client();
const ids = { vini: 0, ana: 0 };
const month = currentMonth();
const next = addMonths(month, 1);

before(async () => {
  const hash = await hashPassword(PASSWORD);
  const add = async (u: string, role: string, color: string) =>
    (await run(`INSERT INTO users (username, display_name, role, color, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)`,
      u, u[0]!.toUpperCase() + u.slice(1), role, color, hash, nowIso())).id;
  ids.vini = await add('vini', 'admin', 'blue');
  ids.ana = await add('ana', 'member', 'purple');
  for (const [client, name] of [[vini, 'vini'], [ana, 'ana']] as const) {
    assert.equal((await client.call('POST', '/auth/login', { username: name, password: PASSWORD })).status, 200);
  }
});

const both = () => [ids.vini, ids.ana].map((userId) => ({ userId, weight: 1 }));

test('tags: já existem algumas, qualquer morador cria, nome é único e vai para as cobranças', async () => {
  const list = await ana.call('GET', '/finance/tags');
  assert.ok(list.json.tags.length >= 5);
  const created = await ana.call('POST', '/finance/tags', { name: 'Pet', color: 'rose' });
  assert.equal(created.status, 201);
  assert.equal((await vini.call('POST', '/finance/tags', { name: 'pet' })).status, 409);

  const charge = await ana.call('POST', '/finance/charges', { title: 'Ração', totalCents: 8000, tagIds: [created.json.tag.id] });
  assert.deepEqual(charge.json.charge.tags.map((t: any) => t.name), ['Pet']);
  assert.equal((await ana.call('POST', '/finance/charges', { title: 'X', totalCents: 100, tagIds: [9999] })).status, 400);

  const bill = await vini.call('POST', '/bills', {
    title: 'Internet', category: 'assinatura', amountCents: 12000, dueDay: 15, participants: both(), tagIds: [created.json.tag.id],
  });
  assert.equal(bill.status, 201);
  const month1 = (await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.find((c: any) => c.title === 'Internet');
  assert.deepEqual(month1.tags.map((t: any) => t.name), ['Pet'], 'a cobrança gerada herda as tags da conta');
});

test('data de início: nada é gerado antes dela', async () => {
  const future = await vini.call('POST', '/bills', {
    title: 'Academia', category: 'assinatura', amountCents: 9000, dueDay: 3, participants: both(), startsOn: `${addMonths(month, 2)}-01`,
  });
  assert.equal(future.status, 201);
  assert.equal(future.json.bill.startsOn, `${addMonths(month, 2)}-01`);
  const titles = (m: string) => ana.call('GET', `/finance/charges?month=${m}`).then((r) => r.json.charges.map((c: any) => c.title));
  assert.equal((await titles(month)).includes('Academia'), false);
  assert.equal((await titles(next)).includes('Academia'), false);

  const past = await vini.call('POST', '/bills', {
    title: 'Seguro', category: 'outros', amountCents: 5000, dueDay: 1, participants: both(), startsOn: `${addMonths(month, -2)}-10`,
  });
  assert.equal(past.status, 201);
  assert.equal((await titles(addMonths(month, -2))).includes('Seguro'), true, 'começando no passado, o mês antigo passa a existir');
  assert.equal((await titles(addMonths(month, -3))).includes('Seguro'), false);
  assert.equal((await vini.call('POST', '/bills', { title: 'Ruim', category: 'outros', amountCents: 100, dueDay: 1, participants: both(), startsOn: '2026-02-31' })).status, 400);
});

let rentId = 0;

test('editar o valor exige dizer a partir de quando; "mês atual" devolve o pago como crédito', async () => {
  const bill = await vini.call('POST', '/bills', { title: 'Aluguel', category: 'aluguel', amountCents: 200000, dueDay: 5, participants: both() });
  rentId = bill.json.bill.id;
  const rent = (await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.find((c: any) => c.title === 'Aluguel');
  await ana.call('GET', `/finance/charges?month=${next}`); // o mês seguinte já existe quando o valor muda

  await ana.call('POST', '/finance/payments', { amountCents: 100000, method: 'pix', mode: 'manual', allocations: [{ chargeId: rent.id, amountCents: 100000 }] });
  assert.equal((await ana.call('GET', '/finance/balances')).json.myCreditCents, 0);

  const missing = await vini.call('PATCH', `/bills/${rentId}`, { amountCents: 150000 });
  assert.equal(missing.json.error.code, 'effective_from_required');

  const edited = await vini.call('PATCH', `/bills/${rentId}`, { amountCents: 150000, effectiveFrom: 'current' });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.releasedCents, 100000);
  assert.equal(edited.json.updatedCharges, 2, 'mês atual e o seguinte');

  const after = (await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.find((c: any) => c.title === 'Aluguel');
  assert.equal(after.totalCents, 150000);
  assert.equal(after.paidCents, 0, 'o pago saiu da cobrança');
  assert.equal((await ana.call('GET', '/finance/balances')).json.myCreditCents, 100000, 'e voltou como crédito da Ana');
  const nextMonth = (await ana.call('GET', `/finance/charges?month=${next}`)).json.charges.find((c: any) => c.title === 'Aluguel');
  assert.equal(nextMonth.totalCents, 150000);
});

test('usar o crédito guardado para pagar a própria parte', async () => {
  const rent = (await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.find((c: any) => c.title === 'Aluguel');
  const share = rent.shares.find((s: any) => s.userId === ids.ana);
  assert.equal(share.remainingCents, 75000);

  assert.equal((await ana.call('POST', '/finance/credit/use', { allocations: [{ chargeId: rent.id, amountCents: 80000 }] })).json.error.code, 'over_remaining');
  assert.equal((await vini.call('POST', '/finance/credit/use', { allocations: [{ chargeId: rent.id, amountCents: 100 }] })).json.error.code, 'over_credit', 'Vinicius não tem crédito');

  const used = await ana.call('POST', '/finance/credit/use', { allocations: [{ chargeId: rent.id, amountCents: 75000 }] });
  assert.equal(used.json.usedCents, 75000);
  assert.equal((await ana.call('GET', '/finance/balances')).json.myCreditCents, 25000);
  const paid = (await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.find((c: any) => c.title === 'Aluguel');
  assert.equal(paid.shares.find((s: any) => s.userId === ids.ana).remainingCents, 0);
});

test('"mês seguinte" não mexe no mês atual', async () => {
  const before = (await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.find((c: any) => c.title === 'Aluguel');
  const edited = await vini.call('PATCH', `/bills/${rentId}`, { amountCents: 100000, effectiveFrom: 'next' });
  assert.equal(edited.json.updatedCharges, 1);
  const now = (await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.find((c: any) => c.title === 'Aluguel');
  assert.equal(now.totalCents, before.totalCents);
  assert.equal(now.paidCents, before.paidCents);
  const nextMonth = (await ana.call('GET', `/finance/charges?month=${next}`)).json.charges.find((c: any) => c.title === 'Aluguel');
  assert.equal(nextMonth.totalCents, 100000);
});

test('compra com pagamento: mudar o valor pede confirmação e devolve o pago como crédito', async () => {
  const created = await ana.call('POST', '/finance/charges', { title: 'Cadeira', totalCents: 40000 });
  const id = created.json.charge.id;
  await ana.call('POST', '/finance/payments', { amountCents: 40000, method: 'pix', mode: 'manual', allocations: [{ chargeId: id, amountCents: 40000 }] });
  const credit0 = (await ana.call('GET', '/finance/balances')).json.myCreditCents;

  assert.equal((await ana.call('PATCH', `/finance/charges/${id}`, { totalCents: 30000 })).json.error.code, 'has_payments');
  const ok = await ana.call('PATCH', `/finance/charges/${id}`, { totalCents: 30000, releasePayments: true });
  assert.equal(ok.json.releasedCents, 40000);
  assert.equal(ok.json.charge.paidCents, 0);
  assert.equal((await ana.call('GET', '/finance/balances')).json.myCreditCents, credit0 + 40000);
});

test('atividade: cada ação registrada com autor; moradores não veem eventos de acesso', async () => {
  const asMember = await ana.call('GET', '/activity');
  const actions = asMember.json.events.map((e: any) => e.action);
  assert.ok(actions.includes('payment.create') && actions.includes('credit.use') && actions.includes('bill.update'));
  assert.equal(actions.some((a: string) => a.startsWith('login') || a.startsWith('user.')), false);
  const credit = asMember.json.events.find((e: any) => e.action === 'credit.use');
  assert.equal(credit.actorId, ids.ana);
  assert.equal(credit.detail.amountCents, 75000);

  const asAdmin = await vini.call('GET', '/activity?limit=100');
  assert.ok(asAdmin.json.events.some((e: any) => e.action === 'login'));

  const onlyVini = await vini.call('GET', `/activity?userId=${ids.vini}&limit=100`);
  assert.ok(onlyVini.json.events.length > 0 && onlyVini.json.events.every((e: any) => e.actorId === ids.vini));

  const page = await vini.call('GET', '/activity?limit=3');
  assert.equal(page.json.events.length, 3);
  assert.ok(page.json.nextBefore);
  const older = await vini.call('GET', `/activity?limit=3&before=${page.json.nextBefore}`);
  assert.ok(older.json.events.every((e: any) => e.id < page.json.nextBefore));
});
