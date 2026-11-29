import {
  AlertTriangle, Archive, Ban, Check, CreditCard, HandCoins, History, KeyRound, LogIn, MessageSquare, PackagePlus, PackageX, Paperclip, ReceiptText, ScanLine, Pencil, Plus, Receipt, ShieldCheck,
  ShoppingCart, Tag, Trash2, Undo2, UserCog, Wallet, type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, errorMessage, type ActivityEvent } from '../api.ts';
import { useMembers } from '../members.tsx';
import { days, formatBRL, monthLabel } from '../money.ts';
import { Alert, Avatar, Button, EmptyState, PageHeader, Wait, cx } from '../ui.tsx';

type Tone = 'blue' | 'green' | 'orange' | 'red' | 'zinc' | 'amber';

// Cores sólidas com ícone branco: sobre o fundo escuro, tons translúcidos quase somem.
export const TONES: Record<Tone, string> = {
  blue: 'bg-blue-600 text-white',
  green: 'bg-green-600 text-white',
  orange: 'bg-orange-500 text-white',
  red: 'bg-red-600 text-white',
  amber: 'bg-amber-500 text-white',
  zinc: 'bg-zinc-600 text-white',
};

type Described = { icon: LucideIcon; tone: Tone; text: ReactNode };

const B = ({ children }: { children: ReactNode }) => <span className="font-medium text-white">{children}</span>;

type Detail = Record<string, unknown>;
const num = (d: Detail, k: string): number => (typeof d[k] === 'number' ? (d[k] as number) : 0);
const str = (d: Detail, k: string): string => (typeof d[k] === 'string' ? (d[k] as string) : '');

