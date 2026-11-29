// Gera nova senha temporária para um usuário existente (uso local, ex.: quando esqueceu a senha).
// Uso: npm run reset-password -w server -- <login>
import { get, migrate, run } from '../db.ts';
import { generatePassword, hashPassword } from '../security/password.ts';

const [login] = process.argv.slice(2);
if (!login) {
  console.error('Uso: npm run reset-password -w server -- <login>');
  process.exit(1);
}

await migrate();
const user = await get<{ id: number }>('SELECT id FROM users WHERE username = ?', login.toLowerCase());
if (!user) {
  console.error(`Usuário "${login}" não encontrado.`);
  process.exit(1);
}

const password = generatePassword();
await run(
  `UPDATE users SET password_hash = ?, must_change_password = 1, failed_attempts = 0, locked_until = NULL WHERE id = ?`,
  await hashPassword(password), user.id,
);
await run('DELETE FROM sessions WHERE user_id = ?', user.id);

console.log(`Nova senha temporária para "${login.toLowerCase()}": ${password}`);
console.log('Ela será trocada no primeiro acesso.');
process.exit(0);
