// Empacota o servidor em UM arquivo (server/dist/vercel.mjs), que api/index.mjs reexporta.
// Na Vercel usa o cliente libSQL "web" (só HTTP, sem binário nativo). Com API_LOCAL=1 usa o cliente
// normal, o que permite testar o pacote aqui com um arquivo SQLite.
import { build } from 'esbuild';

const local = process.env.API_LOCAL === '1';

await build({
  entryPoints: ['src/vercel.ts'],
  outfile: local ? 'dist/vercel.local.mjs' : 'dist/vercel.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: 'linked',
  minify: false,
  logLevel: 'info',
  alias: local ? {} : { '@libsql/client': '@libsql/client/web' },
  // Dependências escritas em CommonJS precisam de `require` dentro de um módulo ESM.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
