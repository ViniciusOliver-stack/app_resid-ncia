import { Easing, interpolate } from 'remotion';

export const C = {
  ink: '#0a0b10',
  panel: '#181b26',
  panel2: '#1f2331',
  line: '#2a2f40',
  paper: '#efe5d0',
  flame: '#ff6a2b',
  indigo: '#6366ff',
  azure: '#2f6bff',
  mint: '#3ee0a1',
  gold: '#ffc247',
  rose: '#ff5c8a',
  sky: '#38bdf8',
  purple: '#a855f7',
  text: '#e9ebf3',
  muted: '#8a90a6',
} as const;

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
export const easeOut = Easing.bezier(0.2, 0.8, 0.2, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);

/** Progresso de 0 a 1 entre dois quadros, já suavizado. */
export const prog = (frame: number, from: number, to: number, easing: (t: number) => number = easeOut): number =>
  interpolate(frame, [from, to], [0, 1], { ...clamp, easing });

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

const brlFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const brl = (reais: number): string => brlFmt.format(reais);

/** Data (dd/mm) a partir de uma data-base e de quantos dias depois. */
export function dayLabel(base: string, plus: number): string {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + plus);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const HOUSE_PATH = 'M256 132 124 240v140h88v-88h88v88h88V240z';
