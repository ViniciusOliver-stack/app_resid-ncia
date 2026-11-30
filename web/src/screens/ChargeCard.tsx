import { Calendar, Paperclip, Store, Wallet } from 'lucide-react';
import { useState } from 'react';
import type { Charge } from '../api.ts';
import { ChargeIcon } from '../icons.tsx';
import { useMembers } from '../members.tsx';
import { formatBRL, formatDate } from '../money.ts';
import { TagChip } from '../tags.tsx';
import { Avatar, Badge, Button, ProgressBar, cx } from '../ui.tsx';
import { AttachBoletoModal, ProofLink, useScanEnabled } from './Proof.tsx';

const STATUS = {
  paga: { tone: 'green', label: 'Paga', bar: 'green' },
  pendente: { tone: 'orange', label: 'Pendente', bar: 'blue' },
  vencida: { tone: 'red', label: 'Vencida', bar: 'red' },
} as const;

/** Cartão de uma cobrança: valor, progresso e a parte de cada morador. */
export function ChargeCard({ charge, onPay, actions, onChanged }: {
  charge: Charge;
  onPay: (userId: number) => void;
  actions?: React.ReactNode;
  /** Chamado depois de anexar um boleto, para a tela recarregar. */
  onChanged?: (message?: string) => void;
}) {
  const { me, byId } = useMembers();
  const scanOn = useScanEnabled();
  const [attaching, setAttaching] = useState(false);
  const status = STATUS[charge.status];
  const percent = charge.totalCents === 0 ? 0 : (charge.paidCents / charge.totalCents) * 100;
  const mine = charge.shares.find((s) => s.userId === me.id);
  const payee = charge.payeeId ? byId(charge.payeeId) : undefined;
  const canAttach = scanOn && (!!mine || charge.createdBy === me.id || me.role === 'admin');

  return (
    <article className={cx('flex flex-col rounded-3xl border border-line bg-card p-5 transition-colors hover:bg-card-hover', charge.archived && 'opacity-60')}>
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/5 text-zinc-300"><ChargeIcon name={charge.icon} /></span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-medium text-white">{charge.title}</h3>
          {charge.description && <p className="mt-0.5 line-clamp-2 text-sm text-zinc-500">{charge.description}</p>}
        </div>
        <Badge tone={charge.archived ? 'zinc' : status.tone}>{charge.archived ? 'Arquivada' : status.label}</Badge>
      </div>

      {charge.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">{charge.tags.map((t) => <TagChip key={t.id} tag={t} />)}</div>
      )}

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
        {charge.store && <span className="inline-flex items-center gap-1.5"><Store size={13} strokeWidth={1.75} />{charge.store}</span>}
        {charge.dueDate && <span className="inline-flex items-center gap-1.5"><Calendar size={13} strokeWidth={1.75} />Vence {formatDate(charge.dueDate)}</span>}
      </div>

      <div className="mt-4 space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-lg font-semibold tracking-tight text-white">{formatBRL(charge.paidCents)}</span>
          <span className="text-sm text-zinc-500">de {formatBRL(charge.totalCents)}</span>
        </div>
        <ProgressBar percent={percent} tone={status.bar} label={`${charge.title}: ${Math.round(percent)}% pago`} />
      </div>

      {payee && (
        <p className="mt-3 inline-flex items-center gap-1.5 text-xs text-zinc-400">
          <Avatar name={payee.displayName} color={payee.color} size="sm" />
          {payee.id === me.id ? 'Você recebe as partes dos outros' : `Pagar a ${payee.displayName}`}
        </p>
      )}

      <ul className="mt-4 space-y-2 border-t border-line pt-4">
        {charge.shares.map((s) => {
          const person = byId(s.userId);
          const done = s.remainingCents === 0;
          return (
            <li key={s.userId} className="flex items-center gap-2.5 text-sm">
              <Avatar name={person?.displayName ?? '?'} color={person?.color ?? ''} size="sm" />
              <span className="min-w-0 flex-1 truncate text-zinc-300">{person?.displayName ?? '—'}</span>
              <span className={done ? 'text-green-400' : 'text-zinc-400'}>
                {done ? `Pagou ${formatBRL(s.amountCents)}` : `${formatBRL(s.paidCents)} / ${formatBRL(s.amountCents)}`}
              </span>
            </li>
          );
        })}
      </ul>

      {!charge.archived && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {mine && mine.remainingCents > 0 && (
            <Button size="sm" icon={<Wallet size={14} />} onClick={() => onPay(me.id)}>Pagar minha parte</Button>
          )}
          {charge.attachmentId && <ProofLink attachmentId={charge.attachmentId} label="Ver boleto" />}
          {canAttach && (
            <Button variant="ghost" size="sm" icon={<Paperclip size={14} />} onClick={() => setAttaching(true)}>
              {charge.attachmentId ? 'Trocar boleto' : 'Anexar boleto'}
            </Button>
          )}
          {actions}
        </div>
      )}
      {attaching && (
        <AttachBoletoModal charge={charge} onClose={() => setAttaching(false)} onDone={(message) => { setAttaching(false); onChanged?.(message); }} />
      )}
    </article>
  );
}
