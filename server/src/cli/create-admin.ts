// Cria o primeiro administrador (ou mais um) direto no banco.
// Uso: npm run create-admin -w server -- <login> "<Nome>"
import { all, migrate, nowIso, run } from '../db.ts';
import { uniqueViolation } from '../http.ts';
import { generatePassword, hashPassword } from '../security/password.ts';

const [login, name] = process.argv.slice(2);
if (!login || !/^[a-z0-9._-]{3,32}$/.test(login) || !name?.trim()) {
  console.error('Uso: npm run create-admin -w server -- <login> "<Nome>"');
  console.error('Login: 3 a 32 letras minúsculas, números, ponto, hífen ou sublinhado.');
  process.exit(1);
}

await migrate();
const COLORS = ['blue', 'purple', 'emerald', 'amber', 'rose', 'cyan', 'orange', 'teal'];
const taken = new Set((await all<{ color: string }>('SELECT color FROM users')).map((r) => r.color));
const color = COLORS.find((c) => !taken.has(c));
if (!color) {
  console.error('Todas as cores já estão em uso.');
  process.exit(1);
}
const password = generatePassword();
try {
  await run(
    `INSERT INTO users (username, display_name, role, color, password_hash, must_change_password, created_at)
     VALUES (?, ?, 'admin', ?, ?, 1, ?)`,
    login, name.trim(), color, await hashPassword(password), nowIso(),
  );
} catch (err) {
  console.error(uniqueViolation(err)?.message ?? err);
  process.exit(1);
}

console.log(`Administrador "${login}" criado.`);
console.log(`Senha temporária: ${password}`);
console.log('Ela não fica guardada em lugar nenhum e será trocada no primeiro acesso.');
process.exit(0);
