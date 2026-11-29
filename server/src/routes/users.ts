import { Hono } from 'hono';
import { z } from 'zod';
import { all, get, nowIso, run, tx } from '../db.ts';
import {
  AppError, audit, findUser, idParam, parseBody, requireAuth, requirePasswordChanged, requireRole, uniqueViolation,
  type Env, type UserRow,
} from '../http.ts';
import { generatePassword, hashPassword } from '../security/password.ts';
import { deleteUserSessions } from '../security/session.ts';

export const users = new Hono<Env>();
users.use(requireAuth, requirePasswordChanged);

export const COLORS = ['blue', 'purple', 'emerald', 'amber', 'rose', 'cyan', 'orange', 'teal'] as const;

const username = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, 'Use de 3 a 32 letras minúsculas, números, ponto, hífen ou sublinhado.');
const displayName = z.string().trim().min(1).max(40);
const email = z.email('E-mail inválido.').max(254).nullable();
const role = z.enum(['admin', 'member']);
const color = z.enum(COLORS);

/** Moradores enxergam só o necessário para atribuir itens; o admin enxerga o cadastro. */
const publicView = (u: UserRow) => ({ id: u.id, displayName: u.display_name, color: u.color, role: u.role, active: u.active === 1 });
const adminView = (u: UserRow) => ({
  ...publicView(u),
  username: u.username,
  email: u.email,
  mustChangePassword: u.must_change_password === 1,
  totpEnabled: u.totp_enabled === 1,
  locked: !!u.locked_until && u.locked_until > nowIso(),
  createdAt: u.created_at,
});

async function mustFind(id: number): Promise<UserRow> {
  const user = await findUser(id);
  if (!user) throw new AppError(404, 'not_found', 'Usuário não encontrado.');
  return user;
}

const activeAdmins = async (): Promise<number> =>
  (await get<{ n: number }>(`SELECT count(*) AS n FROM users WHERE role = 'admin' AND active = 1`))!.n;

users.get('/', async (c) => {
  const isAdmin = c.get('user').role === 'admin';
  const rows = await all<UserRow>('SELECT * FROM users ORDER BY active DESC, display_name');
  return c.json({ users: rows.filter((u) => isAdmin || u.active === 1).map(isAdmin ? adminView : publicView) });
});

users.get('/colors', requireRole('admin'), async (c) => {
  const taken = new Set((await all<{ color: string }>('SELECT color FROM users')).map((r) => r.color));
  return c.json({ colors: COLORS.map((name) => ({ name, taken: taken.has(name) })) });
});

users.post('/', requireRole('admin'), async (c) => {
  const body = await parseBody(c, z.object({ username, displayName, email: email.optional(), role, color }));
  const password = generatePassword();
  const hash = await hashPassword(password);
  try {
    const { id } = await run(
      `INSERT INTO users (username, display_name, email, role, color, password_hash, must_change_password, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      body.username, body.displayName, body.email ?? null, body.role, body.color, hash, nowIso(),
    );
    await audit(c.get('user').id, 'user.create', id, body.role);
    // A senha gerada aparece só nesta resposta; no banco fica apenas o hash.
    return c.json({ user: adminView(await mustFind(id)), generatedPassword: password }, 201);
  } catch (err) {
    throw uniqueViolation(err) ?? err;
  }
});

users.patch('/:id', requireRole('admin'), async (c) => {
  const id = idParam(c);
  const body = await parseBody(c, z.object({
    displayName: displayName.optional(),
    email: email.optional(),
    role: role.optional(),
    color: color.optional(),
    active: z.boolean().optional(),
  }));
  const actor = c.get('user');
  try {
    await tx(async () => {
      const target = await mustFind(id);
      const losesAdmin = target.role === 'admin' && target.active === 1 && (body.role === 'member' || body.active === false);
      if (losesAdmin && await activeAdmins() <= 1) {
        throw new AppError(409, 'last_admin', 'A casa precisa de pelo menos um administrador ativo.');
      }
      await run(
        `UPDATE users SET display_name = ?, email = ?, role = ?, color = ?, active = ? WHERE id = ?`,
        body.displayName ?? target.display_name,
        body.email === undefined ? target.email : body.email,
        body.role ?? target.role,
        body.color ?? target.color,
        body.active === undefined ? target.active : Number(body.active),
        id,
      );
      if (body.role && body.role !== target.role) await audit(actor.id, 'user.role', id, `${target.role} → ${body.role}`);
      if (body.active !== undefined && Number(body.active) !== target.active) {
        await audit(actor.id, body.active ? 'user.activate' : 'user.deactivate', id);
      }
    });
  } catch (err) {
    throw uniqueViolation(err) ?? err;
  }
  // Mudança de papel ou desativação vale na hora: derruba as sessões abertas do usuário.
  if (body.active === false || (body.role && id !== actor.id)) await deleteUserSessions(id);
  return c.json({ user: adminView(await mustFind(id)) });
});

users.post('/:id/reset-password', requireRole('admin'), async (c) => {
  const id = idParam(c);
  await mustFind(id);
  const password = generatePassword();
  await run(`UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?`,
    await hashPassword(password), id);
  await deleteUserSessions(id, id === c.get('user').id ? c.get('session').id : undefined);
  await audit(c.get('user').id, 'user.reset_password', id);
  return c.json({ generatedPassword: password });
});

/** Para quem perdeu o celular e os códigos de recuperação. */
users.post('/:id/reset-2fa', requireRole('admin'), async (c) => {
  const id = idParam(c);
  await mustFind(id);
  await tx(async () => {
    await run('UPDATE users SET totp_enabled = 0, totp_secret_enc = NULL, totp_last_step = 0 WHERE id = ?', id);
    await run('DELETE FROM recovery_codes WHERE user_id = ?', id);
  });
  await audit(c.get('user').id, 'user.reset_2fa', id);
  return c.json({ user: adminView(await mustFind(id)) });
});
