// Faz uma cópia consistente do banco, mesmo com o app rodando, junto com as chaves que o acompanham.
// Uso: npm run backup -w server [-- <pasta-de-destino>]
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { config } from '../config.ts';
import { db } from '../db.ts';

const KEEP = 14;

if (config.remote) {
  console.error('O banco está no Turso. Faça o backup pela CLI do Turso: turso db shell <banco> .dump > casa.sql');
  process.exit(1);
}
if (config.dbPath === ':memory:') {
  console.error('O banco está em memória; não há o que copiar.');
  process.exit(1);
}

const target = resolve(process.argv[2] ?? join(dirname(config.dbPath), 'backups'));
mkdirSync(target, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const folder = join(target, `casa-${stamp}`);
mkdirSync(folder);

// VACUUM INTO gera um arquivo íntegro mesmo com escritas em andamento (copiar o .db "no braço" pode corromper).
await db.execute(`VACUUM INTO '${join(folder, 'casa.db').replace(/'/g, "''")}'`);

// Sem estes dois arquivos o banco restaurado perde o 2FA (app.key) e os aparelhos com push (vapid.json).
for (const name of ['app.key', 'vapid.json']) {
  const from = join(dirname(config.dbPath), name);
  if (existsSync(from)) copyFileSync(from, join(folder, name));
}

// Mantém só os backups mais recentes. Só mexe em pastas "casa-AAAA-..." dentro do destino.
const old = readdirSync(target).filter((n) => /^casa-\d{4}-\d{2}-\d{2}T/.test(n)).sort().slice(0, -KEEP);
for (const name of old) rmSync(join(target, name), { recursive: true, force: true });

console.log(`Backup salvo em ${folder}`);
if (old.length > 0) console.log(`${old.length} backup(s) antigo(s) removido(s); ficam os ${KEEP} mais recentes.`);
console.log('Guarde uma cópia FORA deste computador (nuvem, HD externo).');
process.exit(0);
