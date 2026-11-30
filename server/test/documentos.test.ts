import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'casa-test-')), 'casa.db');
const { app } = await import('../src/app.ts');
const { nowIso, run, all } = await import('../src/db.ts');
const { hashPassword } = await import('../src/security/password.ts');
const { today, addDays } = await import('../src/dates.ts');
const { parseBoletoCode, dueFromFactor, setDocumentReader } = await import('../src/services/documents.ts');
const { purgeOrphanAttachments } = await import('../src/services/attachments.ts');

const ORIGIN = 'http://localhost:5173';
const PASSWORD = 'girafa-lilas-toca-violao-77';

class Client {
  cookie = '';
  async call(method: string, path: string, body?: unknown) {
    const res = await this.raw(method, path, body);
    const json = res.status === 204 ? null : await res.json();
    return { status: res.status, json: json as any };
  }
  async raw(method: string, path: string, body?: unknown) {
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
    return res;
  }
}

const ana = new Client();
const leo = new Client();
const bia = new Client();
const ids = { ana: 0, leo: 0, bia: 0 };

// Uma "foto" mínima: começa com a assinatura de um JPEG e passa do tamanho mínimo aceito.
const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 9)]);
const PHOTO = { mime: 'image/jpeg', data: jpegBytes.toString('base64') };

before(async () => {
  const hash = await hashPassword(PASSWORD);
  const add = async (u: string, role: string, color: string) =>
    (await run(`INSERT INTO users (username, display_name, role, color, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)`,
      u, u[0]!.toUpperCase() + u.slice(1), role, color, hash, nowIso())).id;
  ids.ana = await add('ana', 'admin', 'purple');
  ids.leo = await add('leo', 'member', 'emerald');
  ids.bia = await add('bia', 'member', 'amber');
  for (const [client, name] of [[ana, 'ana'], [leo, 'leo'], [bia, 'bia']] as const) {
    assert.equal((await client.call('POST', '/auth/login', { username: name, password: PASSWORD })).status, 200);
  }
});

// ───────────── Linha digitável, calculada por um código independente do que está em src/

const check10 = (s: string): number => {
  let sum = 0;
  [...s].reverse().forEach((ch, i) => {
    const p = Number(ch) * (i % 2 === 0 ? 2 : 1);
    sum += Math.floor(p / 10) + (p % 10);
  });
  return (10 - (sum % 10)) % 10;
};
const check11 = (s: string): number => {
  let sum = 0;
  [...s].reverse().forEach((ch, i) => { sum += Number(ch) * ((i % 8) + 2); });
  const r = 11 - (sum % 11);
  return r > 9 ? 1 : r;
};

/** Monta a linha digitável de 47 dígitos de um boleto bancário. */
function bancario(factor: number, cents: number): string {
  const free = '1234567890123456789012345';
  const body = `0019${String(factor).padStart(4, '0')}${String(cents).padStart(10, '0')}${free}`;
  const dv = check11(body);
  const f1 = `0019${free.slice(0, 5)}`;
  const f2 = free.slice(5, 15);
  const f3 = free.slice(15, 25);
  return `${f1}${check10(f1)}${f2}${check10(f2)}${f3}${check10(f3)}${dv}${String(factor).padStart(4, '0')}${String(cents).padStart(10, '0')}`;
}

/** Monta a linha de 48 dígitos de uma conta de consumo (valor efetivo, módulo 10). */
function convenio(cents: number): string {
  const rest = `${String(cents).padStart(11, '0')}${'12345678901234567890123456789'}`;
  const barcode = `816${check10(`816${rest}`)}${rest}`;
  const blocks = [0, 11, 22, 33].map((i) => barcode.slice(i, i + 11));
  return blocks.map((b) => `${b}${check10(b)}`).join('');
}

const factorFor = (date: string): number => {
  const days = Math.round((Date.parse(date) - Date.parse('2025-02-22')) / 86_400_000);
  return 1000 + days;
};

