// Aplica as migrações no banco configurado (arquivo local ou Turso, conforme o .env).
// Uso: npm run migrate -w server
import { migrate } from '../db.ts';

await migrate();
console.log('Banco atualizado.');
process.exit(0);
