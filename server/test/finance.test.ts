import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'casa-test-')), 'casa.db');
const { app } = await import('../src/app.ts');
const { nowIso, run } = await import('../src/db.ts');
const { hashPassword } = await import('../src/security/password.ts');
const { splitByWeights } = await import('../src/money.ts');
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
const leo = new Client();
const ids = { vini: 0, ana: 0, leo: 0 };

before(async () => {
  const hash = await hashPassword(PASSWORD);
  const add = async (u: string, role: string, color: string) =>
    (await run(`INSERT INTO users (username, display_name, role, color, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)`,
      u, u[0]!.toUpperCase() + u.slice(1), role, color, hash, nowIso())).id;
  ids.vini = await add('vini', 'admin', 'blue');
  ids.ana = await add('ana', 'member', 'purple');
  ids.leo = await add('leo', 'member', 'emerald');
  for (const [client, name] of [[vini, 'vini'], [ana, 'ana'], [leo, 'leo']] as const) {
    assert.equal((await client.call('POST', '/auth/login', { username: name, password: PASSWORD })).status, 200);
  }
});

test('divisão em centavos nunca perde nem cria dinheiro', () => {
  const thirds = splitByWeights(10000, [1, 2, 3].map((userId) => ({ userId, weight: 1 })));
  assert.deepEqual(thirds.map((p) => p.amountCents), [3334, 3333, 3333]);
  const weighted = splitByWeights(100001, [{ userId: 1, weight: 2 }, { userId: 2, weight: 1 }]);
  assert.equal(weighted.reduce((s, p) => s + p.amountCents, 0), 100001);
  assert.equal(splitByWeights(1, [{ userId: 1, weight: 1 }, { userId: 2, weight: 1 }]).reduce((s, p) => s + p.amountCents, 0), 1);
});

const month = currentMonth();
const everyone = () => [ids.vini, ids.ana, ids.leo].map((userId) => ({ userId, weight: 1 }));
let rentChargeId = 0;

test('só admin cria conta fixa; a cobrança do mês nasce sozinha e uma única vez', async () => {
  const body = { title: 'Aluguel', category: 'aluguel', amountCents: 300000, dueDay: 5, participants: everyone() };
  assert.equal((await ana.call('POST', '/bills', body)).status, 403);
  assert.equal((await vini.call('POST', '/bills', body)).status, 201);
  assert.equal((await vini.call('POST', '/bills', { ...body, title: 'ALUGUEL' })).status, 409, 'título único');

  const first = await ana.call('GET', `/finance/charges?month=${month}`);
  assert.equal(first.json.charges.length, 1);
  const rent = first.json.charges[0];
  rentChargeId = rent.id;
  assert.deepEqual(rent.shares.map((s: any) => s.amountCents), [100000, 100000, 100000]);
  const again = await ana.call('GET', `/finance/charges?month=${month}`);
  assert.equal(again.json.charges.length, 1, 'não duplica ao consultar de novo');
  assert.equal((await ana.call('GET', `/finance/charges?month=${addMonths(month, 3)}`)).json.charges.length, 0, 'não gera meses distantes');
});

