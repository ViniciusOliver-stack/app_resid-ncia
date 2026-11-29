import { AsyncLocalStorage } from 'node:async_hooks';
import { createClient, type InValue, type Transaction } from '@libsql/client';
import { config } from './config.ts';
import { MIGRATIONS } from './migrations/embedded.ts';

export type SqlParam = InValue;

/**
 * Banco libSQL: um arquivo local (desenvolvimento, testes) ou o Turso (produção).
 * Tudo é assíncrono; dentro de `tx` as consultas passam sozinhas pela transação em curso.
 */
export const db = createClient({
  url: config.dbUrl,
  authToken: config.dbToken,
  // Só vale para o arquivo local; no Turso o `PRAGMA foreign_keys` já vem ligado.
  intMode: 'number',
});

const scope = new AsyncLocalStorage<Transaction>();

type Row = Record<string, unknown>;

async function query(sql: string, params: SqlParam[]) {
  const stmt = { sql, args: params };
  const current = scope.getStore();
  return current ? current.execute(stmt) : db.execute(stmt);
}

const plain = (columns: string[], row: ArrayLike<unknown>): Row =>
  Object.fromEntries(columns.map((c, i) => [c, row[i]]));

let prepared: Promise<void> | undefined;
/** Liga as chaves estrangeiras do arquivo local uma única vez (o Turso já vem assim). */
function prepare(): Promise<void> {
  prepared ??= config.remote ? Promise.resolve() : db.executeMultiple('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;').then(() => undefined);
  return prepared;
}

export async function get<T>(sql: string, ...params: SqlParam[]): Promise<T | undefined> {
  await prepare();
  const r = await query(sql, params);
  const first = r.rows[0];
  return first ? (plain(r.columns, first) as T) : undefined;
}

export async function all<T>(sql: string, ...params: SqlParam[]): Promise<T[]> {
  await prepare();
  const r = await query(sql, params);
  return r.rows.map((row) => plain(r.columns, row) as T);
}

export async function run(sql: string, ...params: SqlParam[]): Promise<{ changes: number; id: number }> {
  await prepare();
  const r = await query(sql, params);
  return { changes: r.rowsAffected, id: Number(r.lastInsertRowid ?? 0) };
}

/** Executa vários comandos separados por `;` (usado nas migrações). */
export async function exec(sql: string): Promise<void> {
  await prepare();
  const current = scope.getStore();
  if (current) await current.executeMultiple(sql);
  else await db.executeMultiple(sql);
}

/**
 * Transação: tudo ou nada. Chamadas aninhadas entram na transação externa.
 * Não faça chamadas de rede (push, e-mail) dentro dela: a transação fica aberta enquanto espera.
 */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  if (scope.getStore()) return fn();
  await prepare();
  const t = await db.transaction('write');
  try {
    const result = await scope.run(t, fn);
    await t.commit();
    return result;
  } catch (err) {
    await t.rollback().catch(() => undefined);
    throw err;
  } finally {
    t.close();
  }
}

/** Roda fora da transação atual (ex.: tarefa em segundo plano que não pode usar uma transação já encerrada). */
export const detached = <T>(fn: () => T): T => scope.exit(fn);

let migrating: Promise<void> | undefined;

/** Aplica as migrações que faltam. Seguro de chamar várias vezes (e em partidas simultâneas). */
export function migrate(): Promise<void> {
  migrating ??= applyMigrations().catch((err) => {
    migrating = undefined;
    throw err;
  });
  return migrating;
}

async function applyMigrations(): Promise<void> {
  await exec(`CREATE TABLE IF NOT EXISTS _migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ) STRICT`);
  const applied = new Set((await all<{ name: string }>('SELECT name FROM _migrations')).map((r) => r.name));
  for (const m of MIGRATIONS) {
    if (applied.has(m.name)) continue;
    try {
      await tx(async () => {
        await exec(m.sql);
        await run('INSERT INTO _migrations (name) VALUES (?)', m.name);
      });
    } catch (err) {
      // Outra instância pode ter aplicado esta migração no mesmo instante.
      const done = await get('SELECT 1 AS ok FROM _migrations WHERE name = ?', m.name);
      if (!done) throw err;
    }
  }
}

export const nowIso = (): string => new Date().toISOString();
