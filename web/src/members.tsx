import { createContext, useContext, type ReactNode } from 'react';
import type { Me, Member } from './api.ts';

type Ctx = { me: Me; members: Member[]; byId: (id: number) => Member | undefined };
const MembersContext = createContext<Ctx | null>(null);

export function MembersProvider({ me, members, children }: { me: Me; members: Member[]; children: ReactNode }) {
  const value: Ctx = { me, members, byId: (id) => members.find((m) => m.id === id) };
  return <MembersContext.Provider value={value}>{children}</MembersContext.Provider>;
}

export function useMembers(): Ctx {
  const ctx = useContext(MembersContext);
  if (!ctx) throw new Error('useMembers fora do MembersProvider');
  return ctx;
}

/** Moradores ativos, com o usuário logado primeiro. */
export function useActiveMembers(): Member[] {
  const { me, members } = useMembers();
  return members.filter((m) => m.active).sort((a, b) => Number(b.id === me.id) - Number(a.id === me.id));
}
