// Copia os arquivos .sql de server/src/migrations para um módulo TypeScript.
// Motivo: na Vercel o servidor vira um arquivo só, sem pasta de .sql ao lado.
// Rodado automaticamente antes de dev, start, test e build:api.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'server', 'src', 'migrations');
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const items = files.map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }));
const out =
  '// GERADO por scripts/embed-migrations.mjs a partir dos .sql desta pasta. Não edite à mão.\n' +
  'export const MIGRATIONS: { name: string; sql: string }[] = ' + JSON.stringify(items, null, 2) + ';\n';
const target = join(dir, 'embedded.ts');
let current = '';
try { current = readFileSync(target, 'utf8'); } catch { /* ainda não existe */ }
if (current !== out) writeFileSync(target, out);
console.log(`${files.length} migrações embutidas.`);
