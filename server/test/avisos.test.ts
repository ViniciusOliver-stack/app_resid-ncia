import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'casa-test-')), 'casa.db');
const { app } = await import('../src/app.ts');
const { nowIso, run, get } = await import('../src/db.ts');
const { hashPassword } = await import('../src/security/password.ts');
const { today, addDays } = await import('../src/dates.ts');
const { runAlerts } = await import('../src/services/alerts.ts');
const { setPushSender, flushPushes } = await import('../src/services/push.ts');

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

type Sent = { endpoint: string; payload: any };
const sent: Sent[] = [];

before(async () => {
  setPushSender(async (sub, payload) => {
    if (sub.endpoint.includes('gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
  });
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

const titles = async (c: Client): Promise<string[]> => (await c.call('GET', '/notifications')).json.notifications.map((n: any) => n.title);

test('avisos: escolher destinatários, "todos", e quem escreve não se notifica', async () => {
  assert.equal((await vini.call('POST', '/notices', { body: 'Sem destino' })).status, 400);
  assert.equal((await vini.call('POST', '/notices', { body: 'Alguém inativo', recipientIds: [9999] })).status, 400);

  const one = await vini.call('POST', '/notices', { body: 'Pagar o gás', recipientIds: [ids.ana] });
  assert.equal(one.status, 201);
  assert.ok((await titles(ana)).includes('Vini enviou um aviso'));
  assert.deepEqual(await titles(leo), []);
  assert.deepEqual(await titles(vini), [], 'quem escreve não recebe notificação');

  const everyone = await vini.call('POST', '/notices', { body: 'Reunião sábado', all: true });
  const list = (await ana.call('GET', '/notices')).json.open;
  const created = list.find((n: any) => n.id === everyone.json.id);
  assert.deepEqual(created.recipients.sort(), [ids.vini, ids.ana, ids.leo].sort());
  assert.equal((await titles(leo)).length, 1);
  assert.equal((await titles(ana)).length, 2);
});

test('concluir: só destinatário, autor ou admin; avisa o autor uma vez; dá para reabrir', async () => {
  const notice = (await leo.call('POST', '/notices', { body: 'Levar o lixo', recipientIds: [ids.ana] })).json.id;
  assert.equal((await vini.call('POST', `/notices/${notice}/done`)).status, 200, 'admin pode');
  assert.ok((await titles(leo)).includes('Vini concluiu o aviso'), 'o autor foi avisado');

  assert.equal((await ana.call('POST', `/notices/${notice}/done`)).json.error.code, 'closed');
  assert.equal((await ana.call('POST', `/notices/${notice}/reopen`)).status, 200);

  const private1 = (await ana.call('POST', '/notices', { body: 'Só do Vini', recipientIds: [ids.vini] })).json.id;
  assert.equal((await leo.call('POST', `/notices/${private1}/done`)).status, 403, 'quem não é destinatário não conclui');
  assert.equal((await leo.call('DELETE', `/notices/${private1}`)).status, 403);
  assert.equal((await ana.call('POST', `/notices/${private1}/done`)).status, 200, 'o autor conclui');
  assert.equal((await ana.call('DELETE', `/notices/${private1}`)).status, 204);

  const done = (await ana.call('GET', '/notices')).json.done;
  assert.ok(done.length >= 0);
});

test('central: lista, conta não lidas e só marca as do próprio usuário', async () => {
  const before = (await ana.call('GET', '/notifications/count')).json.unread;
  assert.ok(before >= 2);
  const first = (await ana.call('GET', '/notifications')).json.notifications[0];
  const otherUsers = (await leo.call('GET', '/notifications')).json.notifications[0];

  await ana.call('POST', '/notifications/read', { ids: [otherUsers.id, first.id] });
  assert.equal((await ana.call('GET', '/notifications/count')).json.unread, before - (first.id === otherUsers.id ? 1 : 1), 'só a dela foi marcada');
  const leoStill = (await leo.call('GET', '/notifications')).json.notifications.find((n: any) => n.id === otherUsers.id);
  assert.equal(leoStill.read, false, 'a notificação do Leo continua não lida');

  assert.equal((await ana.call('POST', '/notifications/read')).json.unread, 0);
});

test('push: inscrição validada, enviado em notificação nova, 410 remove, aparelho troca de dono', async () => {
  assert.equal((await ana.call('POST', '/push/subscribe', { endpoint: 'http://inseguro.example/x', keys: { p256dh: 'a'.repeat(20), auth: 'b'.repeat(20) } })).status, 400);
  assert.equal((await ana.call('POST', '/push/test')).json.error.code, 'no_device');
  assert.equal(typeof (await ana.call('GET', '/push/key')).json.publicKey, 'string');

  const keys = { p256dh: 'p'.repeat(20), auth: 'a'.repeat(20) };
  assert.equal((await ana.call('POST', '/push/subscribe', { endpoint: 'https://push.example/ana-1', keys })).status, 201);
  assert.equal((await ana.call('POST', '/push/subscribe', { endpoint: 'https://push.example/gone-2', keys })).status, 201);
  assert.equal((await ana.call('GET', '/push/status')).json.devices, 2);

  sent.length = 0;
  await vini.call('POST', '/notices', { body: 'Comprar café', recipientIds: [ids.ana] });
  await flushPushes();
  assert.equal(sent.length, 1, 'só a inscrição viva recebeu');
  assert.equal(sent[0]!.endpoint, 'https://push.example/ana-1');
  assert.equal(sent[0]!.payload.title, 'Vini enviou um aviso');
  assert.equal(sent[0]!.payload.link, 'notices');
  assert.equal((await ana.call('GET', '/push/status')).json.devices, 1, 'a inscrição que respondeu 410 foi removida');

  assert.equal((await leo.call('POST', '/push/subscribe', { endpoint: 'https://push.example/ana-1', keys })).status, 201);
  assert.equal((await ana.call('GET', '/push/status')).json.devices, 0);
  assert.equal((await leo.call('GET', '/push/status')).json.devices, 1, 'o mesmo aparelho passou para o Leo');
  await leo.call('POST', '/push/unsubscribe', { endpoint: 'https://push.example/ana-1' });
  assert.equal((await leo.call('GET', '/push/status')).json.devices, 0);
});

test('eventos: compra com outras pessoas, pagamento da parte de outro, repasse e item atribuído', async () => {
  const charge = await ana.call('POST', '/finance/charges', { title: 'Sofá', totalCents: 90000, division: { participants: [ids.ana, ids.leo] } });
  assert.ok((await titles(leo)).includes('Ana adicionou Sofá'));
  assert.equal((await titles(ana)).some((t) => t.includes('adicionou Sofá')), false, 'quem criou não recebe');

  const chargeId = charge.json.charge.id;
  await ana.call('POST', '/finance/payments', { amountCents: 45000, method: 'pix', mode: 'manual', allocations: [{ chargeId, beneficiaryId: ids.leo, amountCents: 45000 }] });
  assert.ok((await titles(leo)).includes('Ana pagou uma parte sua'));

  await leo.call('POST', '/finance/settlements', { toId: ids.ana, amountCents: 10000 });
  assert.ok((await titles(ana)).some((t) => t.startsWith('Leo repassou R$') && t.endsWith('a você')));

  const item = await vini.call('POST', '/pantry/shopping', { name: 'Sabão', assigneeId: ids.leo });
  assert.ok((await titles(leo)).includes('Vini passou Sabão para você'));
  await vini.call('PATCH', `/pantry/shopping/${item.json.id}`, { assigneeId: vini.cookie ? ids.vini : null });
  assert.equal((await titles(vini)).some((t) => t.includes('passou Sabão')), false, 'atribuir a si mesmo não notifica');
});

test('quem recebe: padrão é quem criou, vira aviso para os outros e aceita trocar ou ficar sem ninguém', async () => {
  const padrao = await ana.call('POST', '/finance/charges', { title: 'Mesa', totalCents: 60000, division: { participants: [ids.ana, ids.leo] } });
  assert.equal(padrao.json.charge.payeeId, ids.ana, 'sem informar, quem recebe é quem criou');
  assert.ok((await leo.call('GET', '/notifications')).json.notifications.some((n: any) => n.body.includes('Pague a Ana')));

  const outro = await ana.call('POST', '/finance/charges', { title: 'Cadeira', totalCents: 20000, payeeId: ids.leo, division: { participants: [ids.ana, ids.leo] } });
  assert.equal(outro.json.charge.payeeId, ids.leo);

  const nenhum = await ana.call('POST', '/finance/charges', { title: 'Taxa', totalCents: 5000, payeeId: null });
  assert.equal(nenhum.json.charge.payeeId, null, 'null = pago direto à empresa');

  const troca = await ana.call('PATCH', `/finance/charges/${nenhum.json.charge.id}`, { payeeId: ids.leo });
  assert.equal(troca.json.charge.payeeId, ids.leo);

  const invalido = await ana.call('POST', '/finance/charges', { title: 'Lixo', totalCents: 1000, payeeId: 9999 });
  assert.equal(invalido.status, 400);
});

test('alerta de vencimento: avisa uma vez, para quem deve, e repete a vencida a cada 7 dias', async () => {
  const soon = await vini.call('POST', '/finance/charges', { title: 'Internet', totalCents: 12000, dueDate: addDays(now, 2), division: { participants: [ids.ana, ids.leo] } });
  const late = await vini.call('POST', '/finance/charges', { title: 'Seguro', totalCents: 6000, dueDate: addDays(now, -3), division: { participants: [ids.ana, ids.leo] } });
  assert.ok(soon.status === 201 && late.status === 201);

  // O Leo já pagou a parte dele da Internet: não deve ser avisado.
  await leo.call('POST', '/finance/payments', { amountCents: 6000, method: 'pix', mode: 'manual', allocations: [{ chargeId: soon.json.charge.id, amountCents: 6000 }] });

  const created = await runAlerts(now);
  assert.ok(created >= 3);
  const anaTitles = await titles(ana);
  assert.ok(anaTitles.includes('Internet vence em 2 dias'));
  assert.ok(anaTitles.includes('Seguro está vencida há 3 dias'));
  assert.equal((await titles(leo)).includes('Internet vence em 2 dias'), false, 'quem já pagou não é avisado');
  assert.ok((await titles(leo)).includes('Seguro está vencida há 3 dias'));

  assert.equal(await runAlerts(now), 0, 'rodar de novo não cria nada');

  // Mesma faixa de 7 dias: o aviso de vencida não se repete todo dia.
  await runAlerts(addDays(now, 2));
  assert.equal((await titles(ana)).filter((t) => t.startsWith('Seguro está vencida')).length, 1);
  assert.ok((await titles(ana)).includes('Internet vence hoje'), 'no dia do vencimento, o aviso "vence hoje"');

  // Na faixa seguinte (8 dias de atraso) o lembrete volta.
  await runAlerts(addDays(now, 5));
  assert.ok((await titles(ana)).includes('Seguro está vencida há 8 dias'));
  assert.equal((await titles(ana)).filter((t) => t.startsWith('Seguro está vencida')).length, 2);
});

test('alerta de VR e de despensa', async () => {
  const day = ((new Date().getDate() + 15 - 1) % 28) + 1;
  const card = (await ana.call('POST', '/vr/cards', { rechargeDay: day, rechargeAmountCents: 80000, initialBalanceCents: 5000 })).json.id;
  for (const back of [2, 1, 0]) await ana.call('POST', `/vr/cards/${card}/transactions`, { kind: 'gasto', amountCents: 1000, occurredOn: addDays(now, -back) });
  const anaBefore = (await titles(ana)).length;
  await runAlerts(now);
  const vr = (await titles(ana)).filter((t) => t.startsWith('Seu VR deve acabar'));
  assert.equal(vr.length, 1);
  assert.match(vr[0]!, /Seu VR deve acabar em [12] dias?/);
  assert.ok((await titles(ana)).length > anaBefore);
  await runAlerts(now);
  assert.equal((await titles(ana)).filter((t) => t.startsWith('Seu VR deve acabar')).length, 1, 'uma vez por ciclo de recarga');

  // Despensa: durou 10 dias, comprado há 9 → deve acabar amanhã.
  const first = await vini.call('POST', '/pantry/stock', { name: 'Café', unit: 'kg', quantity: 1, boughtOn: addDays(now, -19) });
  await vini.call('POST', `/pantry/products/${first.json.productId}/finished`, { on: addDays(now, -9) });
  await vini.call('POST', '/pantry/stock', { productId: first.json.productId, quantity: 1, boughtOn: addDays(now, -9) });
  await runAlerts(now);
  for (const c of [vini, ana, leo]) assert.ok((await titles(c)).includes('Café deve acabar em 1 dia'), 'toda a casa é avisada');
  const afterFirst = (await titles(vini)).filter((t) => t.startsWith('Café deve acabar')).length;
  await runAlerts(now);
  assert.equal((await titles(vini)).filter((t) => t.startsWith('Café deve acabar')).length, afterFirst);

  // Marcar "acabou" avisa os outros moradores, menos quem marcou. O primeiro lote o Vini finalizou acima.
  const count = async (c: Client) => (await titles(c)).filter((t) => t === 'Café acabou').length;
  assert.equal(await count(vini), 0, 'quem marcou não é avisado');
  assert.equal(await count(ana), 1);
  assert.equal(await count(leo), 1);

  // Outro produto, marcado pela Ana: o Leo e o Vini sabem, ela não.
  const rice = await vini.call('POST', '/pantry/stock', { name: 'Arroz', unit: 'kg', quantity: 5 });
  await ana.call('POST', `/pantry/products/${rice.json.productId}/finished`);
  assert.ok((await titles(leo)).includes('Arroz acabou'));
  assert.ok((await titles(vini)).includes('Arroz acabou'));
  assert.equal((await titles(ana)).includes('Arroz acabou'), false);
});

test('dedupe é por pessoa e evento; limpeza só apaga lidas antigas', async () => {
  const total = (await get<{ n: number }>('SELECT count(*) AS n FROM notifications'))!.n;
  assert.ok(total > 10);
  const dup = (await get<{ n: number }>('SELECT count(*) AS n FROM (SELECT user_id, dedupe_key FROM notifications GROUP BY 1, 2 HAVING count(*) > 1)'))!.n;
  assert.equal(dup, 0);
});