export function describe(e: ActivityEvent, who: (id: number | null | undefined) => string): Described {
  const d: Detail = e.detail && typeof e.detail === 'object' ? e.detail : {};
  const raw = typeof e.detail === 'string' ? e.detail : '';
  // Eventos gravados antes do formato atual guardavam só o valor em centavos, como texto.
  const legacyCents = /^\d+$/.test(raw) ? Number(raw) : 0;
  const cents = (k: string) => num(d, k) || (k === 'amountCents' ? legacyCents : 0);
  const money = (k: string) => <B>{formatBRL(cents(k))}</B>;

  switch (e.action) {
    case 'charge.create':
      return { icon: Plus, tone: 'blue', text: <>criou o item <B>{str(d, 'title')}</B> de {money('totalCents')}{num(d, 'people') > 1 ? `, dividido entre ${num(d, 'people')}` : ''}</> };
    case 'charge.update': {
      const changed = num(d, 'previousCents') !== num(d, 'totalCents');
      return {
        icon: Pencil, tone: 'amber',
        text: <>alterou <B>{str(d, 'title')}</B>{changed && <> de {formatBRL(num(d, 'previousCents'))} para {money('totalCents')}</>}{num(d, 'releasedCents') > 0 && <>. {formatBRL(num(d, 'releasedCents'))} pagos voltaram como crédito</>}</>,
      };
    }
    case 'charge.archive': return { icon: Archive, tone: 'zinc', text: <>arquivou <B>{str(d, 'title')}</B></> };
    case 'charge.delete': return { icon: Trash2, tone: 'red', text: <>removeu <B>{str(d, 'title')}</B></> };
    case 'bill.create':
      return { icon: Receipt, tone: 'blue', text: <>cadastrou a conta fixa <B>{str(d, 'title')}</B> ({d.amountCents == null ? 'valor variável' : formatBRL(num(d, 'amountCents'))})</> };
    case 'bill.update': {
      const from = d.effectiveFrom === 'current' ? ', valendo a partir do mês atual' : d.effectiveFrom === 'next' ? ', valendo a partir do mês seguinte' : '';
      return { icon: Pencil, tone: 'amber', text: <>alterou a conta fixa <B>{str(d, 'title')}</B>{from}{num(d, 'releasedCents') > 0 && <>. {formatBRL(num(d, 'releasedCents'))} pagos voltaram como crédito</>}</> };
    }
    case 'bill.month':
      return { icon: Receipt, tone: 'blue', text: <>informou {money('amountCents')} para <B>{str(d, 'title')}</B> em {str(d, 'month') ? monthLabel(str(d, 'month')) : 'um mês'}</> };
    case 'payment.create': {
      const forOther = typeof d.payerId === 'number' && d.payerId !== e.actorId;
      const kept = d.mode === 'credit';
      return {
        icon: Wallet, tone: 'green',
        text: <>{kept ? 'guardou' : 'registrou'} {money('amountCents')}{kept ? ' como crédito' : ' de pagamento'}{forOther && <> em nome de <B>{who(d.payerId as number)}</B></>}{!kept && num(d, 'creditCents') > 0 && <>, com {formatBRL(num(d, 'creditCents'))} de crédito</>}</>,
      };
    }
    case 'payment.delete': return { icon: Undo2, tone: 'orange', text: <>desfez um pagamento de {money('amountCents')}{typeof d.payerId === 'number' && d.payerId !== e.actorId && <> de <B>{who(d.payerId as number)}</B></>}</> };
    case 'credit.use': {
      const titles = Array.isArray(d.titles) ? (d.titles as string[]).join(', ') : '';
      return { icon: CreditCard, tone: 'blue', text: <>usou {money('amountCents')} de crédito{titles && <> em <B>{titles}</B></>}</> };
    }
    case 'settlement.create':
      return { icon: HandCoins, tone: 'green', text: <>{typeof d.fromId === 'number' && d.fromId !== e.actorId ? <><B>{who(d.fromId as number)}</B> repassou</> : 'repassou'} {money('amountCents')} a <B>{who(d.toId as number)}</B></> };
    case 'settlement.delete': return { icon: Undo2, tone: 'orange', text: <>desfez um repasse de {money('amountCents')} a <B>{who(d.toId as number)}</B></> };
    case 'tag.create': return { icon: Tag, tone: 'zinc', text: <>criou a tag <B>{str(d, 'name')}</B></> };

    case 'notice.create': return { icon: MessageSquare, tone: 'blue', text: <>enviou um aviso{d.everyone === true ? ' para todos' : <> para {num(d, 'recipients')} {num(d, 'recipients') === 1 ? 'morador' : 'moradores'}</>}: “{str(d, 'body')}”</> };
    case 'notice.done': return { icon: Check, tone: 'green', text: <>concluiu o aviso “{str(d, 'body')}”{typeof d.authorId === 'number' && d.authorId !== e.actorId && <> de <B>{who(d.authorId)}</B></>}</> };
    case 'notice.delete': return { icon: Trash2, tone: 'zinc', text: <>apagou o aviso “{str(d, 'body')}”</> };
    case 'vr.card.create': return { icon: CreditCard, tone: 'blue', text: <>cadastrou o cartão de VR{typeof d.ownerId === 'number' && d.ownerId !== e.actorId ? <> de <B>{who(d.ownerId)}</B></> : ''}, com recarga dia {num(d, 'rechargeDay')}</> };
    case 'vr.card.update': return { icon: Pencil, tone: 'amber', text: <>alterou o cartão de VR{typeof d.ownerId === 'number' && d.ownerId !== e.actorId ? <> de <B>{who(d.ownerId)}</B></> : ''}: recarga dia {num(d, 'rechargeDay')}, {money('rechargeAmountCents')}</> };
    case 'vr.tx.create': {
      const kind = str(d, 'kind');
      return { icon: Wallet, tone: kind === 'recarga' ? 'green' : kind === 'gasto' ? 'orange' : 'zinc', text: <>lançou {kind === 'gasto' ? 'um gasto' : kind === 'recarga' ? 'uma recarga' : 'um ajuste'} de {money('amountCents')} no VR</> };
    }
    case 'vr.tx.delete': return { icon: Undo2, tone: 'orange', text: <>apagou um lançamento de {money('amountCents')} do VR</> };
    case 'pantry.stock': return { icon: PackagePlus, tone: 'green', text: <>colocou <B>{str(d, 'product')}</B> no estoque{num(d, 'priceCents') > 0 && <> por {formatBRL(num(d, 'priceCents'))}</>}{d.vr === true && ', pago com VR'}</> };
    case 'pantry.scan': return { icon: ScanLine, tone: 'blue', text: <>leu uma nota de mercado por foto ({num(d, 'photos')} {num(d, 'photos') === 1 ? 'foto' : 'fotos'}, {num(d, 'items')} itens)</> };
    case 'pantry.receipt': return { icon: ReceiptText, tone: 'green', text: <>lançou uma nota de mercado: {num(d, 'count')} itens{num(d, 'totalCents') > 0 && <>, {formatBRL(num(d, 'totalCents'))}</>}{d.vr === true && ', pago com VR'}</> };
    case 'finance.scan': return { icon: ScanLine, tone: 'blue', text: <>leu {str(d, 'kind') === 'boleto' ? 'um boleto' : 'um comprovante'} por foto{num(d, 'amountCents') > 0 && <> ({formatBRL(num(d, 'amountCents'))})</>}</> };
    case 'charge.attach': return { icon: Paperclip, tone: 'green', text: <>anexou o boleto de <B>{str(d, 'title')}</B></> };
    case 'pantry.low': return { icon: AlertTriangle, tone: 'orange', text: <>marcou <B>{str(d, 'product')}</B> como acabando{d.addedToList === true && ' e já foi para a lista'}</> };
    case 'pantry.finished': return { icon: PackageX, tone: 'red', text: <>marcou <B>{str(d, 'product')}</B> como acabou (durou {days(num(d, 'durationDays'))}){d.addedToList === true && ' e foi para a lista'}</> };
    case 'pantry.restore': return { icon: Undo2, tone: 'zinc', text: <>desfez o "acabou" de <B>{str(d, 'product')}</B></> };
    case 'shopping.add': return { icon: ShoppingCart, tone: 'blue', text: <>pôs <B>{str(d, 'product')}</B> na lista de compras</> };
    case 'shopping.assign': return { icon: ShoppingCart, tone: 'zinc', text: <>passou <B>{str(d, 'product')}</B> para {d.assigneeId == null ? 'ninguém' : <B>{who(d.assigneeId as number)}</B>}</> };
    case 'shopping.remove': return { icon: Trash2, tone: 'zinc', text: <>tirou <B>{str(d, 'product')}</B> da lista de compras</> };
    case 'shopping.checkout': return { icon: ShoppingCart, tone: 'green', text: <>fez compras: {num(d, 'count')} {num(d, 'count') === 1 ? 'item' : 'itens'}{num(d, 'totalCents') > 0 && <> por {money('totalCents')}</>}{d.vr === true && ', pago com VR'}</> };

    case 'login': return { icon: LogIn, tone: 'zinc', text: <>entrou no app</> };
    case 'login.2fa': return { icon: ShieldCheck, tone: 'zinc', text: <>entrou com a verificação em duas etapas</> };
    case 'login.locked': return { icon: Ban, tone: 'red', text: <>teve o acesso bloqueado após várias senhas erradas</> };
    case 'password.change': return { icon: KeyRound, tone: 'zinc', text: <>trocou a própria senha</> };
    case '2fa.enable': return { icon: ShieldCheck, tone: 'green', text: <>ativou a verificação em duas etapas</> };
    case '2fa.disable': return { icon: ShieldCheck, tone: 'orange', text: <>desativou a verificação em duas etapas</> };
    case 'user.create': return { icon: UserCog, tone: 'blue', text: <>criou o acesso de <B>{who(e.targetId)}</B> como {raw === 'admin' ? 'administrador' : 'morador'}</> };
    case 'user.role': return { icon: UserCog, tone: 'amber', text: <>mudou o papel de <B>{who(e.targetId)}</B> ({raw.replace('member', 'morador').replace('admin', 'administrador')})</> };
    case 'user.deactivate': return { icon: Ban, tone: 'red', text: <>desativou <B>{who(e.targetId)}</B></> };
    case 'user.activate': return { icon: UserCog, tone: 'green', text: <>reativou <B>{who(e.targetId)}</B></> };
    case 'user.reset_password': return { icon: KeyRound, tone: 'amber', text: <>gerou uma nova senha para <B>{who(e.targetId)}</B></> };
    case 'user.reset_2fa': return { icon: ShieldCheck, tone: 'amber', text: <>removeu as duas etapas de <B>{who(e.targetId)}</B></> };
    default: return { icon: History, tone: 'zinc', text: <>{e.action}</> };
  }
}

