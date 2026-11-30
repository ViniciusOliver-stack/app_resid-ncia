import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const env = process.env;

const production = env.NODE_ENV === 'production';
const dbPath = env.DB_PATH ?? resolve(root, 'data', 'casa.db');
/** Com TURSO_DATABASE_URL o banco é o Turso (produção na Vercel); sem ela, um arquivo local. */
const remote = Boolean(env.TURSO_DATABASE_URL);
const inMemory = !remote && dbPath === ':memory:';

if (!remote && !inMemory) mkdirSync(dirname(dbPath), { recursive: true });

/**
 * Chave usada para cifrar os segredos de 2FA em repouso.
 * Em produção deve vir de APP_SECRET (64 hex). Em desenvolvimento é gerada
 * uma vez e guardada ao lado do banco, fora do controle de versão.
 */
function loadSecret(): Buffer {
  if (env.APP_SECRET) {
    const key = Buffer.from(env.APP_SECRET, 'hex');
    if (key.length !== 32) throw new Error('APP_SECRET deve ter 64 caracteres hexadecimais (32 bytes).');
    return key;
  }
  if (production) throw new Error('APP_SECRET é obrigatório em produção.');
  if (inMemory) return randomBytes(32);
  const keyFile = resolve(dirname(dbPath), 'app.key');
  if (existsSync(keyFile)) return Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'hex');
  const key = randomBytes(32);
  writeFileSync(keyFile, key.toString('hex'), { mode: 0o600 });
  return key;
}

export const config = {
  production,
  root,
  dbPath,
  remote,
  dbUrl: remote ? env.TURSO_DATABASE_URL!.replace(/^libsql:/, 'https:') : inMemory ? 'file::memory:' : pathToFileURL(dbPath).href,
  dbToken: env.TURSO_AUTH_TOKEN,
  /** Rodando como função da Vercel (sem disco para gravar e sem processo longo). */
  serverless: Boolean(env.VERCEL),
  /** Leitura de nota por foto (Gemini). Sem a chave, o recurso fica desligado. */
  gemini: {
    apiKey: env.GEMINI_API_KEY,
    /** Vazio = o app pergunta ao Google qual modelo "flash" está disponível (os nomes mudam com o tempo). */
    model: env.GEMINI_MODEL?.trim() || undefined,
  },
  /** Senha da rota /api/cron/alerts. Sem ela a rota não funciona. */
  cronSecret: env.CRON_SECRET,
  /** Fuso da casa: define "hoje" e o mês corrente. */
  timezone: env.APP_TIMEZONE ?? 'America/Sao_Paulo',
  port: Number(env.PORT ?? 3000),
  host: env.HOST ?? '127.0.0.1',
  /** Origem pública do app, usada na checagem anti-CSRF. Ex.: https://casa.exemplo.com */
  origin: env.APP_ORIGIN ?? 'http://localhost:5173',
  /** Só ative se houver um proxy reverso confiável na frente (Caddy, nginx). */
  trustProxy: env.TRUST_PROXY === '1',
  secret: loadSecret(),
  webDist: resolve(root, 'web', 'dist'),
  session: {
    cookie: 'casa_sid',
    idleDays: 14,
    absoluteDays: 60,
    mfaMinutes: 5,
  },
  login: {
    maxFailures: 5,
    lockMinutes: 15,
  },
};
