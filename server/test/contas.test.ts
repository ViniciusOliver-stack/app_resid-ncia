import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'casa-test-')), 'casa.db');
const { app } = await import('../src/app.ts');
const { nowIso, run } = await import('../src/db.ts');
const { hashPassword } = await import('../src/security/password.ts');
const { addMonths, currentMonth } = await import('../src/dates.ts');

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
const now = currentMonth();
const next = addMonths(now, 1);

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

const bill = (title: string) => ({
  title, category: 'outros', amountCents: 100000, dueDay: 10, startsOn: `${now}-01`,
  participants: [ids.vini, ids.ana].map((userId) => ({ userId, weight: 1 })),
});
const month = async (m: string) => (await ana.call('GET', `/finance/charges?kind=fixa&month=${m}`)).json.charges as any[];

test('resumo do mês: cada morador vem com números (e não com promessas vazias)', async () => {
  assert.equal((await vini.call('POST', '/bills', bill('Aluguel'))).status, 201);
  const res = await ana.call('GET', `/finance/summary?month=${now}`);
  assert.equal(res.status, 200);
  assert.equal(res.json.members.length, 2);
  for (const m of res.json.members) {
    assert.equal(typeof m.userId, 'number');
    assert.equal(m.owedCents, 50000);
    assert.equal(m.paidCents, 0);
    assert.equal(m.remainingCents, 50000);
    assert.equal(typeof m.creditCents, 'number');
  }
  assert.equal((await ana.call('GET', `/finance/summary?month=${next}`)).status, 200, 'o mês seguinte também responde');
});

test('empurrar o início da conta para o mês seguinte tira a cobrança do mês atual que ninguém pagou', async () => {
  const created = await vini.call('POST', '/bills', bill('Condomínio'));
  const id = created.json.bill.id;
  assert.ok((await month(now)).some((c) => c.title === 'Condomínio'), 'nasceu no mês atual por engano');

  const res = await vini.call('PATCH', `/bills/${id}`, { startsOn: `${next}-01` });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.archivedCharges, 1);
  assert.equal((await month(now)).some((c) => c.title === 'Condomínio'), false, 'sumiu do mês atual');
  assert.ok((await month(next)).some((c) => c.title === 'Condomínio'), 'e continua valendo a partir do mês seguinte');
  assert.equal((await month(now)).some((c) => c.title === 'Condomínio'), false, 'ver o mês de novo não recria a cobrança');
});

test('se a cobrança do mês anterior ao novo início já tem pagamento, ela é mantida e a resposta avisa', async () => {
  const id = (await vini.call('POST', '/bills', bill('Internet'))).json.bill.id;
  const charge = (await month(now)).find((c) => c.title === 'Internet');
  const paid = await ana.call('POST', '/finance/payments', {
    amountCents: 50000, method: 'pix', mode: 'manual', allocations: [{ chargeId: charge.id, amountCents: 50000 }],
  });
  assert.equal(paid.status, 201, JSON.stringify(paid.json));

  const res = await vini.call('PATCH', `/bills/${id}`, { startsOn: `${next}-01` });
  assert.equal(res.json.archivedCharges, 0);
  assert.equal(res.json.keptPaidCharges, 1);
  assert.ok((await month(now)).some((c) => c.title === 'Internet'), 'dinheiro pago não some sozinho');
});

test('o administrador consegue remover a cobrança errada de um mês específico', async () => {
  await vini.call('POST', '/bills', bill('Taxa errada'));
  const charge = (await month(now)).find((c) => c.title === 'Taxa errada');
  assert.equal((await ana.call('DELETE', `/finance/charges/${charge.id}`)).status, 403, 'morador comum não');
  assert.equal((await vini.call('DELETE', `/finance/charges/${charge.id}`)).status, 204);
  assert.equal((await month(now)).some((c) => c.title === 'Taxa errada'), false);
});
