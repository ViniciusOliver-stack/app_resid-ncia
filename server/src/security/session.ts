import { createHash, randomBytes } from 'node:crypto';
import { config } from '../config.ts';
import { get, nowIso, run } from '../db.ts';

export type SessionKind = 'full' | 'mfa';

export type SessionRow = {
  id: number;
  user_id: number;
  kind: SessionKind;
  expires_at: string;
  absolute_at: string;
  last_seen_at: string;
};

const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
const inMinutes = (m: number): string => new Date(Date.now() + m * 60_000).toISOString();
const DAY = 24 * 60;

/** Cria a sessão e devolve o token em claro — única vez em que ele existe fora do cookie. */
export async function createSession(userId: number, kind: SessionKind, userAgent: string | undefined): Promise<{ token: string; maxAge: number }> {
  const token = randomBytes(32).toString('base64url');
  const idle = kind === 'mfa' ? config.session.mfaMinutes : config.session.idleDays * DAY;
  const absolute = kind === 'mfa' ? config.session.mfaMinutes : config.session.absoluteDays * DAY;
  const now = nowIso();
  await run(
    `INSERT INTO sessions (token_hash, user_id, kind, user_agent, created_at, last_seen_at, expires_at, absolute_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    hashToken(token), userId, kind, userAgent?.slice(0, 300) ?? null, now, now, inMinutes(idle), inMinutes(absolute),
  );
  return { token, maxAge: idle * 60 };
}

/** Busca a sessão válida e renova o prazo de inatividade (no máximo uma escrita por hora). */
export async function findSession(token: string): Promise<SessionRow | undefined> {
  const session = await get<SessionRow>(
    'SELECT id, user_id, kind, expires_at, absolute_at, last_seen_at FROM sessions WHERE token_hash = ?',
    hashToken(token),
  );
  if (!session) return undefined;
  const now = nowIso();
  if (session.expires_at <= now || session.absolute_at <= now) {
    await run('DELETE FROM sessions WHERE id = ?', session.id);
    return undefined;
  }
  if (session.kind === 'full' && Date.now() - Date.parse(session.last_seen_at) > 3_600_000) {
    const renewed = inMinutes(config.session.idleDays * DAY);
    await run('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?',
      now, renewed < session.absolute_at ? renewed : session.absolute_at, session.id);
  }
  return session;
}

export const deleteSession = async (id: number): Promise<void> => void await run('DELETE FROM sessions WHERE id = ?', id);

export async function deleteUserSessions(userId: number, exceptId?: number): Promise<void> {
  await run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', userId, exceptId ?? -1);
}

export const purgeExpiredSessions = async (): Promise<void> => {
  const now = nowIso();
  await run('DELETE FROM sessions WHERE expires_at <= ? OR absolute_at <= ?', now, now);
};
