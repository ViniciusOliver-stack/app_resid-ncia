import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'casa-test-')), 'casa.db');
process.env.GEMINI_API_KEY = 'chave-de-teste';
process.env.GEMINI_MODEL = 'modelo-de-teste';
const { app } = await import('../src/app.ts');
const { nowIso, run, all } = await import('../src/db.ts');
const { hashPassword } = await import('../src/security/password.ts');
const { today } = await import('../src/dates.ts');
const { similarity, bestProduct } = await import('../src/services/receipt.ts');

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

const ana = new Client();
const leo = new Client();
const ids = { ana: 0, leo: 0 };

// Foto falsa: só precisa ser base64 válido e passar do tamanho mínimo.
const PHOTO = { mime: 'image/jpeg', data: Buffer.alloc(300, 7).toString('base64') };

// Resposta falsa do Gemini e registro do que foi enviado a ele.
const realFetch = globalThis.fetch;
let sent: { url: string; headers: Record<string, string>; body: any }[] = [];
let geminiAnswer: unknown = {};
let geminiStatus = 200;
let listed: string[] = [];
let modelList: string[] = [];

before(async () => {
  const hash = await hashPassword(PASSWORD);
  const add = async (u: string, role: string, color: string) =>
    (await run(`INSERT INTO users (username, display_name, role, color, password_hash, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)`,
      u, u[0]!.toUpperCase() + u.slice(1), role, color, hash, nowIso())).id;
  ids.ana = await add('ana', 'admin', 'purple');
  ids.leo = await add('leo', 'member', 'emerald');
  for (const [client, name] of [[ana, 'ana'], [leo, 'leo']] as const) {
    assert.equal((await client.call('POST', '/auth/login', { username: name, password: PASSWORD })).status, 200);
  }

  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    if (!url.startsWith('https://generativelanguage.googleapis.com/')) return realFetch(input as string, init);
    if (init?.method !== 'POST') { // listagem de modelos (descoberta automática)
      listed.push(url);
      return Response.json({ models: modelList.map((name) => ({ name: 'models/' + name, supportedGenerationMethods: ['generateContent'] })) });
    }
    sent.push({ url, headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
    if (geminiStatus === 404 && modelList.some((m) => url.includes(m + ':'))) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(geminiAnswer) }] } }] });
    if (geminiStatus !== 200) return new Response('erro', { status: geminiStatus });
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(geminiAnswer) }] } }] });
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
});

test('semelhança de nomes: acha o produto parecido e não confunde os diferentes', () => {
  assert.equal(similarity('Arroz Tio João 5kg', 'ARROZ TIO JOAO 5KG'), 1, 'ignora maiúsculas e acentos');
  assert.ok(similarity('Leite Integral 1L', 'Leite Integral') >= 0.6);
  assert.ok(similarity('Leite Integral', 'Leite em Pó') < 0.6);
  const products = [{ id: 1, name: 'Arroz' }, { id: 2, name: 'Feijão Preto' }];
  assert.equal(bestProduct('Feijao preto', products)?.id, 2);
  assert.equal(bestProduct('Detergente', products), undefined);
});