test('linha digitável do boleto: valor e vencimento saem do cálculo e o dígito verificador barra erros', () => {
  const due = addDays(today(), 12);
  const line = bancario(factorFor(due), 24590);
  assert.equal(line.length, 47);
  assert.deepEqual(parseBoletoCode(line), { kind: 'bancario', amountCents: 24590, dueDate: due });
  assert.deepEqual(parseBoletoCode(`${line.slice(0, 5)}.${line.slice(5, 10)} ${line.slice(10)}`)?.amountCents, 24590, 'aceita pontos e espaços');

  const tampered = line.slice(0, 40) + (line[40] === '1' ? '2' : '1') + line.slice(41);
  assert.equal(parseBoletoCode(tampered), null, 'um dígito trocado invalida a linha');
  assert.equal(parseBoletoCode(line.slice(0, 46)), null, 'faltando dígito');
  assert.equal(parseBoletoCode('123'), null);

  const open = bancario(0, 0);
  assert.deepEqual(parseBoletoCode(open), { kind: 'bancario', amountCents: null, dueDate: null }, 'sem valor nem vencimento na linha');
});

test('conta de consumo (48 dígitos): lê o valor; o vencimento fica com a leitura da imagem', () => {
  const line = convenio(18735);
  assert.equal(line.length, 48);
  assert.deepEqual(parseBoletoCode(line), { kind: 'convenio', amountCents: 18735, dueDate: null });
  assert.equal(parseBoletoCode(line.slice(0, 47) + (line[47] === '3' ? '4' : '3')), null);
});

test('fator de vencimento: entende o contador antigo e o reiniciado em 2025', () => {
  assert.equal(dueFromFactor(factorFor('2026-12-10'), '2026-11-29'), '2026-12-10');
  assert.equal(dueFromFactor(4000, '2008-10-20'), '2008-09-19', 'contador antigo');
  assert.equal(dueFromFactor(999, '2026-11-29'), null);
});

// ───────────── Boleto por foto

test('ler o boleto: o valor da linha digitável vence o que a IA leu na imagem e a foto fica guardada só para quem enviou', async () => {
  const due = addDays(today(), 9);
  setDocumentReader(async (kind) => {
    assert.equal(kind, 'boleto');
    return { title: 'Enel — luz', beneficiary: 'ENEL DISTRIBUICAO', amountCents: 99999, dueDate: '2030-01-01', code: bancario(factorFor(due), 24590), category: 'consumo' };
  });
  const res = await ana.call('POST', '/finance/scan/boleto', { image: PHOTO });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.amountCents, 24590, 'valor calculado');
  assert.equal(res.json.dueDate, due, 'vencimento calculado');
  assert.equal(res.json.fromCode, true);
  assert.equal(res.json.codeInvalid, false);
  assert.equal(res.json.title, 'Enel — luz');
  assert.ok(res.json.attachmentId > 0);

  const mine = await ana.raw('GET', `/attachments/${res.json.attachmentId}`);
  assert.equal(mine.status, 200);
  assert.equal(mine.headers.get('content-type'), 'image/jpeg');
  assert.equal(mine.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await mine.arrayBuffer()), jpegBytes, 'devolve exatamente a foto enviada');
  assert.equal((await leo.raw('GET', `/attachments/${res.json.attachmentId}`)).status, 404, 'enquanto não é usada, só o autor vê');
  assert.equal((await new Client().raw('GET', `/attachments/${res.json.attachmentId}`)).status, 401, 'sem login, nada');
});

test('linha digitável com dígito errado: usa a leitura da imagem e avisa', async () => {
  const line = bancario(factorFor(addDays(today(), 5)), 10000);
  // Troca o dígito verificador geral (posição 32): com certeza não bate, em qualquer data.
  const bad = line.slice(0, 32) + (line[32] === '1' ? '2' : '1') + line.slice(33);
  setDocumentReader(async () => ({ title: 'Boleto', amountCents: 10000, dueDate: addDays(today(), 5), code: bad, category: 'outros' }));
  const res = await ana.call('POST', '/finance/scan/boleto', { image: PHOTO });
  assert.equal(res.json.fromCode, false);
  assert.equal(res.json.codeInvalid, true);
  assert.equal(res.json.amountCents, 10000);
});

