import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'casa-test-')), 'casa.db');
const { app } = await import('../src/app.ts');
const { nowIso, run } = await import('../src/db.ts');
const { hashPassword } = await import('../src/security/password.ts');
const { today, addDays, addMonths, currentMonth, daysBetween } = await import('../src/dates.ts');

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
const now = today();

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

test('visão geral vazia: tudo zerado, sem quebrar', async () => {
  assert.equal((await new Client().call('GET', '/overview')).status, 401);
  const o = (await ana.call('GET', '/overview')).json;
  assert.equal(o.month, currentMonth());
  assert.deepEqual([o.me.owedCents, o.me.remainingCents, o.me.creditCents], [0, 0, 0]);
  assert.deepEqual(o.dueSoon, []);
  assert.deepEqual(o.debts, []);
  assert.equal(o.vr.mine, null);
  assert.equal(o.pantry.total, 0);
  assert.deepEqual(o.shopping, { open: 0, mine: 0 });
  assert.equal(o.notices.forMe, 0);
});

test('visão geral com dados: os números são de quem pergunta', async () => {
  await vini.call('POST', '/bills', {
    title: 'Aluguel', category: 'aluguel', amountCents: 300000, dueDay: 28,
    participants: [ids.vini, ids.ana, ids.leo].map((userId) => ({ userId, weight: 1 })),
  });
  const soon = await ana.call('POST', '/finance/charges', { title: 'Internet', totalCents: 12000, dueDate: addDays(now, 2), division: { participants: [ids.ana, ids.leo] } });
  assert.equal(soon.status, 201);
  await ana.call('POST', '/finance/charges', { title: 'Conta futura', totalCents: 5000, dueDate: addDays(now, 40) });

  await ana.call('POST', '/finance/payments', { amountCents: 100000, method: 'pix', mode: 'manual', allocations: [{ chargeId: soon.json.charge.id, beneficiaryId: ids.leo, amountCents: 6000 }] });
  await vini.call('POST', '/pantry/shopping', { name: 'Café', assigneeId: ids.ana });
  await vini.call('POST', '/pantry/shopping', { name: 'Sabão' });
  await leo.call('POST', '/notices', { body: 'Reunião sábado', recipientIds: [ids.ana] });

  const a = (await ana.call('GET', '/overview')).json;
  assert.equal(a.me.owedCents, 100000, 'contas do mês: só a terça parte do aluguel');
  // O que sobrou do pagamento (94.000) virou crédito e já abateu o aluguel do mês seguinte, gerado agora.
  assert.equal(a.me.creditCents, 0);
  const next = (await ana.call('GET', `/finance/charges?month=${addMonths(currentMonth(), 1)}`)).json.charges[0];
  assert.equal(next.shares.find((s: any) => s.userId === ids.ana).paidCents, 94000);
  assert.equal(a.house.owedCents, 300000);
  assert.deepEqual(a.purchases, { remainingCents: 6000 + 5000, open: 2 }, 'metade da internet + a conta futura, à parte das contas do mês');
  // O aluguel vence todo dia 28: nos últimos dias do mês ele já aparece (vencido, ainda em aberto).
  const rentShows = daysBetween(now, `${currentMonth()}-28`) <= 7;
  assert.deepEqual(a.dueSoon.map((d: any) => d.title), rentShows ? ['Aluguel', 'Internet'] : ['Internet'], 'só o que vence em até 7 dias e é dela');
  const internet = a.dueSoon.find((d: any) => d.title === 'Internet');
  assert.equal(internet.daysLeft, 2);
  assert.equal(internet.remainingCents, 6000);
  assert.deepEqual(a.shopping, { open: 2, mine: 1 });
  assert.equal(a.notices.forMe, 1);
  assert.equal(a.notices.latest[0].body, 'Reunião sábado');
  assert.ok(a.unread >= 2, 'aviso e item atribuído');
  assert.deepEqual(a.debts.map((d: any) => [d.fromId, d.toId, d.cents]), [[ids.leo, ids.ana, 6000]], 'o Leo deve à Ana a parte que ela pagou');

  const v = (await vini.call('GET', '/overview')).json;
  assert.deepEqual(v.debts, [], 'a dívida entre Ana e Leo não é do Vinicius');
  assert.equal(v.me.creditCents, 0);
  assert.equal(v.notices.forMe, 0);
  assert.equal(v.shopping.mine, 0);

  const l = (await leo.call('GET', '/overview')).json;
  assert.deepEqual(l.dueSoon.map((d: any) => d.title), rentShows ? ['Aluguel'] : [], 'a parte do Leo na Internet já foi paga pela Ana');
  assert.equal(l.debts.length, 1);
});

test('visão geral: despensa pede atenção e VR aparece com projeção', async () => {
  const card = (await ana.call('POST', '/vr/cards', { rechargeDay: 5, rechargeAmountCents: 80000, initialBalanceCents: 30000 })).json.id;
  await ana.call('POST', `/vr/cards/${card}/transactions`, { kind: 'gasto', amountCents: 3000, occurredOn: now });
  const rice = await vini.call('POST', '/pantry/stock', { name: 'Arroz', unit: 'kg', quantity: 5 });
  await vini.call('POST', `/pantry/products/${rice.json.productId}/low`);

  const o = (await ana.call('GET', '/overview')).json;
  assert.equal(o.vr.cards, 1);
  assert.equal(o.vr.mine.balanceCents, 27000);
  assert.equal(o.vr.house.series.length, 61);
  assert.equal(o.pantry.acabando, 1);
  assert.deepEqual(o.pantry.attention.map((p: any) => p.name), ['Arroz']);
  assert.ok(o.activity.length > 0 && o.activity.length <= 6);
  assert.equal(o.activity.some((e: any) => e.action.startsWith('login')), false, 'acessos não aparecem na visão geral');
});
