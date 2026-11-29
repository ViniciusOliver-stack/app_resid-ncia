import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'casa-test-')), 'casa.db');
const { app } = await import('../src/app.ts');
const { nowIso, run, all } = await import('../src/db.ts');
const { hashPassword } = await import('../src/security/password.ts');
const { today, addDays, addMonths, currentMonth, dueDateFor } = await import('../src/dates.ts');
const { simulate, uncoveredDaysBefore } = await import('../src/services/vr.ts');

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

test('projeção: sem recarga o saldo zera em saldo/gasto; com recarga só falta depois', () => {
  const from = '2026-01-01';
  const none = simulate(10000, 1000, [], from);
  assert.equal(none.runoutDate, '2026-01-11');
  assert.equal(none.shortfallDate, '2026-01-12', 'sem recargas, o saldo fica negativo no dia seguinte ao zerar');

  const withRecharge = simulate(10000, 1000, [{ date: '2026-01-06', amountCents: 20000 }], from);
  assert.equal(withRecharge.runoutDate, '2026-01-11', 'a data "sem recargas" não muda');
  assert.equal(withRecharge.shortfallDate, '2026-02-01', 'com a recarga, dura até 31 dias depois');
  assert.equal(withRecharge.series[0]!.balanceCents, 10000);
  assert.equal(withRecharge.series[5]!.balanceCents, 25000, 'no dia da recarga o saldo sobe');

  const idle = simulate(5000, 0, [], from);
  assert.equal(idle.runoutDate, null);
  assert.equal(idle.shortfallDate, null);
});

test('dias sem VR: a recarga no dia seguinte ao último dia com dinheiro não deixa dia nenhum descoberto', () => {
  assert.equal(uncoveredDaysBefore(1000, '2026-01-10', '2026-01-11'), 0);
  assert.equal(uncoveredDaysBefore(1000, '2026-01-10', '2026-01-12'), 1, 'só o dia 11 fica sem VR');
  assert.equal(uncoveredDaysBefore(1000, '2026-01-10', '2026-01-14'), 3);
  assert.equal(uncoveredDaysBefore(1000, '2026-01-10', '2026-01-09'), 0, 'recarga antes de acabar');
  assert.equal(uncoveredDaysBefore(0, '2026-01-10', '2026-01-14'), 0, 'sem gasto, nada acaba');
  assert.equal(uncoveredDaysBefore(1000, null, '2026-01-14'), 0);
});

let anaCard = 0;
let leoCard = 0;

test('cartão por morador: um só por pessoa, só o dono mexe, saldo inicial entra como ajuste', async () => {
  const created = await ana.call('POST', '/vr/cards', { rechargeDay: 5, rechargeAmountCents: 0, initialBalanceCents: 50000 });
  assert.equal(created.status, 201);
  anaCard = created.json.id;
  assert.equal((await ana.call('POST', '/vr/cards', { rechargeDay: 6, rechargeAmountCents: 0 })).status, 409);
  assert.equal((await leo.call('POST', '/vr/cards', { userId: ids.ana, rechargeDay: 6, rechargeAmountCents: 0 })).status, 403);

  const asLeo = await leo.call('POST', `/vr/cards/${anaCard}/transactions`, { kind: 'gasto', amountCents: 100 });
  assert.equal(asLeo.status, 403, 'não gasta o VR de outro');
  const overview = await leo.call('GET', '/vr');
  assert.equal(overview.json.cards.find((c: any) => c.id === anaCard).balanceCents, 50000, 'mas todos enxergam o saldo');
  assert.equal((await ana.call('POST', `/vr/cards/${anaCard}/transactions`, { kind: 'gasto', amountCents: -5 })).status, 400);
});

test('projeção real: gasto médio dos últimos dias e data em que o saldo acaba', async () => {
  for (const back of [2, 1, 0]) {
    assert.equal((await ana.call('POST', `/vr/cards/${anaCard}/transactions`, { kind: 'gasto', amountCents: 3000, occurredOn: addDays(now, -back), note: 'Mercado' })).status, 201);
  }
  const card = (await ana.call('GET', '/vr')).json.cards.find((c: any) => c.id === anaCard);
  assert.equal(card.balanceCents, 41000);
  assert.equal(card.centsPerDay, 3000, '9.000 em uma janela de 3 dias');
  assert.equal(card.confidence, 'baixa', 'poucos dias de dados');
  assert.equal(card.runoutDate, addDays(now, 13));
  assert.equal(card.uncoveredDays, 0);
  assert.equal((await ana.call('GET', '/vr')).json.house.series.length, 61);
});