test('ler a nota: envia todas as fotos ao Gemini com a chave no cabeçalho e devolve a sugestão, sem gravar nada', async () => {
  await ana.call('POST', '/pantry/stock', { name: 'Feijão Preto', unit: 'kg', quantity: 1, priceCents: 900 });
  geminiAnswer = {
    store: 'Mercado Bom Preço', date: '2026-11-20', totalCents: 4180,
    items: [
      { name: 'Feijão Preto 1kg', quantity: 2, unit: 'un', totalCents: 1800 },
      { name: 'Banana prata', quantity: 1.25, unit: 'kg', totalCents: 1250 },
      { name: 'Café Pilão 500g', quantity: 1, unit: 'pct', totalCents: null },
    ],
  };
  sent = [];
  const before = (await all<{ n: number }>('SELECT count(*) AS n FROM pantry_lots'))[0]!.n;

  const res = await ana.call('POST', '/pantry/scan', { images: [PHOTO, PHOTO] });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.equal(res.json.store, 'Mercado Bom Preço');
  assert.equal(res.json.totalCents, 4180);
  assert.equal(res.json.items.length, 3);
  assert.equal(res.json.items[0].productName, 'Feijão Preto', 'reconhece o produto que já existe');
  assert.equal(res.json.items[1].productId, null, 'banana é produto novo');
  assert.equal(res.json.items[2].totalCents, null, 'valor ilegível fica em branco');

  assert.equal(sent.length, 1);
  assert.ok(sent[0]!.url.includes('modelo-de-teste:generateContent'));
  assert.equal(sent[0]!.headers['x-goog-api-key'], 'chave-de-teste');
  const parts = sent[0]!.body.contents[0].parts;
  assert.equal(parts.filter((p: any) => p.inlineData).length, 2, 'as duas fotos foram enviadas');
  assert.equal(sent[0]!.body.generationConfig.responseMimeType, 'application/json');

  assert.equal((await all<{ n: number }>('SELECT count(*) AS n FROM pantry_lots'))[0]!.n, before, 'ler não grava nada');
});

test('conferir e gravar: cria produtos novos, lotes e desconta do VR, tudo junto', async () => {
  const card = (await ana.call('POST', '/vr/cards', { rechargeDay: 5, rechargeAmountCents: 0, initialBalanceCents: 100000 })).json.id;
  await ana.call('POST', '/pantry/shopping', { name: 'Banana prata', quantity: 2 });

  const res = await ana.call('POST', '/pantry/receipt', {
    store: 'Mercado Bom Preço', boughtOn: today(), vrCardId: card,
    items: [
      { name: 'Feijão Preto', quantity: 2, priceCents: 1800 },
      { name: 'Banana prata', unit: 'kg', quantity: 1.25, priceCents: 1250 },
      { name: 'Café Pilão 500g', unit: 'pct', quantity: 1, priceCents: 1130 },
    ],
  });
  assert.equal(res.status, 201, JSON.stringify(res.json));
  assert.equal(res.json.count, 3);
  assert.equal(res.json.totalCents, 4180);
  assert.equal(res.json.newProducts, 1, 'só o café é novo: o feijão já existia e a banana entrou antes pela lista');

  const vr = (await ana.call('GET', '/vr')).json.cards.find((c: any) => c.id === card);
  assert.equal(vr.balanceCents, 100000 - 4180);
  const shopping = (await ana.call('GET', '/pantry/shopping')).json.open;
  assert.equal(shopping.some((i: any) => i.name === 'Banana prata'), false, 'a banana saiu da lista de compras');
  const products = (await ana.call('GET', '/pantry')).json.products;
  assert.equal(products.find((p: any) => p.name === 'Café Pilão 500g').onHand, 1);
  assert.equal(products.find((p: any) => p.name === 'Café Pilão 500g').unit, 'pct', 'produto novo nasce com a unidade lida');
});

test('gravar a nota é tudo ou nada: um item inválido desfaz os outros', async () => {
  const lots = (await all<{ n: number }>('SELECT count(*) AS n FROM pantry_lots'))[0]!.n;
  const res = await ana.call('POST', '/pantry/receipt', {
    items: [{ name: 'Sal', quantity: 1, priceCents: 300 }, { productId: 99999, quantity: 1, priceCents: 100 }],
  });
  assert.equal(res.status, 404);
  assert.equal((await all<{ n: number }>('SELECT count(*) AS n FROM pantry_lots'))[0]!.n, lots);
  assert.equal((await all<{ n: number }>(`SELECT count(*) AS n FROM products WHERE name = 'Sal'`))[0]!.n, 0, 'o produto "Sal" também não ficou');
});

