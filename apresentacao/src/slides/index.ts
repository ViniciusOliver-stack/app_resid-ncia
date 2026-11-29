import type { SlideDef } from '../types.ts';
import { part1 } from './part1.tsx';
import { activitySlide, part2 } from './part2.tsx';
import { celular, fim, seguranca, tecnico } from './part3.tsx';

// Ordem da apresentação (15 slides): problema → visão geral → dinheiro → mercado → avisos → segurança → fechamento.
export const SLIDES: SlideDef[] = [...part1, ...part2, seguranca, activitySlide, celular, tecnico, fim];