test('recarga automática: gerada nas datas que já passaram, uma vez só, e não apagável', async () => {
  const leoId = (await run(`INSERT INTO vr_cards (user_id, label, recharge_day, recharge_amount_cents, created_at) VALUES (?, 'VR', 5, 60000, '2026-08-20T12:00:00.000Z')`, ids.leo)).id;
  leoCard = leoId;
  const expected: string[] = [];
  for (let m = '2026-08'; m <= currentMonth(); m = addMonths(m, 1)) {
    const d = dueDateFor(m, 5);
    if (d > '2026-08-20' && d <= now) expected.push(d);
  }
  await leo.call('GET', '/vr');
  await leo.call('GET', '/vr');
  const rows = await all<{ occurred_on: string; auto: number }>(`SELECT occurred_on, auto FROM vr_transactions WHERE card_id = ? AND kind = 'recarga' ORDER BY occurred_on`, leoId);
  assert.deepEqual(rows.map((r) => r.occurred_on), expected);
  assert.ok(rows.every((r) => r.auto === 1));
  assert.ok(expected.length > 0);

  const txs = (await leo.call('GET', `/vr/cards/${leoId}/transactions`)).json.transactions;
  const auto = txs.find((t: any) => t.auto);
  assert.equal((await leo.call('DELETE', `/vr/transactions/${auto.id}`)).status, 409);
  const card = (await leo.call('GET', '/vr')).json.cards.find((c: any) => c.id === leoId);
  assert.ok(card.nextRechargeDate > now, 'a próxima recarga é no futuro');
});

let arrozId = 0;
let listId = 0;

test('lista de compras: sem duplicar, e checkout vira lote na despensa com gasto no VR', async () => {
  const added = await ana.call('POST', '/pantry/shopping', { name: 'Arroz 5kg', unit: 'kg', quantity: 5, assigneeId: ids.leo });
  assert.equal(added.status, 201);
  listId = added.json.id;
  assert.equal((await vini.call('POST', '/pantry/shopping', { name: 'arroz 5KG' })).status, 409, 'o mesmo produto não entra duas vezes');

  const list = (await leo.call('GET', '/pantry/shopping')).json;
  assert.equal(list.open.length, 1);
  assert.equal(list.open[0].assigneeId, ids.leo);

  assert.equal((await leo.call('POST', '/pantry/shopping/checkout', { items: [{ itemId: listId, priceCents: 3000 }], vrCardId: anaCard })).status, 403, 'não gasta o VR de outro');
  const before = (await ana.call('GET', '/vr')).json.cards.find((c: any) => c.id === anaCard).balanceCents;
  const done = await ana.call('POST', '/pantry/shopping/checkout', { items: [{ itemId: listId, priceCents: 3000 }], store: 'Atacadão', vrCardId: anaCard });
  assert.equal(done.json.totalCents, 3000);
  const after = (await ana.call('GET', '/vr')).json.cards.find((c: any) => c.id === anaCard).balanceCents;
  assert.equal(after, before - 3000);

  assert.equal((await ana.call('GET', '/pantry/shopping')).json.open.length, 0);
  const product = (await ana.call('GET', '/pantry')).json.products.find((p: any) => p.name === 'Arroz 5kg');
  arrozId = product.id;
  assert.equal(product.status, 'tem');
  assert.equal(product.onHand, 5);
  assert.equal(product.spentCents, 3000);
  const txs = (await ana.call('GET', `/vr/cards/${anaCard}/transactions`)).json.transactions;
  assert.ok(txs.some((t: any) => t.fromPurchase && t.amountCents === -3000));
  assert.equal((await ana.call('POST', '/pantry/shopping/checkout', { items: [{ itemId: listId }] })).json.error.code, 'closed', 'item já comprado');
});

