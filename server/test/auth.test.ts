import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';
import * as OTPAuth from 'otpauth';

process.env.DB_PATH = join(mkdtempSync(join(tmpdir(), 'casa-test-')), 'casa.db');
const { app } = await import('../src/app.ts');
const { nowIso, run, get } = await import('../src/db.ts');
const { hashPassword, generatePassword, checkPassword } = await import('../src/security/password.ts');

const ORIGIN = 'http://localhost:5173';
const STRONG = 'girafa-lilas-toca-violao-77';

class Client {
  cookie = '';
  async call(method: string, path: string, body?: unknown, origin = ORIGIN) {
    const res = await app.request(`/api${path}`, {
      method,
      headers: {
        origin,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!.endsWith('=') ? '' : set.split(';')[0]!;
    const json = res.status === 204 ? null : await res.json();
    return { status: res.status, json: json as any, setCookie: set };
  }
}

const totpNow = (secret: string, offsetSteps = 0) =>
  new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30, algorithm: 'SHA1' })
    .generate({ timestamp: Date.now() + offsetSteps * 30_000 });

let adminTemp: string;
const admin = new Client();

before(async () => {
  adminTemp = generatePassword();
  await run(`INSERT INTO users (username, display_name, role, color, password_hash, created_at) VALUES ('vini', 'Vinicius', 'admin', 'blue', ?, ?)`,
    await hashPassword(adminTemp), nowIso());
});

test('regra de senha forte', () => {
  assert.equal(checkPassword('curta', []).ok, false);
  assert.equal(checkPassword('senha1234567', []).ok, false);
  assert.equal(checkPassword('viniciusvinicius', ['vinicius']).ok, false);
  assert.equal(checkPassword(STRONG, ['vini']).ok, true);
  assert.equal(checkPassword(generatePassword(), []).ok, true);
});

test('escrita de outra origem é recusada', async () => {
  const res = await new Client().call('POST', '/auth/login', { username: 'vini', password: adminTemp }, 'https://evil.example');
  assert.equal(res.status, 403);
});

test('login errado não diz se o usuário existe', async () => {
  const a = await new Client().call('POST', '/auth/login', { username: 'vini', password: 'errada-errada' });
  const b = await new Client().call('POST', '/auth/login', { username: 'ninguem', password: 'errada-errada' });
  assert.equal(a.status, 401);
  assert.deepEqual(a.json, b.json);
});

test('senha temporária obriga a troca antes de qualquer outra coisa', async () => {
  const login = await admin.call('POST', '/auth/login', { username: 'VINI', password: adminTemp });
  assert.equal(login.status, 200);
  assert.equal(login.json.user.mustChangePassword, true);
  assert.match(login.setCookie!, /HttpOnly/);
  assert.match(login.setCookie!, /SameSite=Strict/);
  assert.equal('password_hash' in login.json.user, false);

  assert.equal((await admin.call('GET', '/users')).json.error.code, 'password_change_required');
  assert.equal((await admin.call('POST', '/auth/password', { current: adminTemp, next: 'fraca123' })).json.error.code, 'weak_password');
  const changed = await admin.call('POST', '/auth/password', { current: adminTemp, next: STRONG });
  assert.equal(changed.json.user.mustChangePassword, false);
  assert.equal((await admin.call('GET', '/users')).status, 200);
});

let memberTemp: string;
let memberId: number;

test('admin cria usuário com senha gerada; dados únicos não se repetem', async () => {
  const created = await admin.call('POST', '/users', { username: 'ana', displayName: 'Ana', role: 'member', color: 'purple' });
  assert.equal(created.status, 201);
  memberTemp = created.json.generatedPassword;
  memberId = created.json.user.id;
  assert.match(memberTemp, /^[\w]{5}(-[\w]{5}){3}$/);
  const stored = (await get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', memberId))!;
  assert.equal(stored.password_hash.includes(memberTemp), false);

  const dupLogin = await admin.call('POST', '/users', { username: 'ANA', displayName: 'Outra', role: 'member', color: 'amber' });
  assert.equal(dupLogin.status, 409);
  const dupName = await admin.call('POST', '/users', { username: 'ana2', displayName: 'ana', role: 'member', color: 'amber' });
  assert.equal(dupName.status, 409);
  const dupColor = await admin.call('POST', '/users', { username: 'ana3', displayName: 'Ana 3', role: 'member', color: 'purple' });
  assert.equal(dupColor.status, 409);
});

const member = new Client();

test('morador não administra usuários e não vê dados de cadastro', async () => {
  await member.call('POST', '/auth/login', { username: 'ana', password: memberTemp });
  await member.call('POST', '/auth/password', { current: memberTemp, next: 'tartaruga-roxa-come-pipoca-42' });

  assert.equal((await member.call('POST', '/users', { username: 'x12', displayName: 'X', role: 'admin', color: 'rose' })).status, 403);
  assert.equal((await member.call('PATCH', `/users/${memberId}`, { role: 'admin' })).status, 403);
  assert.equal((await member.call('POST', '/users/1/reset-password')).status, 403);
  const list = await member.call('GET', '/users');
  assert.deepEqual(Object.keys(list.json.users[0]).sort(), ['active', 'color', 'displayName', 'id', 'role']);
});

test('admin muda role; a casa nunca fica sem administrador', async () => {
  const self = await admin.call('PATCH', '/users/1', { role: 'member' });
  assert.equal(self.json.error.code, 'last_admin');
  const promoted = await admin.call('PATCH', `/users/${memberId}`, { role: 'admin' });
  assert.equal(promoted.json.user.role, 'admin');
  assert.equal((await member.call('GET', '/auth/me')).status, 401, 'mudança de role derruba a sessão');
  await admin.call('PATCH', `/users/${memberId}`, { role: 'member' });
});

test('2FA: ativação, login em duas etapas, sem reuso de código, código de recuperação', async () => {
  const setup = await admin.call('POST', '/auth/2fa/setup');
  const secret: string = setup.json.secret;
  assert.match(setup.json.qr, /^data:image\/png/);
  assert.equal((await admin.call('POST', '/auth/2fa/enable', { code: '000000' })).status, 400);
  const enabled = await admin.call('POST', '/auth/2fa/enable', { code: totpNow(secret) });
  const recovery: string[] = enabled.json.recoveryCodes;
  assert.equal(recovery.length, 8);
  const row = (await get<{ totp_secret_enc: string }>('SELECT totp_secret_enc FROM users WHERE id = 1'))!;
  assert.equal(row.totp_secret_enc.includes(secret), false, 'segredo cifrado em repouso');

  const c = new Client();
  const step1 = await c.call('POST', '/auth/login', { username: 'vini', password: STRONG });
  assert.equal(step1.json.status, 'mfa_required');
  assert.equal((await c.call('GET', '/auth/me')).status, 401, 'sessão parcial não acessa nada');
  assert.equal((await c.call('POST', '/auth/login/2fa', { code: totpNow(secret) })).status, 401, 'código já usado na ativação');
  const ok = await c.call('POST', '/auth/login/2fa', { code: totpNow(secret, 1) });
  assert.equal(ok.status, 200);
  assert.equal((await c.call('GET', '/auth/me')).json.user.totpEnabled, true);

  const d = new Client();
  await d.call('POST', '/auth/login', { username: 'vini', password: STRONG });
  assert.equal((await d.call('POST', '/auth/login/2fa', { code: recovery[0] })).status, 200);
  const e = new Client();
  await e.call('POST', '/auth/login', { username: 'vini', password: STRONG });
  assert.equal((await e.call('POST', '/auth/login/2fa', { code: recovery[0] })).status, 401, 'código de recuperação é de uso único');
});

test('reset de senha pelo admin gera nova senha e encerra as sessões', async () => {
  const c = new Client();
  await c.call('POST', '/auth/login', { username: 'vini', password: STRONG });
  const secret = (await get<{ n: number }>('SELECT totp_last_step AS n FROM users WHERE id = 1'))!.n;
  assert.ok(secret > 0);
  await run('UPDATE users SET totp_last_step = 0 WHERE id = 1');
  // usa um código de recuperação restante seria equivalente; aqui só precisamos de uma sessão de admin
  await run(`UPDATE sessions SET kind = 'full' WHERE user_id = 1`);
  const reset = await c.call('POST', `/users/${memberId}/reset-password`);
  assert.equal(reset.status, 200);
  const fresh = new Client();
  const login = await fresh.call('POST', '/auth/login', { username: 'ana', password: reset.json.generatedPassword });
  assert.equal(login.json.user.mustChangePassword, true);
});

test('bloqueio após 5 senhas erradas', async () => {
  await admin.call('POST', '/users', { username: 'leo', displayName: 'Leo', role: 'member', color: 'emerald' });
  for (let i = 0; i < 5; i++) {
    assert.equal((await new Client().call('POST', '/auth/login', { username: 'leo', password: 'errada-errada' })).status, 401);
  }
  const locked = await new Client().call('POST', '/auth/login', { username: 'leo', password: 'errada-errada' });
  assert.equal(locked.json.error.code, 'locked');
});