test('conta variável só ganha cobrança quando o valor do mês é informado', async () => {
  const created = await vini.call('POST', '/bills', { title: 'Luz', category: 'consumo', amountCents: null, dueDay: 10, participants: everyone() });
  assert.equal(created.status, 201);
  assert.equal((await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.length, 1);
  const set = await vini.call('POST', `/bills/${created.json.bill.id}/charge`, { month, amountCents: 20000 });
  assert.equal(set.status, 201);
  assert.equal((await vini.call('POST', `/bills/${created.json.bill.id}/charge`, { month, amountCents: 30000 })).status, 409);
  assert.equal((await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.length, 2);
});

let sofaId = 0;

test('qualquer morador cria um item e escolhe quem divide; soma precisa fechar', async () => {
  const created = await ana.call('POST', '/finance/charges', {
    title: 'Sofá', totalCents: 90000, store: 'Magalu', division: { participants: [ids.ana, ids.leo] },
  });
  assert.equal(created.status, 201);
  sofaId = created.json.charge.id;
  assert.deepEqual(created.json.charge.shares.map((s: any) => s.amountCents), [45000, 45000]);

  assert.equal((await ana.call('POST', '/finance/charges', { title: 'sofá', totalCents: 1000 })).status, 409, 'nome único');
  const mine = await leo.call('POST', '/finance/charges', { title: 'Mesa', totalCents: 1000 });
  assert.deepEqual(mine.json.charge.shares.map((s: any) => s.userId), [ids.leo], 'sem divisão, é de quem criou');
  const bad = await leo.call('POST', '/finance/charges', { title: 'Cadeira', totalCents: 1000, division: { shares: [{ userId: ids.leo, amountCents: 400 }, { userId: ids.ana, amountCents: 400 }] } });
  assert.equal(bad.json.error.code, 'shares_mismatch');
  const custom = await leo.call('POST', '/finance/charges', { title: 'Estante', totalCents: 1000, division: { shares: [{ userId: ids.leo, amountCents: 700 }, { userId: ids.ana, amountCents: 300 }] } });
  assert.equal(custom.status, 201);
});

test('pagamento manual abate só o item escolhido, sem passar do que falta', async () => {
  const tooMuch = await ana.call('POST', '/finance/payments', {
    amountCents: 60000, method: 'pix', mode: 'manual', allocations: [{ chargeId: sofaId, amountCents: 60000 }],
  });
  assert.equal(tooMuch.json.error.code, 'over_remaining');

  const pay = await ana.call('POST', '/finance/payments', {
    amountCents: 50000, method: 'pix', mode: 'manual', allocations: [{ chargeId: sofaId, amountCents: 30000 }],
  });
  assert.equal(pay.status, 201);
  assert.equal(pay.json.creditCents, 20000, 'o que não foi indicado vira crédito');
  const sofa = (await ana.call('GET', '/finance/charges?kind=compra')).json.charges.find((c: any) => c.id === sofaId);
  assert.equal(sofa.paidCents, 30000);
  assert.equal(sofa.status, 'pendente');
  const aluguel = (await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.find((c: any) => c.id === rentChargeId);
  assert.equal(aluguel.paidCents, 0, 'o aluguel não foi tocado');
});

test('o crédito sobrante abate sozinho as cobranças criadas depois', async () => {
  const next = addMonths(month, 1);
  const rent = (await ana.call('GET', `/finance/charges?month=${next}`)).json.charges[0];
  assert.equal(rent.title, 'Aluguel');
  const anaShare = rent.shares.find((s: any) => s.userId === ids.ana);
  assert.equal(anaShare.paidCents, 20000, 'os R$ 200 de crédito entraram no mês seguinte');
  assert.equal(anaShare.remainingCents, 80000);
  const others = rent.shares.filter((s: any) => s.userId !== ids.ana);
  assert.ok(others.every((s: any) => s.paidCents === 0));
  assert.equal((await ana.call('GET', '/finance/balances')).json.myCreditCents, 0);
});

test('pagamento automático abate da conta mais antiga para a mais nova', async () => {
  const pay = await leo.call('POST', '/finance/payments', { amountCents: 130000, method: 'pix' });
  assert.equal(pay.json.creditCents, 0);
  const list = (await leo.call('GET', `/finance/payments?userId=${ids.leo}`)).json.payments[0];
  // Ordem de vencimento: Aluguel (dia 5), Luz (dia 10), Aluguel do mês seguinte, depois itens sem data.
  const got = list.allocations
    .map((a: any) => `${a.title}:${a.amountCents}`)
    .sort();
  assert.deepEqual(got, ['Aluguel:100000', 'Aluguel:23334', 'Luz:6666']);
  assert.ok(list.allocations.every((a: any) => a.beneficiaryId === ids.leo && a.auto === false));
});

test('quem paga a parte de outro vira credor; repasse reduz a dívida e não passa dela', async () => {
  const before = (await vini.call('GET', '/finance/balances')).json.debts;
  assert.deepEqual(before, []);
  const pay = await vini.call('POST', '/finance/payments', {
    amountCents: 20000, method: 'pix', mode: 'manual', allocations: [{ chargeId: rentChargeId, beneficiaryId: ids.ana, amountCents: 20000 }],
  });
  assert.equal(pay.status, 201);
  const debts = (await vini.call('GET', '/finance/balances')).json.debts;
  assert.deepEqual(debts, [{ fromId: ids.ana, toId: ids.vini, cents: 20000 }]);

  assert.equal((await ana.call('POST', '/finance/settlements', { toId: ids.vini, amountCents: 25000 })).json.error.code, 'over_debt');
  assert.equal((await ana.call('POST', '/finance/settlements', { toId: ids.vini, amountCents: 5000 })).status, 201);
  assert.deepEqual((await vini.call('GET', '/finance/balances')).json.debts, [{ fromId: ids.ana, toId: ids.vini, cents: 15000 }]);
  assert.equal((await leo.call('POST', '/finance/settlements', { fromId: ids.ana, toId: ids.vini, amountCents: 100 })).status, 403);
});

test('permissões e integridade: pagamento em nome de outro, edição com pagamentos, arquivar', async () => {
  const asOther = await ana.call('POST', '/finance/payments', { payerId: ids.leo, amountCents: 1000, method: 'pix' });
  assert.equal(asOther.status, 403);
  assert.equal((await ana.call('POST', '/finance/payments', { amountCents: 1000, method: 'pix', mode: 'manual', allocations: [] })).status, 400);

  assert.equal((await leo.call('PATCH', `/finance/charges/${sofaId}`, { title: 'Outro' })).status, 403, 'só criador ou admin');
  const locked = await ana.call('PATCH', `/finance/charges/${sofaId}`, { totalCents: 50000 });
  assert.equal(locked.json.error.code, 'has_payments');
  assert.equal((await ana.call('PATCH', `/finance/charges/${sofaId}`, { description: 'Retrátil' })).status, 200);

  assert.equal((await ana.call('DELETE', `/finance/charges/${sofaId}`)).status, 204);
  const active = (await ana.call('GET', '/finance/charges?kind=compra')).json.charges;
  assert.equal(active.some((c: any) => c.id === sofaId), false);
  const archived = (await ana.call('GET', '/finance/charges?kind=compra&archived=1')).json.charges;
  assert.equal(archived.some((c: any) => c.id === sofaId), true, 'com pagamentos, o histórico fica');
});

test('desfazer um pagamento devolve o valor às cobranças', async () => {
  const created = await leo.call('POST', '/finance/charges', { title: 'Tapete', totalCents: 5000 });
  const chargeId = created.json.charge.id;
  const pay = await leo.call('POST', '/finance/payments', { amountCents: 5000, method: 'dinheiro', mode: 'manual', allocations: [{ chargeId, amountCents: 5000 }] });
  const paid = (await leo.call('GET', '/finance/charges?kind=compra')).json.charges.find((c: any) => c.id === chargeId);
  assert.equal(paid.status, 'paga');
  assert.equal((await ana.call('DELETE', `/finance/payments/${pay.json.paymentId}`)).status, 403);
  assert.equal((await leo.call('DELETE', `/finance/payments/${pay.json.paymentId}`)).status, 204);
  const open = (await leo.call('GET', '/finance/charges?kind=compra')).json.charges.find((c: any) => c.id === chargeId);
  assert.equal(open.paidCents, 0);
});
