import { config } from './config.ts';

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: config.timezone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Data de hoje na casa (YYYY-MM-DD), no fuso configurado e não em UTC. */
export const today = (): string => formatter.format(new Date());
export const currentMonth = (): string => today().slice(0, 7);
/** Mês (no fuso da casa) de um instante ISO guardado em UTC. */
export const monthOf = (iso: string): string => formatter.format(new Date(iso)).slice(0, 7);

/** Data (AAAA-MM-DD, no fuso da casa) de um instante ISO guardado em UTC. */
export const dateOf = (iso: string): string => formatter.format(new Date(iso));

export const addDays = (date: string, n: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Dias de `from` até `to` (negativo se `to` for anterior). */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/** Vencimento no mês; dia 31 em fevereiro vira o último dia do mês. */
export function dueDateFor(month: string, day: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

export const isRealDate = (s: string): boolean => {
  const d = new Date(`${s}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};
