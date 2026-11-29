const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const formatBRL = (cents: number): string => brl.format(cents / 100);

/** Lê "1.234,56", "1234,5", "1234.56" ou "1234" e devolve centavos; null se não for um valor. */
export function parseBRL(text: string): number | null {
  let s = text.replace(/[^\d.,]/g, '');
  if (!s) return null;
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (/\.\d{1,2}$/.test(s) && s.indexOf('.') === s.lastIndexOf('.')) {
    // "12.5" ou "12.50" é decimal; "1.234" é milhar
  } else {
    s = s.replace(/\./g, '');
  }
  const value = Number(s);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

export const centsToInput = (cents: number): string => (cents / 100).toFixed(2).replace('.', ',');

// ───────────── Datas (sempre AAAA-MM-DD / AAAA-MM, como no servidor)

const pad = (n: number) => String(n).padStart(2, '0');

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const currentMonth = (): string => todayIso().slice(0, 7);

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const next = new Date(y, m - 1, d + n);
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
}

/** Dias de `from` até `to`, sem depender de horário de verão. */
export function daysBetween(from: string, to: string): number {
  const utc = (s: string) => {
    const [y, m, d] = s.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** "há 5 min", "há 3 h", "ontem", "há 4 dias" ou a data, a partir de um instante ISO. */
export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 60) return 'agora';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'ontem';
  if (days < 30) return `há ${days} dias`;
  return new Date(iso).toLocaleDateString('pt-BR');
}

/** "1 dia", "3 dias". */
export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
export const days = (n: number): string => plural(n, 'dia', 'dias');

/** Só a primeira letra maiúscula ("Novembro de 2026"), sem capitalizar o "de". */
export const capFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export const formatShort = (iso: string): string => {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
};

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthLabel = (month: string): string => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${MONTHS[m - 1]} de ${y}`;
};

export const formatDate = (iso: string): string => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

export const methodLabel = (m: string): string =>
  ({ pix: 'Pix', credito: 'Cartão de crédito', debito: 'Cartão de débito', dinheiro: 'Dinheiro', boleto: 'Boleto', transferencia: 'Transferência' })[m] ?? m;