test('acabando e acabou levam o produto para a lista, sem duplicar', async () => {
  const low = await ana.call('POST', `/pantry/products/${arrozId}/low`);
  assert.equal(low.json.addedToList, true);
  let list = (await ana.call('GET', '/pantry/shopping')).json.open;
  assert.equal(list.length, 1);
  assert.equal(list[0].reason, 'acabando');
  assert.equal(list[0].quantity, 5, 'sugere a quantidade da última compra');
  assert.equal((await ana.call('GET', '/pantry')).json.products.find((p: any) => p.id === arrozId).status, 'acabando');

  const finished = await ana.call('POST', `/pantry/products/${arrozId}/finished`);
  assert.equal(finished.json.addedToList, false, 'já estava na lista');
  assert.equal((await ana.call('GET', '/pantry')).json.products.find((p: any) => p.id === arrozId).status, 'comprar');
  assert.equal((await ana.call('POST', `/pantry/products/${arrozId}/low`)).status, 409, 'sem estoque, nada a marcar');

  assert.equal((await ana.call('POST', `/pantry/products/${arrozId}/restore`)).status, 200);
  assert.equal((await ana.call('GET', '/pantry')).json.products.find((p: any) => p.id === arrozId).status, 'acabando');
  list = (await ana.call('GET', '/pantry/shopping')).json.open;
  assert.equal(list.length, 1);
});

test('previsão: a duração das compras anteriores diz quando a atual acaba', async () => {
  const first = await ana.call('POST', '/pantry/stock', { name: 'Feijão', unit: 'kg', quantity: 1, priceCents: 900, boughtOn: addDays(now, -24) });
  assert.equal(first.status, 201);
  const feijao = first.json.productId;
  assert.equal((await ana.call('GET', '/pantry')).json.products.find((p: any) => p.id === feijao).expectedEndDate, null, 'sem histórico, sem previsão');

  const fin = await ana.call('POST', `/pantry/products/${feijao}/finished`, { on: now });
  assert.equal(fin.json.durationDays, 24);
  assert.equal(fin.json.addedToList, true);

  // Comprar de novo resolve o item que estava na lista.
  const again = await ana.call('POST', '/pantry/stock', { productId: feijao, quantity: 1, priceCents: 950, boughtOn: now });
  assert.equal(again.status, 201);
  assert.equal((await ana.call('GET', '/pantry/shopping')).json.open.some((i: any) => i.name === 'Feijão'), false);

  const product = (await ana.call('GET', '/pantry')).json.products.find((p: any) => p.id === feijao);
  assert.equal(product.avgDurationDays, 24);
  assert.equal(product.expectedEndDate, addDays(now, 24));
  assert.equal(product.daysLeft, 24);
  assert.equal(product.lastPriceCents, 950);
  assert.equal(product.spentCents, 1850);
  assert.equal(product.purchases, 2);
  const month = (await ana.call('GET', '/pantry')).json.spentThisMonthCents;
  assert.ok(month >= 950);
});

test('editar e remover itens da lista; atividade registra a compra', async () => {
  const item = await vini.call('POST', '/pantry/shopping', { name: 'Detergente', quantity: 2 });
  const id = item.json.id;
  assert.equal((await vini.call('PATCH', `/pantry/shopping/${id}`, { quantity: 3, assigneeId: ids.ana, note: 'neutro' })).status, 200);
  const open = (await vini.call('GET', '/pantry/shopping')).json.open.find((i: any) => i.id === id);
  assert.deepEqual([open.quantity, open.assigneeId, open.note], [3, ids.ana, 'neutro']);
  assert.equal((await vini.call('DELETE', `/pantry/shopping/${id}`)).status, 204);
  assert.equal((await vini.call('PATCH', `/pantry/shopping/${id}`, { quantity: 1 })).json.error.code, 'closed');

  const events = (await vini.call('GET', '/activity?limit=100')).json.events.map((e: any) => e.action);
  for (const a of ['shopping.checkout', 'pantry.low', 'pantry.finished', 'pantry.stock', 'vr.tx.create']) assert.ok(events.includes(a), a);
});
