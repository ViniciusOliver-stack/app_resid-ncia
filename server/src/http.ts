import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { z } from 'zod';
import { config } from './config.ts';
import { get, nowIso, run } from './db.ts';
import { findSession, type SessionRow } from './security/session.ts';

export type Role = 'admin' | 'member';

export type UserRow = {
  id: number;
  username: string;
  display_name: string;
  email: string | null;
  role: Role;
  color: string;
  password_hash: string;
  must_change_password: number;
  totp_secret_enc: string | null;
  totp_enabled: number;
  totp_last_step: number;
  failed_attempts: number;
  locked_until: string | null;
  active: number;
  created_at: string;
};

export type Env = { Variables: { user: UserRow; session: SessionRow } };
export type Ctx = Context<Env>;

export class AppError extends Error {
  status: ContentfulStatusCode;
  code: string;
  constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** O que o próprio usuário vê sobre si. Nunca inclui hash nem segredo. */
export const selfView = (u: UserRow) => ({
  id: u.id,
  username: u.username,
  displayName: u.display_name,
  email: u.email,
  role: u.role,
  color: u.color,
  mustChangePassword: u.must_change_password === 1,
  totpEnabled: u.totp_enabled === 1,
});

export const findUser = async (id: number): Promise<UserRow | undefined> => await get<UserRow>('SELECT * FROM users WHERE id = ?', id);

/** Registra o que alguém fez. `detail` objeto vira JSON; a tela de atividade monta a frase a partir dele. */
export async function audit(actorId: number | null, action: string, targetId?: number | null, detail?: string | Record<string, unknown>): Promise<void> {
  await run('INSERT INTO audit_log (at, actor_id, action, target_id, detail) VALUES (?, ?, ?, ?, ?)',
    nowIso(), actorId, action, targetId ?? null, detail === undefined ? null : typeof detail === 'string' ? detail : JSON.stringify(detail));
}

export async function parseBody<T extends z.ZodType>(c: Ctx, schema: T): Promise<z.infer<T>> {
  const raw: unknown = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.join('.');
    throw new AppError(400, 'invalid_input', field ? `${field}: ${issue?.message}` : issue?.message ?? 'Dados inválidos.');
  }
  return parsed.data;
}

/** Como parseBody, mas uma requisição sem corpo vale como objeto vazio (todos os campos opcionais). */
export async function parseOptionalBody<T extends z.ZodType>(c: Ctx, schema: T): Promise<z.infer<T>> {
  const raw: unknown = await c.req.json().catch(() => ({}));
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new AppError(400, 'invalid_input', parsed.error.issues[0]?.message ?? 'Dados inválidos.');
  }
  return parsed.data;
}

export function idParam(c: Ctx, name = 'id'): number {
  const id = Number(c.req.param(name));
  if (!Number.isInteger(id) || id <= 0) throw new AppError(404, 'not_found', 'Não encontrado.');
  return id;
}

// ───────────── Cookie de sessão

export function setSessionCookie(c: Ctx, token: string, maxAge: number): void {
  setCookie(c, config.session.cookie, token, {
    httpOnly: true,
    secure: config.production,
    sameSite: 'Strict',
    path: '/',
    maxAge,
  });
}

export const clearSessionCookie = (c: Ctx): void => void deleteCookie(c, config.session.cookie, { path: '/' });

// ───────────── Middlewares

/** Anti-CSRF: toda escrita precisa vir da origem do app e em JSON. */
export const sameOrigin: MiddlewareHandler<Env> = async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    const origin = c.req.header('origin');
    if (origin !== config.origin) throw new AppError(403, 'bad_origin', 'Origem não permitida.');
    const hasBody = Number(c.req.header('content-length') ?? 0) > 0;
    if (hasBody && !c.req.header('content-type')?.startsWith('application/json')) {
      throw new AppError(415, 'bad_content_type', 'Envie JSON.');
    }
  }
  await next();
};

