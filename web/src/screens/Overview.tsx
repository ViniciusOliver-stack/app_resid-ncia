import {
  ArrowRight, Bell, CalendarClock, CircleCheck, HandCoins, History, Package, Receipt, ShoppingCart, UtensilsCrossed, Users, Wallet, type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, errorMessage, type Overview as OverviewData } from '../api.ts';
import { useMembers } from '../members.tsx';
import { capFirst, days, formatBRL, formatDate, monthLabel, timeAgo } from '../money.ts';
import { Alert, Avatar, Badge, Button, Card, ErrorState, Loading, ProgressBar, cx } from '../ui.tsx';
import { TONES, describe } from './Activity.tsx';
import { Projection } from './Vr.tsx';

type Go = (tab: string) => void;

export function Overview({ onNavigate }: { onNavigate: Go }) {
  const { me, byId } = useMembers();
  const [data, setData] = useState<OverviewData>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await api.overview());
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Boa madrugada' : hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';

  if (error && !data) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <Loading rows={4} grid />;

  const empty = data.house.owedCents === 0 && data.vr.cards === 0 && data.pantry.total === 0 && data.shopping.open === 0;
  const who = (id: number | null | undefined): string => (id == null ? 'Sistema' : id === me.id ? 'você' : byId(id)?.displayName ?? 'Alguém');
  const monthPercent = data.me.owedCents === 0 ? 0 : (data.me.paidCents / data.me.owedCents) * 100;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight text-white">{greeting}, {me.displayName}</h1>
        <p className="mt-1 text-sm text-zinc-500">{capFirst(monthLabel(data.month))}</p>
      </header>

      {empty && <GettingStarted isAdmin={me.role === 'admin'} onNavigate={onNavigate} />}

      <section aria-label="Resumo" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat
          icon={Receipt} label="Suas contas do mês" onClick={() => onNavigate('bills')}
          value={formatBRL(data.me.remainingCents)}
          hint={data.me.owedCents === 0 ? 'Nenhuma conta neste mês' : data.me.remainingCents === 0 ? 'Tudo pago' : `falta de ${formatBRL(data.me.owedCents)}`}
          tone={data.me.owedCents > 0 && data.me.remainingCents === 0 ? 'green' : undefined}
        >
          {data.me.owedCents > 0 && <ProgressBar percent={monthPercent} tone={data.me.remainingCents === 0 ? 'green' : 'blue'} label={`${Math.round(monthPercent)}% das suas contas do mês pagas`} />}
        </Stat>
        <Stat
          icon={Package} label="Compras em aberto" onClick={() => onNavigate('purchases')}
          value={formatBRL(data.purchases.remainingCents)}
          hint={data.purchases.open === 0 ? 'Nada pendente' : `${data.purchases.open} ${data.purchases.open === 1 ? 'item' : 'itens'} com sua parte`}
        />
        <Stat
          icon={HandCoins} label="Seu crédito" onClick={() => onNavigate('settle')}
          value={formatBRL(data.me.creditCents)}
          hint={data.me.creditCents > 0 ? 'Use em "Pagar minha parte"' : 'Sem crédito guardado'}
          tone={data.me.creditCents > 0 ? 'blue' : undefined}
        />
        <Stat
          icon={Wallet} label="VR da casa" onClick={() => onNavigate('vr')}
          value={data.vr.cards === 0 ? '—' : formatBRL(data.vr.house.balanceCents)}
          hint={vrHint(data)}
          tone={data.vr.house.uncoveredDays > 0 ? 'orange' : undefined}
        />
      </section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Panel title="Vence em breve" icon={CalendarClock} action={['Ver contas', () => onNavigate('bills')]}>
          {data.dueSoon.length === 0 ? (
            <Calm>Nenhuma conta sua vence nos próximos 7 dias.</Calm>
          ) : (
            <ul className="space-y-2">
              {data.dueSoon.map((d) => (
                // Duas linhas: nome e valor em cima; vencimento, situação e o botão embaixo. Cabe em 360px.
                <li key={d.chargeId} className="rounded-2xl bg-black/20 px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="min-w-0 truncate text-sm font-medium text-white">{d.title}</p>
                    <span className="shrink-0 text-sm font-semibold text-white">{formatBRL(d.remainingCents)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-zinc-500">{formatDate(d.dueDate)}</span>
                    <Badge tone={d.daysLeft < 0 ? 'red' : d.daysLeft <= 1 ? 'orange' : 'zinc'}>{dueLabel(d.daysLeft)}</Badge>
                    <Button size="sm" variant="secondary" className="ml-auto" onClick={() => onNavigate(d.kind === 'fixa' ? 'bills' : 'purchases')}>Pagar</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Acertos" icon={HandCoins} action={['Abrir acerto', () => onNavigate('settle')]}>
          {data.debts.length === 0 ? (
            <Calm>Nada a acertar com ninguém.</Calm>
          ) : (
            <ul className="space-y-2">
              {data.debts.map((d) => {
                const owes = d.fromId === me.id;
                const other = byId(owes ? d.toId : d.fromId);
                return (
                  <li key={`${d.fromId}-${d.toId}`} className="flex items-center gap-3 rounded-2xl bg-black/20 px-4 py-2.5">
                    <Avatar name={other?.displayName ?? '?'} color={other?.color ?? ''} size="sm" />
                    <p className="min-w-0 flex-1 truncate text-sm text-zinc-300">
                      {owes ? <>Você deve a <span className="font-medium text-white">{other?.displayName}</span></> : <><span className="font-medium text-white">{other?.displayName}</span> deve a você</>}
                    </p>
                    <span className={cx('text-sm font-semibold', owes ? 'text-orange-400' : 'text-green-400')}>{formatBRL(d.cents)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      {data.vr.cards > 0 ? (
        <Projection house={data.vr.house} />
      ) : !empty && (
        <Card className="flex flex-wrap items-center gap-4">
          <span className="grid size-11 place-items-center rounded-2xl bg-white/5 text-zinc-400"><Wallet size={20} strokeWidth={1.5} /></span>
          <div className="min-w-0 flex-1">
            <p className="font-medium text-white">Cadastre o cartão de VR</p>
            <p className="text-sm text-zinc-500">Com o dia e o valor da recarga, o app mostra até quando o dinheiro da casa dura.</p>
          </div>
          <Button variant="secondary" onClick={() => onNavigate('vr')}>Cadastrar</Button>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Panel title="Despensa e lista" icon={UtensilsCrossed} action={['Ver lista', () => onNavigate('list')]}>
          <button type="button" onClick={() => onNavigate('list')} className="mb-3 flex w-full items-center gap-3 rounded-2xl bg-black/20 px-4 py-3 text-left hover:bg-black/30">
            <ShoppingCart size={18} strokeWidth={1.75} className="text-cyan-400" />
            <span className="flex-1 text-sm text-zinc-300">
              <span className="font-medium text-white">{data.shopping.open}</span> {data.shopping.open === 1 ? 'item' : 'itens'} na lista
              {data.shopping.mine > 0 && <> · <span className="text-blue-400">{data.shopping.mine} {data.shopping.mine === 1 ? 'é seu' : 'são seus'}</span></>}
            </span>
            <ArrowRight size={15} className="text-zinc-600" />
          </button>
          {data.pantry.attention.length === 0 ? (
            <Calm>{data.pantry.total === 0 ? 'A despensa ainda está vazia.' : 'Nada acabando por enquanto.'}</Calm>
          ) : (
            <ul className="space-y-2">
              {data.pantry.attention.map((p) => (
                <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-black/20 px-4 py-2.5">
                  <p className="min-w-0 flex-1 truncate text-sm text-white">{p.name}</p>
                  {p.onList && <Badge tone="blue">Na lista</Badge>}
                  <Badge tone={p.status === 'comprar' ? 'red' : 'orange'}>
                    {p.status === 'comprar' ? 'Acabou' : p.status === 'acabando' ? 'Acabando' : p.daysLeft !== null && p.daysLeft <= 0 ? 'Deve acabar hoje' : `Acaba em ${days(p.daysLeft!)}`}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Avisos para você" icon={Bell} action={['Abrir avisos', () => onNavigate('notices')]}>
          {data.unread > 0 && (
            <button type="button" onClick={() => onNavigate('notices')} className="mb-3 w-full rounded-2xl bg-blue-500/10 px-4 py-2.5 text-left text-sm text-blue-300 hover:bg-blue-500/15">
              {data.unread} {data.unread === 1 ? 'notificação não lida' : 'notificações não lidas'}
            </button>
          )}
          {data.notices.latest.length === 0 ? (
            <Calm>Nenhum aviso pendente para você.</Calm>
          ) : (
            <ul className="space-y-2">
              {data.notices.latest.map((n) => {
                const author = byId(n.createdBy);
                return (
                  <li key={n.id} className="flex items-start gap-3 rounded-2xl bg-black/20 px-4 py-2.5">
                    <Avatar name={author?.displayName ?? '?'} color={author?.color ?? ''} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 break-words text-sm text-white">{n.body}</p>
                      <p className="text-xs text-zinc-500">{author?.displayName} · {timeAgo(n.createdAt)}</p>
                    </div>
                  </li>
                );
              })}
              {data.notices.forMe > data.notices.latest.length && <li className="px-1 text-xs text-zinc-500">e mais {data.notices.forMe - data.notices.latest.length}</li>}
            </ul>
          )}
        </Panel>
      </div>

      {data.activity.length > 0 && (
        <Panel title="Atividade recente" icon={History} action={['Ver tudo', () => onNavigate('activity')]}>
          <ul className="space-y-3">
            {data.activity.map((e) => {
              const actor = e.actorId == null ? undefined : byId(e.actorId);
              const { icon: Icon, tone, text } = describe(e, who);
              return (
                <li key={e.id} className="flex items-start gap-3">
                  <span className={cx('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full', TONES[tone])}><Icon size={13} strokeWidth={2.25} /></span>
                  <p className="min-w-0 flex-1 text-sm leading-relaxed text-zinc-400">
                    <span className="font-medium text-white">{e.actorId === me.id ? 'Você' : actor?.displayName ?? 'Alguém'}</span> {text}
                  </p>
                  <time dateTime={e.at} className="shrink-0 text-xs text-zinc-600">{timeAgo(e.at)}</time>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

function vrHint(d: OverviewData): string {
  if (d.vr.cards === 0) return 'Nenhum cartão cadastrado';
  const h = d.vr.house;
  if (h.confidence === 'sem_dados') return 'Lance gastos para ver a projeção';
  if (h.uncoveredDays > 0) return `Ficam ${days(h.uncoveredDays)} sem VR até a recarga`;
  return h.nextRechargeDate ? `Próxima recarga ${formatDate(h.nextRechargeDate)}` : 'Cobre os próximos meses';
}

const dueLabel = (n: number): string =>
  n < 0 ? `Venceu há ${days(-n)}` : n === 0 ? 'Vence hoje' : n === 1 ? 'Vence amanhã' : `Em ${days(n)}`;

function Stat({ icon: Icon, label, value, hint, tone, onClick, children }: {
  icon: LucideIcon; label: string; value: string; hint: string; tone?: 'green' | 'blue' | 'orange'; onClick: () => void; children?: ReactNode;
}) {
  const color = { green: 'text-green-400', blue: 'text-blue-400', orange: 'text-orange-400' };
  return (
    <button type="button" onClick={onClick} className="flex flex-col rounded-3xl border border-line bg-card p-4 text-left transition-colors hover:bg-card-hover lg:p-5">
      <span className="flex items-center gap-2 text-xs text-zinc-500"><Icon size={14} strokeWidth={1.75} />{label}</span>
      <span className={cx('mt-2 text-xl font-semibold tracking-tight lg:text-2xl', tone ? color[tone] : 'text-white')}>{value}</span>
      <span className="mt-1 text-xs text-zinc-500">{hint}</span>
      {children && <span className="mt-3 block">{children}</span>}
    </button>
  );
}

function Panel({ title, icon: Icon, action, children }: { title: string; icon: LucideIcon; action: [string, () => void]; children: ReactNode }) {
  return (
    <Card>
      <div className="mb-4 flex items-center gap-2">
        <Icon size={16} strokeWidth={1.75} className="text-zinc-500" />
        <h2 className="flex-1 font-medium text-white">{title}</h2>
        <button type="button" onClick={action[1]} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-zinc-500 hover:bg-white/5 hover:text-white">
          {action[0]} <ArrowRight size={12} />
        </button>
      </div>
      {children}
    </Card>
  );
}

const Calm = ({ children }: { children: ReactNode }) => (
  <p className="flex items-center gap-2 rounded-2xl bg-black/20 px-4 py-3 text-sm text-zinc-500"><CircleCheck size={15} strokeWidth={1.75} className="text-green-500/70" />{children}</p>
);

function GettingStarted({ isAdmin, onNavigate }: { isAdmin: boolean; onNavigate: Go }) {
  const steps: { icon: LucideIcon; title: string; hint: string; tab: string; show: boolean }[] = [
    { icon: Users, title: 'Cadastre os moradores', hint: 'Crie o acesso de cada pessoa e gere a senha inicial.', tab: 'users', show: isAdmin },
    { icon: Receipt, title: 'Cadastre as contas fixas', hint: 'Aluguel, condomínio, internet e o que se repete todo mês.', tab: 'registry', show: isAdmin },
    { icon: Wallet, title: 'Cadastre o seu cartão de VR', hint: 'Com o dia e o valor da recarga.', tab: 'vr', show: true },
    { icon: UtensilsCrossed, title: 'Monte a despensa', hint: 'Adicione o que a casa já tem e comece a lista de compras.', tab: 'pantry', show: true },
  ];
  return (
    <Card className="border-blue-500/30 bg-gradient-to-br from-blue-600/10 to-indigo-600/5">
      <h2 className="text-lg font-semibold text-white">Vamos começar</h2>
      <p className="mt-1 text-sm text-zinc-400">A casa ainda está vazia. Estes são os primeiros passos:</p>
      <ol className="mt-4 grid grid-cols-1 gap-2 md:grid-cols-2">
        {steps.filter((s) => s.show).map((s, i) => (
          <li key={s.tab}>
            <button type="button" onClick={() => onNavigate(s.tab)} className="flex w-full items-center gap-3 rounded-2xl bg-black/20 p-3 text-left hover:bg-black/30">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-blue-600 text-sm font-semibold text-white">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium text-white"><s.icon size={14} strokeWidth={1.75} />{s.title}</span>
                <span className="block text-xs text-zinc-500">{s.hint}</span>
              </span>
              <ArrowRight size={15} className="text-zinc-600" />
            </button>
          </li>
        ))}
      </ol>
    </Card>
  );
}
