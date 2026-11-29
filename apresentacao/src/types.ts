import type { ReactNode } from 'react';

export type SlideDef = {
  id: string;
  theme: 'dark' | 'paper';
  /** Notas de fala (tecla N). */
  notes: string;
  /** Capa e fechamento não mostram o rodapé. */
  bare?: boolean;
  render: (ctx: { active: boolean }) => ReactNode;
};