const dayKey = (iso: string): string => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function dayLabel(key: string): string {
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  if (key === today) return 'Hoje';
  if (key === yesterday) return 'Ontem';
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d));
}

const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function Activity() {
  const { me, members, byId } = useMembers();
  const [events, setEvents] = useState<ActivityEvent[]>();
  const [next, setNext] = useState<number | null>(null);
  const [userId, setUserId] = useState<number | undefined>();
  const [error, setError] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.activity({ userId });
      setEvents(res.events);
      setNext(res.nextBefore);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [userId]);
  useEffect(() => {
    setEvents(undefined);
    void load();
  }, [load]);

  const more = async () => {
    if (!next) return;
    setLoadingMore(true);
    try {
      const res = await api.activity({ userId, before: next });
      setEvents((cur) => [...(cur ?? []), ...res.events]);
      setNext(res.nextBefore);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  };

  const who = (id: number | null | undefined): string => (id == null ? 'Sistema' : id === me.id ? 'você' : byId(id)?.displayName ?? 'Alguém');

  const groups: { key: string; items: ActivityEvent[] }[] = [];
  for (const e of events ?? []) {
    const key = dayKey(e.at);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(e);
    else groups.push({ key, items: [e] });
  }

  return (
    <>
      <PageHeader
        title="Atividade"
        subtitle={me.role === 'admin' ? 'Tudo que cada morador fez no app, inclusive acessos e cadastros.' : 'O que cada morador fez nas contas, compras e pagamentos da casa.'}
      />
      <div className="mb-6 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por morador">
        <button
          type="button" onClick={() => setUserId(undefined)} aria-pressed={userId === undefined}
          className={cx('rounded-full px-3 py-1 text-sm', userId === undefined ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300')}
        >
          Todos
        </button>
        {members.filter((m) => m.active || me.role === 'admin').map((m) => (
          <button
            key={m.id} type="button" onClick={() => setUserId(m.id)} aria-pressed={userId === m.id}
            className={cx('inline-flex items-center gap-2 rounded-full py-1 pl-1.5 pr-3 text-sm', userId === m.id ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300')}
          >
            <Avatar name={m.displayName} color={m.color} size="sm" /> {m.displayName}
          </button>
        ))}
      </div>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!events ? <Wait error={error} onRetry={load} /> : events.length === 0 ? (
        <EmptyState icon={<History size={30} strokeWidth={1.5} />} title="Nada por aqui ainda">
          As ações de cada morador aparecem aqui assim que acontecem.
        </EmptyState>
      ) : (
        <div className="space-y-8">
          {groups.map((g) => (
            <section key={g.key} aria-label={dayLabel(g.key)}>
              <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-zinc-500">{dayLabel(g.key)}</h2>
              <ol className="relative space-y-4 border-l border-line pl-8">
                {g.items.map((e) => {
                  const actor = e.actorId == null ? undefined : byId(e.actorId);
                  const { icon: Icon, tone, text } = describe(e, who);
                  return (
                    <li key={e.id} className="relative">
                      <span className="absolute -left-[3.25rem] top-0">
                        <span className="relative block">
                          <Avatar name={actor?.displayName ?? '·'} color={actor?.color ?? ''} size="lg" />
                          <span className={cx('absolute -bottom-1.5 -right-1.5 grid size-6 place-items-center rounded-full ring-2 ring-window', TONES[tone])}>
                            <Icon size={13} strokeWidth={2.25} />
                          </span>
                        </span>
                      </span>
                      <p className="text-sm leading-relaxed text-zinc-400">
                        <span className="font-medium text-white">{e.actorId == null ? 'Sistema' : e.actorId === me.id ? 'Você' : actor?.displayName ?? 'Alguém'}</span>{' '}
                        {text}
                      </p>
                      <time dateTime={e.at} className="text-xs text-zinc-600">{time.format(new Date(e.at))}</time>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
          {next && <Button variant="secondary" loading={loadingMore} onClick={more} className="w-full">Carregar mais</Button>}
        </div>
      )}
    </>
  );
}