test('VR: não deixa gastar o cartão de outra pessoa nem item sem valor', async () => {
  const card = (await all<{ id: number }>('SELECT id FROM vr_cards'))[0]!.id;
  const other = await leo.call('POST', '/pantry/receipt', { vrCardId: card, items: [{ name: 'Sal', quantity: 1, priceCents: 300 }] });
  assert.equal(other.status, 403);
  const noPrice = await ana.call('POST', '/pantry/receipt', { vrCardId: card, items: [{ name: 'Sal', quantity: 1 }] });
  assert.equal(noPrice.status, 400);
});

test('entradas inválidas: sem foto, foto demais, tipo errado e texto que não é imagem', async () => {
  assert.equal((await ana.call('POST', '/pantry/scan', { images: [] })).status, 400);
  assert.equal((await ana.call('POST', '/pantry/scan', { images: Array(5).fill(PHOTO) })).status, 400);
  assert.equal((await ana.call('POST', '/pantry/scan', { images: [{ mime: 'text/html', data: PHOTO.data }] })).status, 400);
  assert.equal((await ana.call('POST', '/pantry/scan', { images: [{ mime: 'image/jpeg', data: '<script>'.repeat(30) }] })).status, 400);
  assert.equal((await new Client().call('POST', '/pantry/scan', { images: [PHOTO] })).status, 401);
});

test('falhas do Gemini viram mensagens claras e não derrubam o app', async () => {
  geminiStatus = 429;
  const quota = await ana.call('POST', '/pantry/scan', { images: [PHOTO] });
  assert.equal(quota.status, 429);
  assert.equal(quota.json.error.code, 'scan_quota');

  geminiStatus = 404;
  modelList = [];
  assert.equal((await ana.call('POST', '/pantry/scan', { images: [PHOTO] })).json.error.code, 'scan_model');

  // Modelo fora do ar, mas há um novo na lista do Google: o app troca sozinho e a leitura funciona.
  modelList = ['gemini-2.0-flash', 'gemini-9.5-flash', 'gemini-9.5-flash-lite', 'gemini-9.9-flash-preview'];
  geminiAnswer = { items: [] };
  sent = [];
  assert.equal((await ana.call('POST', '/pantry/scan', { images: [PHOTO] })).status, 200);
  assert.ok(sent.at(-1)!.url.includes('gemini-9.5-flash:'), 'escolheu o flash estável de maior versão');

  geminiStatus = 200;
  geminiAnswer = { items: 'isto não é uma lista' };
  const bad = await ana.call('POST', '/pantry/scan', { images: [PHOTO] });
  assert.equal(bad.status, 502);
  assert.equal(bad.json.error.code, 'scan_failed');
});

test('a leitura é limitada por pessoa (protege a cota gratuita)', async () => {
  geminiAnswer = { items: [] };
  let blocked = 0;
  for (let i = 0; i < 24; i++) {
    if ((await leo.call('POST', '/pantry/scan', { images: [PHOTO] })).status === 429) blocked++;
  }
  assert.ok(blocked >= 3, `esperava bloqueio depois de 20 leituras, bloqueou ${blocked}`);
});

test('PDF vai como arquivo e XML vai como texto para o Gemini', async () => {
  geminiStatus = 200;
  geminiAnswer = { items: [] };
  sent = [];
  const xml = '<nfeProc><det><prod><xProd>ARROZ</xProd></prod></det></nfeProc>';
  const res = await ana.call('POST', '/pantry/scan', { images: [
    { mime: 'application/pdf', data: Buffer.concat([Buffer.from('%PDF-1.4 '), Buffer.alloc(300, 7)]).toString('base64') },
    { mime: 'text/xml', data: Buffer.from(xml).toString('base64') },
  ] });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const parts = sent.at(-1)!.body.contents[0].parts;
  assert.equal(parts[1].inlineData.mimeType, 'application/pdf');
  assert.ok(parts[2].text.includes('<xProd>ARROZ</xProd>'), 'o XML segue como texto');
});

test('a lista de despensa avisa se a leitura por foto está ligada', async () => {
  assert.equal((await ana.call('GET', '/pantry')).json.scanEnabled, true);
});
