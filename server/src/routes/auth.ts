import { Hono } from 'hono';
import QRCode from 'qrcode';
import { z } from 'zod';
import { config } from '../config.ts';
import { all, get, nowIso, run, tx } from '../db.ts';
import {
  AppError, audit, clearSessionCookie, clientIp, findUser, idParam, parseBody, rateLimit,
  requireAuth, requireMfaPending, requirePasswordChanged, selfView, setSessionCookie,
  type Ctx, type Env, type UserRow,
} from '../http.ts';
import { checkPassword, dummyHash, hashPassword, verifyPassword } from '../security/password.ts';
import { createSession, deleteSession, deleteUserSessions } from '../security/session.ts';
import {
  decryptSecret, encryptSecret, generateRecoveryCodes, hashRecoveryCode, newSecret, otpauthUrl, verifyTotp,
} from '../security/totp.ts';

export const auth = new Hono<Env>();

const INVALID = new AppError(401, 'invalid_credentials', 'Login ou senha incorretos.');

async function startSession(c: Ctx, userId: number, kind: 'full' | 'mfa'): Promise<void> {
  const { token, maxAge } = await createSession(userId, kind, c.req.header('user-agent'));
  setSessionCookie(c, token, maxAge);
}

/** Confere o segundo fator: código do app ou código de recuperação (uso único). */
async function consumeSecondFactor(user: UserRow, code: string): Promise<boolean> {
  const clean = code.replace(/\s+/g, '');
  if (/^\d{6}$/.test(clean)) {
    if (!user.totp_secret_enc) return false;
    const step = verifyTotp(decryptSecret(user.totp_secret_enc), clean);
    if (step === null || step <= user.totp_last_step) return false; // recusa código já usado
    await run('UPDATE users SET totp_last_step = ? WHERE id = ?', step, user.id);
    return true;
  }
  const used = await run('UPDATE recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL',
    nowIso(), user.id, hashRecoveryCode(code));
  return used.changes === 1;
}

// ───────────── Entrar

auth.post('/login', async (c) => {
  const body = await parseBody(c, z.object({
    username: z.string().trim().min(1).max(64),
    password: z.string().min(1).max(256),
  }));
  await rateLimit(`login-ip:${clientIp(c)}`, 20, 10 * 60_000);

  const user = await get<UserRow>('SELECT * FROM users WHERE username = ?', body.username);
  // Sempre calcula um hash, exista o usuário ou não, para o tempo de resposta não revelar nada.
  const valid = await verifyPassword(body.password, user?.password_hash ?? (await dummyHash));
  if (!user || user.active !== 1) throw INVALID;

  if (user.locked_until && user.locked_until > nowIso()) {
    throw new AppError(429, 'locked', 'Conta bloqueada por excesso de tentativas. Tente de novo em alguns minutos.');
  }
  if (!valid) {
    const failures = user.failed_attempts + 1;
    const lock = failures >= config.login.maxFailures
      ? new Date(Date.now() + config.login.lockMinutes * 60_000).toISOString()
      : null;
    await run('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?', lock ? 0 : failures, lock, user.id);
    if (lock) await audit(null, 'login.locked', user.id);
    throw INVALID;
  }

  await run('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?', user.id);
  if (user.totp_enabled === 1) {
    await startSession(c, user.id, 'mfa');
    return c.json({ status: 'mfa_required' as const });
  }
  await startSession(c, user.id, 'full');
  await audit(user.id, 'login', user.id);
  return c.json({ status: 'ok' as const, user: selfView(user) });
});

auth.post('/login/2fa', requireMfaPending, async (c) => {
  const user = c.get('user');
  const { code } = await parseBody(c, z.object({ code: z.string().trim().min(6).max(20) }));
  await rateLimit(`2fa:${user.id}`, 6, 10 * 60_000);
  if (!await consumeSecondFactor(user, code)) throw new AppError(401, 'invalid_code', 'Código incorreto.');

  await deleteSession(c.get('session').id); // troca o token ao elevar o privilégio
  await startSession(c, user.id, 'full');
  await audit(user.id, 'login.2fa', user.id);
  return c.json({ status: 'ok' as const, user: selfView((await findUser(user.id))!) });
});

auth.post('/logout', requireAuth, async (c) => {
  await deleteSession(c.get('session').id);
  clearSessionCookie(c);
  return c.body(null, 204);
});

auth.get('/me', requireAuth, (c) => c.json({ user: selfView(c.get('user')) }));

// ───────────── Senha