test('criar item com o boleto: a foto vira comprovante visível para todos os moradores', async () => {
  setDocumentReader(async () => ({ title: 'Internet', amountCents: 12000, dueDate: addDays(today(), 3), code: null, category: 'assinatura' }));
  const scan = await ana.call('POST', '/finance/scan/boleto', { image: PHOTO });
  const attachmentId = scan.json.attachmentId;

  const created = await ana.call('POST', '/finance/charges', {
    title: 'Internet', totalCents: 12000, dueDate: addDays(today(), 3), attachmentId, division: { participants: [ids.ana, ids.leo] },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal(created.json.charge.attachmentId, attachmentId);

  assert.equal((await leo.raw('GET', `/attachments/${attachmentId}`)).status, 200, 'qualquer morador vê o comprovante');
  assert.equal((await bia.raw('GET', `/attachments/${attachmentId}`)).status, 200, 'inclusive quem não divide a conta');

  const again = await ana.call('POST', '/finance/charges', { title: 'Outro', totalCents: 5000, attachmentId });
  assert.equal(again.status, 409, 'a mesma foto não vale para dois itens');
  assert.equal((await all<{ n: number }>(`SELECT count(*) AS n FROM charges WHERE title = 'Outro'`))[0]!.n, 0, 'e o item não é criado');
});

test('ninguém usa a foto de outra pessoa nem de outro tipo', async () => {
  setDocumentReader(async () => ({ title: 'Gás', amountCents: 9000, code: null }));
  const scan = await ana.call('POST', '/finance/scan/boleto', { image: PHOTO });
  const theirs = await leo.call('POST', '/finance/charges', { title: 'Roubo', totalCents: 9000, attachmentId: scan.json.attachmentId });
  assert.equal(theirs.status, 400, 'a foto é da Ana');

  const payment = await ana.call('POST', '/finance/payments', { amountCents: 9000, method: 'pix', mode: 'credit', attachmentId: scan.json.attachmentId });
  assert.equal(payment.status, 400, 'foto de boleto não serve como comprovante de pagamento');
  assert.equal((await all<{ n: number }>('SELECT count(*) AS n FROM payments'))[0]!.n, 0, 'e o pagamento não é registrado');
});

test('boleto em PDF entra e fica guardado como PDF; XML não vale para boleto', async () => {
  setDocumentReader(async () => ({ title: 'Luz', amountCents: 9000, code: null }));
  const pdf = { mime: 'application/pdf', data: Buffer.concat([Buffer.from('%PDF-1.7 '), Buffer.alloc(400, 3)]).toString('base64') };
  const res = await ana.call('POST', '/finance/scan/boleto', { image: pdf });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const file = await ana.raw('GET', `/attachments/${res.json.attachmentId}`);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.equal((await ana.call('POST', '/finance/scan/boleto', { image: { mime: 'text/xml', data: pdf.data } })).status, 400);
  assert.equal((await ana.call('POST', '/finance/scan/boleto', { image: { mime: 'application/pdf', data: PHOTO.data } })).status, 400, 'conteúdo que não é PDF é recusado');
});

test('só imagem de verdade entra: HTML ou texto com tipo trocado é recusado', async () => {
  setDocumentReader(async () => ({ title: 'x', code: null }));
  const fake = { mime: 'image/jpeg', data: Buffer.from('<script>alert(1)</script>'.repeat(20)).toString('base64') };
  assert.equal((await ana.call('POST', '/finance/scan/boleto', { image: fake })).status, 400);
  assert.equal((await ana.call('POST', '/finance/scan/boleto', { image: { mime: 'image/gif', data: PHOTO.data } })).status, 400);
  assert.equal((await ana.call('POST', '/finance/scan/boleto', {})).status, 400);
});

test('conta de valor variável: o boleto do mês gera a cobrança já com a foto anexada', async () => {
  const bill = await ana.call('POST', '/bills', {
    title: 'Luz', category: 'consumo', amountCents: null, dueDay: 20, participants: [ids.ana, ids.leo].map((userId) => ({ userId, weight: 1 })),
  });
  assert.equal(bill.status, 201, JSON.stringify(bill.json));
  setDocumentReader(async () => ({ title: 'Enel', amountCents: 21000, code: null, category: 'consumo' }));
  const scan = await ana.call('POST', '/finance/scan/boleto', { image: PHOTO });

  const month = today().slice(0, 7);
  const set = await ana.call('POST', `/bills/${bill.json.bill.id}/charge`, { month, amountCents: 21000, attachmentId: scan.json.attachmentId });
  assert.equal(set.status, 201, JSON.stringify(set.json));
  const luz = (await ana.call('GET', `/finance/charges?month=${month}`)).json.charges.find((c: any) => c.title === 'Luz');
  assert.equal(luz.attachmentId, scan.json.attachmentId);
});

test('anexar depois: quem divide a conta ou o admin anexa; quem não tem relação não', async () => {
  const charge = (await ana.call('POST', '/finance/charges', { title: 'Água', totalCents: 8000, division: { participants: [ids.ana, ids.leo] } })).json.charge;
  setDocumentReader(async () => ({ title: 'Água', amountCents: 8000, code: null }));
  const fromLeo = await leo.call('POST', '/finance/scan/boleto', { image: PHOTO });
  assert.equal((await leo.call('POST', `/finance/charges/${charge.id}/attachment`, { attachmentId: fromLeo.json.attachmentId })).status, 200, 'o Leo divide a conta');

  const fromBia = await bia.call('POST', '/finance/scan/boleto', { image: PHOTO });
  assert.equal((await bia.call('POST', `/finance/charges/${charge.id}/attachment`, { attachmentId: fromBia.json.attachmentId })).status, 403, 'a Bia não tem relação com a conta');
  const after = (await ana.call('GET', '/finance/charges?kind=compra')).json.charges.find((c: any) => c.id === charge.id);
  assert.equal(after.attachmentId, fromLeo.json.attachmentId);
});

// ───────────── Comprovante por foto

test('comprovante: lê valor, data e método; data futura é descartada; a foto fica no pagamento', async () => {
  setDocumentReader(async (kind) => {
    assert.equal(kind, 'comprovante');
    return { amountCents: 125000, paidOn: addDays(today(), 30), method: 'pix', payerName: 'ANA SILVA', recipientName: 'IMOBILIARIA XYZ', description: 'aluguel' };
  });
  const scan = await ana.call('POST', '/finance/scan/comprovante', { image: PHOTO });
  assert.equal(scan.status, 200, JSON.stringify(scan.json));
  assert.equal(scan.json.amountCents, 125000);
  assert.equal(scan.json.paidOn, null, 'comprovante não tem data no futuro');
  assert.equal(scan.json.recipientName, 'IMOBILIARIA XYZ');

  const paid = await ana.call('POST', '/finance/payments', { amountCents: 125000, method: 'pix', mode: 'credit', attachmentId: scan.json.attachmentId });
  assert.equal(paid.status, 201, JSON.stringify(paid.json));
  const list = (await leo.call('GET', '/finance/payments')).json.payments;
  const mine = list.find((p: any) => p.id === paid.json.paymentId);
  assert.equal(mine.attachmentId, scan.json.attachmentId, 'todos veem que há comprovante');
  assert.equal((await leo.raw('GET', `/attachments/${scan.json.attachmentId}`)).status, 200);
});

test('fotos nunca usadas são apagadas depois de 2 dias; as ligadas ficam', async () => {
  const orphan = (await run(`INSERT INTO attachments (kind, mime, size_bytes, data, uploaded_by, created_at) VALUES ('boleto', 'image/jpeg', 4, ?, ?, ?)`,
    Buffer.from([0xff, 0xd8, 0xff, 1]), ids.ana, new Date(Date.now() - 3 * 86_400_000).toISOString())).id;
  const recent = (await run(`INSERT INTO attachments (kind, mime, size_bytes, data, uploaded_by, created_at) VALUES ('boleto', 'image/jpeg', 4, ?, ?, ?)`,
    Buffer.from([0xff, 0xd8, 0xff, 2]), ids.ana, nowIso())).id;
  const removed = await purgeOrphanAttachments();
  assert.ok(removed >= 1);
  const left = (await all<{ id: number }>('SELECT id FROM attachments')).map((r) => r.id);
  assert.equal(left.includes(orphan), false, 'a antiga sem uso saiu');
  assert.equal(left.includes(recent), true, 'a recente fica (a pessoa ainda pode estar conferindo)');
  assert.ok((await all<{ n: number }>('SELECT count(*) AS n FROM charges WHERE attachment_id IS NOT NULL'))[0]!.n >= 1);
  assert.equal((await all<{ n: number }>(`SELECT count(*) AS n FROM charges c WHERE attachment_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.id = c.attachment_id)`))[0]!.n, 0, 'nenhuma ligada foi apagada');
});

test('o limite de leituras vale para boletos e comprovantes também', async () => {
  setDocumentReader(async () => ({ title: 'x', code: null }));
  let blocked = 0;
  for (let i = 0; i < 24; i++) if ((await bia.call('POST', '/finance/scan/boleto', { image: PHOTO })).status === 429) blocked++;
  assert.ok(blocked >= 3, `esperava bloqueio depois de 20 leituras, bloqueou ${blocked}`);
  setDocumentReader(undefined);
});