async function loadSession(c: Ctx): Promise<{ user: UserRow; session: SessionRow } | undefined> {
  const token = getCookie(c, config.session.cookie);
  if (!token) return undefined;
  const session = await findSession(token);
  if (!session) return undefined;
  const user = await findUser(session.user_id);
  if (!user || user.active !== 1) return undefined;
  return { user, session };
}

/** Exige sessão completa (senha + 2FA quando ativo). */
export const requireAuth: MiddlewareHandler<Env> = async (c, next) => {
  const auth = await loadSession(c);
  if (!auth || auth.session.kind !== 'full') throw new AppError(401, 'unauthenticated', 'Entre para continuar.');
  c.set('user', auth.user);
  c.set('session', auth.session);
  await next();
};

/** Sessão intermediária: senha conferida, falta o segundo fator. */
export const requireMfaPending: MiddlewareHandler<Env> = async (c, next) => {
  const auth = await loadSession(c);
  if (!auth || auth.session.kind !== 'mfa') throw new AppError(401, 'unauthenticated', 'Entre novamente.');
  c.set('user', auth.user);
  c.set('session', auth.session);
  await next();
};

/** Com senha temporária, o usuário só pode trocar a senha. */
export const requirePasswordChanged: MiddlewareHandler<Env> = async (c, next) => {
  if (c.get('user').must_change_password === 1) {
    throw new AppError(403, 'password_change_required', 'Defina uma nova senha para continuar.');
  }
  await next();
};

export const requireRole = (role: Role): MiddlewareHandler<Env> => async (c, next) => {
  if (c.get('user').role !== role) throw new AppError(403, 'forbidden', 'Você não tem permissão para isso.');
  await next();
};

// ───────────── Limite de tentativas (no banco: cada requisição pode cair numa instância diferente)

export function clientIp(c: Ctx): string {
  if (config.trustProxy) {
    const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Apaga contadores já vencidos (chamado pela rotina diária). */
export const purgeOldRateLimits = async (): Promise<void> => void (await run('DELETE FROM rate_limits WHERE reset_at <= ?', Date.now()));

export async function rateLimit(key: string, max: number, windowMs: number): Promise<void> {
  const now = Date.now();
  const row = await get<{ count: number; reset_at: number }>('SELECT count, reset_at FROM rate_limits WHERE key = ?', key);
  if (!row || row.reset_at <= now) {
    await run(
      'INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at',
      key, now + windowMs);
    return;
  }
  await run('UPDATE rate_limits SET count = count + 1 WHERE key = ?', key);
  if (row.count + 1 > max) {
    throw new AppError(429, 'rate_limited', 'Muitas tentativas. Aguarde alguns minutos.');
  }
}

/** Traduz violação de UNIQUE do SQLite em erro 409 legível. */
const UNIQUE_MESSAGES: Record<string, string> = {
  'users.username': 'Já existe um usuário com esse login.',
  'users.display_name': 'Já existe um morador com esse nome.',
  'users.email': 'Esse e-mail já está em uso.',
  'users.color': 'Essa cor já é de outro morador.',
  'charges.title': 'Já existe uma compra ativa com esse nome.',
  'charges.recurring_id': 'Essa conta já tem cobrança neste mês.',
  'recurring_bills.title': 'Já existe uma conta fixa com esse nome.',
  'tags.name': 'Já existe uma tag com esse nome.',
  'products.name': 'Já existe um produto com esse nome.',
  'vr_transactions.card_id': 'Essa recarga já foi lançada neste dia.',
};

export function uniqueViolation(err: unknown): AppError | undefined {
  const message = err instanceof Error ? err.message : '';
  const match = /UNIQUE constraint failed: ([\w.]+)/.exec(message);
  if (!match?.[1]) return undefined;
  return new AppError(409, 'duplicate', UNIQUE_MESSAGES[match[1]] ?? 'Esse registro já existe.');
}