auth.post('/password', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({ current: z.string().min(1).max(256), next: z.string().min(1).max(256) }));
  await rateLimit(`password:${user.id}`, 10, 10 * 60_000);

  if (!(await verifyPassword(body.current, user.password_hash))) {
    throw new AppError(400, 'wrong_password', 'A senha atual não confere.');
  }
  if (body.current === body.next) throw new AppError(400, 'same_password', 'A nova senha precisa ser diferente da atual.');
  const check = checkPassword(body.next, [user.username, user.display_name, user.email ?? '', 'casa']);
  if (!check.ok) throw new AppError(400, 'weak_password', check.reason);

  await run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', await hashPassword(body.next), user.id);
  await deleteUserSessions(user.id, c.get('session').id); // derruba os outros aparelhos
  await audit(user.id, 'password.change', user.id);
  return c.json({ user: selfView((await findUser(user.id))!) });
});

// ───────────── Dois fatores (TOTP)

auth.post('/2fa/setup', requireAuth, requirePasswordChanged, async (c) => {
  const user = c.get('user');
  if (user.totp_enabled === 1) throw new AppError(409, 'already_enabled', 'A verificação em duas etapas já está ativa.');
  const secret = newSecret();
  await run('UPDATE users SET totp_secret_enc = ? WHERE id = ?', encryptSecret(secret), user.id);
  const url = otpauthUrl(secret, user.username);
  return c.json({ secret, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
});

auth.post('/2fa/enable', requireAuth, requirePasswordChanged, async (c) => {
  const user = c.get('user');
  const { code } = await parseBody(c, z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Informe os 6 dígitos.') }));
  if (user.totp_enabled === 1) throw new AppError(409, 'already_enabled', 'A verificação em duas etapas já está ativa.');
  if (!user.totp_secret_enc) throw new AppError(400, 'no_setup', 'Comece a configuração novamente.');
  await rateLimit(`2fa:${user.id}`, 6, 10 * 60_000);

  const step = verifyTotp(decryptSecret(user.totp_secret_enc), code);
  if (step === null) throw new AppError(400, 'invalid_code', 'Código incorreto. Confira o relógio do celular.');

  const codes = generateRecoveryCodes();
  await tx(async () => {
    await run('UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ?', step, user.id);
    await run('DELETE FROM recovery_codes WHERE user_id = ?', user.id);
    for (const rc of codes) await run('INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)', user.id, hashRecoveryCode(rc));
  });
  await deleteUserSessions(user.id, c.get('session').id);
  await audit(user.id, '2fa.enable', user.id);
  return c.json({ recoveryCodes: codes }); // exibidos uma única vez
});

auth.post('/2fa/disable', requireAuth, async (c) => {
  const user = c.get('user');
  const body = await parseBody(c, z.object({ password: z.string().min(1).max(256), code: z.string().trim().min(6).max(20) }));
  await rateLimit(`2fa:${user.id}`, 6, 10 * 60_000);
  if (user.totp_enabled !== 1) throw new AppError(409, 'not_enabled', 'A verificação em duas etapas não está ativa.');
  if (!(await verifyPassword(body.password, user.password_hash))) throw new AppError(400, 'wrong_password', 'A senha não confere.');
  if (!await consumeSecondFactor(user, body.code)) throw new AppError(400, 'invalid_code', 'Código incorreto.');

  await tx(async () => {
    await run('UPDATE users SET totp_enabled = 0, totp_secret_enc = NULL, totp_last_step = 0 WHERE id = ?', user.id);
    await run('DELETE FROM recovery_codes WHERE user_id = ?', user.id);
  });
  await audit(user.id, '2fa.disable', user.id);
  return c.json({ user: selfView((await findUser(user.id))!) });
});

// ───────────── Aparelhos conectados

auth.get('/sessions', requireAuth, async (c) => {
  const current = c.get('session').id;
  const rows = await all<{ id: number; user_agent: string | null; created_at: string; last_seen_at: string }>(
    `SELECT id, user_agent, created_at, last_seen_at FROM sessions
     WHERE user_id = ? AND kind = 'full' ORDER BY last_seen_at DESC`, c.get('user').id);
  return c.json({
    sessions: rows.map((s) => ({
      id: s.id, userAgent: s.user_agent, createdAt: s.created_at, lastSeenAt: s.last_seen_at, current: s.id === current,
    })),
  });
});

auth.delete('/sessions/:id', requireAuth, async (c) => {
  // Filtra pelo dono: ninguém encerra a sessão de outra pessoa.
  const removed = await run('DELETE FROM sessions WHERE id = ? AND user_id = ?', idParam(c), c.get('user').id);
  if (removed.changes === 0) throw new AppError(404, 'not_found', 'Sessão não encontrada.');
  return c.body(null, 204);
});
