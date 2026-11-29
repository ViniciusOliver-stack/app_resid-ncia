import {
  Bell, BellOff, BellRing, Check, HandCoins, MessageSquare, Receipt, RotateCcw, Send, ShoppingCart, Trash2, UtensilsCrossed, Wallet, type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type AppNotification, type Notice } from '../api.ts';
import { useActiveMembers, useMembers } from '../members.tsx';
import { timeAgo } from '../money.ts';
import { disablePush, enablePush, needsInstallForPush, pushState, pushSupported, type PushState } from '../push.ts';
import { Alert, Avatar, AvatarStack, Badge, Button, Card, EmptyState, PageHeader, Wait, cx } from '../ui.tsx';

type Tab = 'avisos' | 'notificacoes';

export function Notices({ onNavigate, onUnreadChange, initialTab = 'avisos' }: {
  onNavigate: (tab: string) => void;
  onUnreadChange: () => void;
  initialTab?: Tab;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [unread, setUnread] = useState(0);

  const refreshUnread = useCallback(() => {
    api.unreadCount().then((r) => setUnread(r.unread)).catch(() => undefined);
  }, []);
  useEffect(refreshUnread, [refreshUnread]);

  return (
    <>
      <PageHeader title="Avisos" subtitle="Recados entre os moradores e os alertas automáticos da casa." />
      <div className="mb-6 inline-flex rounded-full border border-line bg-card p-1" role="tablist">
        {([['avisos', 'Avisos'], ['notificacoes', 'Notificações']] as const).map(([id, label]) => (
          <button
            key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={cx('inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm transition-colors', tab === id ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300')}
          >
            {label}
            {id === 'notificacoes' && unread > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-blue-600 px-1.5 text-[11px] font-semibold text-white">{unread}</span>}
          </button>
        ))}
      </div>
      {tab === 'avisos'
        ? <NoticeBoard onChanged={onUnreadChange} />
        : <Center onNavigate={onNavigate} onChanged={() => { refreshUnread(); onUnreadChange(); }} />}
    </>
  );
}

// ───────────── Avisos entre moradores

function NoticeBoard({ onChanged }: { onChanged: () => void }) {
  const { me, byId } = useMembers();
  const members = useActiveMembers();
  const [data, setData] = useState<{ open: Notice[]; done: Notice[] }>();
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [everyone, setEveryone] = useState(true);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api.notices());
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.createNotice(everyone ? { body: text.trim(), all: true } : { body: text.trim(), recipientIds: picked });
      setText('');
      await load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const toggle = (id: number) => setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const canSend = text.trim().length > 0 && (everyone || picked.length > 0);

  const card = (n: Notice, done: boolean) => {
    const author = byId(n.createdBy);
    const people = n.recipients.map((id) => byId(id)).filter((m): m is NonNullable<typeof m> => !!m);
    const mine = n.recipients.includes(me.id);
    const canAct = mine || n.createdBy === me.id || me.role === 'admin';
    const doneBy = n.doneBy ? byId(n.doneBy) : undefined;
    return (
      <li key={n.id} className={cx('rounded-3xl border bg-card p-5', mine && !done ? 'border-blue-500/40' : 'border-line', done && 'opacity-70')}>
        <div className="flex items-start gap-3">
          <Avatar name={author?.displayName ?? '?'} color={author?.color ?? ''} size="lg" />
          <div className="min-w-0 flex-1">
            <p className="text-sm text-zinc-400">
              <span className="font-medium text-white">{n.createdBy === me.id ? 'Você' : author?.displayName ?? 'Alguém'}</span>
              {' '}· {timeAgo(n.createdAt)}
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-white">{n.body}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <span>Para</span>
              <AvatarStack people={people.map((p) => ({ name: p.displayName, color: p.color }))} />
              <span>{n.recipients.length === members.length && members.length > 1 ? 'todos' : people.map((p) => (p.id === me.id ? 'você' : p.displayName)).join(', ')}</span>
              {mine && !done && <Badge tone="blue">É para você</Badge>}
              {done && <span>· concluído {n.doneAt ? timeAgo(n.doneAt) : ''}{doneBy ? ` por ${doneBy.id === me.id ? 'você' : doneBy.displayName}` : ''}</span>}
            </div>
          </div>
        </div>
        {canAct && (
          <div className="mt-4 flex flex-wrap gap-2">
            {done
              ? <Button variant="secondary" size="sm" icon={<RotateCcw size={14} />} onClick={() => void act(() => api.reopenNotice(n.id))}>Reabrir</Button>
              : <Button size="sm" icon={<Check size={14} />} onClick={() => void act(() => api.doneNotice(n.id))}>Concluir</Button>}
            {(n.createdBy === me.id || me.role === 'admin') && (
              <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => void act(() => api.deleteNotice(n.id))}>Apagar</Button>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
      <form onSubmit={send} className="space-y-4 rounded-3xl border border-line bg-card p-5 xl:col-span-2 xl:self-start">
        <h2 className="font-medium text-white">Novo aviso</h2>
        <div>
          <label htmlFor="notice-text" className="mb-1.5 block pl-4 text-xs font-medium text-zinc-400">O que precisa ser feito ou lembrado?</label>
          <textarea
            id="notice-text" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={3}
            placeholder="Ex.: Pagar o boleto do gás até sexta"
            className="w-full resize-none rounded-3xl border border-line bg-window px-4 py-3 text-sm text-white placeholder:text-zinc-600 hover:border-zinc-600"
          />
          <p className="mt-1 pr-2 text-right text-xs text-zinc-600">{text.length}/500</p>
        </div>
        <fieldset>
          <legend className="pl-4 text-xs font-medium text-zinc-400">Para quem</legend>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button
              type="button" aria-pressed={everyone} onClick={() => setEveryone(true)}
              className={cx('rounded-full px-3 py-1.5 text-sm', everyone ? 'bg-blue-600 text-white' : 'bg-white/5 text-zinc-400 hover:text-white')}
            >
              Todos
            </button>
            {members.map((m) => {
              const on = !everyone && picked.includes(m.id);
              return (
                <button
                  key={m.id} type="button" aria-pressed={on}
                  onClick={() => { setEveryone(false); toggle(m.id); }}
                  className={cx('inline-flex items-center gap-2 rounded-full py-1 pl-1.5 pr-3 text-sm', on ? 'bg-blue-600 text-white' : 'bg-white/5 text-zinc-400 hover:text-white')}
                >
                  <Avatar name={m.displayName} color={m.color} size="sm" /> {m.id === me.id ? 'Eu' : m.displayName}
                </button>
              );
            })}
          </div>
        </fieldset>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} disabled={!canSend} icon={<Send size={15} />} className="w-full">Enviar aviso</Button>
      </form>

      <div className="xl:col-span-3">
        {!data ? <Wait error={error} onRetry={load} /> : data.open.length === 0 ? (
          <EmptyState icon={<MessageSquare size={30} strokeWidth={1.5} />} title="Nenhum aviso pendente">Escreva um aviso e escolha quem precisa ver.</EmptyState>
        ) : (
          <ul className="space-y-3">{data.open.map((n) => card(n, false))}</ul>
        )}
        {data && data.done.length > 0 && (
          <details className="mt-6 rounded-2xl border border-line">
            <summary className="cursor-pointer px-4 py-3 text-sm text-zinc-400 hover:text-white">Concluídos ({data.done.length})</summary>
            <ul className="space-y-3 border-t border-line p-3">{data.done.map((n) => card(n, true))}</ul>
          </details>
        )}
      </div>
    </div>
  );
}

// ───────────── Central de notificações

const KIND_ICON: Record<AppNotification['kind'], { icon: LucideIcon; tone: string }> = {
  aviso: { icon: MessageSquare, tone: 'bg-blue-600' },
  conta: { icon: Receipt, tone: 'bg-orange-500' },
  vr: { icon: Wallet, tone: 'bg-emerald-600' },
  despensa: { icon: UtensilsCrossed, tone: 'bg-amber-500' },
  lista: { icon: ShoppingCart, tone: 'bg-cyan-600' },
  acerto: { icon: HandCoins, tone: 'bg-green-600' },
  sistema: { icon: Bell, tone: 'bg-zinc-600' },
};

function Center({ onNavigate, onChanged }: { onNavigate: (tab: string) => void; onChanged: () => void }) {
  const [items, setItems] = useState<AppNotification[]>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setItems((await api.notifications()).notifications);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const open = async (n: AppNotification) => {
    if (!n.read) {
      await api.markRead([n.id]).catch(() => undefined);
      onChanged();
    }
    if (n.link) onNavigate(n.link);
    else await load();
  };

  const markAll = async () => {
    await api.markRead().catch((err) => setError(errorMessage(err)));
    await load();
    onChanged();
  };

  const unread = items?.filter((n) => !n.read).length ?? 0;

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
      <div className="xl:col-span-3">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-medium text-zinc-400">{unread > 0 ? `${unread} não ${unread === 1 ? 'lida' : 'lidas'}` : 'Tudo em dia'}</h2>
          {unread > 0 && <Button variant="ghost" size="sm" icon={<Check size={14} />} onClick={markAll}>Marcar todas como lidas</Button>}
        </div>
        {error && <div className="mb-3"><Alert>{error}</Alert></div>}
        {!items ? <Wait error={error} onRetry={load} /> : items.length === 0 ? (
          <EmptyState icon={<Bell size={30} strokeWidth={1.5} />} title="Nenhuma notificação ainda">
            Contas vencendo, VR acabando, itens da despensa e avisos dos moradores aparecem aqui.
          </EmptyState>
        ) : (
          <ul className="space-y-2">
            {items.map((n) => {
              const kind = KIND_ICON[n.kind] ?? KIND_ICON.sistema;
              return (
                <li key={n.id}>
                  <button
                    type="button" onClick={() => void open(n)}
                    className={cx('flex w-full items-start gap-3 rounded-2xl border p-4 text-left transition-colors hover:bg-card-hover', n.read ? 'border-line bg-card/50' : 'border-blue-500/40 bg-card')}
                  >
                    <span className={cx('grid size-9 shrink-0 place-items-center rounded-full text-white', kind.tone)}><kind.icon size={16} strokeWidth={2} /></span>
                    <span className="min-w-0 flex-1">
                      <span className={cx('block text-sm', n.read ? 'text-zinc-300' : 'font-medium text-white')}>{n.title}</span>
                      {n.body && <span className="mt-0.5 block text-sm text-zinc-500">{n.body}</span>}
                      <span className="mt-1 block text-xs text-zinc-600">{timeAgo(n.createdAt)}</span>
                    </span>
                    {!n.read && <span aria-label="Não lida" className="mt-2 size-2.5 shrink-0 rounded-full bg-blue-500" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="xl:col-span-2 xl:self-start"><PushCard /></div>
    </div>
  );
}

function PushCard() {
  const [state, setState] = useState<PushState>();
  const [devices, setDevices] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setState(await pushState());
    api.pushStatus().then((r) => setDevices(r.devices)).catch(() => undefined);
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fn();
      setMessage(done);
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const install = needsInstallForPush();

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-medium text-white">Neste aparelho</h2>
        {state && <Badge tone={state === 'on' ? 'green' : state === 'denied' ? 'red' : 'zinc'}>{state === 'on' ? 'Ativas' : state === 'denied' ? 'Bloqueadas' : state === 'unsupported' ? 'Indisponível' : 'Desativadas'}</Badge>}
      </div>
      <p className="mb-4 text-sm text-zinc-500">
        Receba os alertas como notificação do sistema, mesmo com o app fechado. Funciona em computador e celular.
      </p>
      {install && <div className="mb-4"><Alert tone="orange">No iPhone, primeiro instale o app: toque em Compartilhar e depois em "Adicionar à Tela de Início". Abra o app por lá e volte aqui.</Alert></div>}
      {state === 'unsupported' && !install && <Alert tone="orange">Este navegador não oferece notificações push. {pushSupported() ? '' : 'Tente o Chrome, Edge, Firefox ou o app instalado.'}</Alert>}
      {state === 'denied' && <Alert tone="orange">As notificações estão bloqueadas para este site. Libere nas configurações do navegador (ícone de cadeado ao lado do endereço) e volte aqui.</Alert>}
      {message && <div className="mb-3"><Alert tone="green">{message}</Alert></div>}
      {error && <div className="mb-3"><Alert>{error}</Alert></div>}
      <div className="flex flex-wrap gap-2">
        {state === 'off' && !install && <Button loading={busy} icon={<BellRing size={15} />} onClick={() => void run(enablePush, 'Pronto! Este aparelho vai receber as notificações.')}>Ativar notificações</Button>}
        {state === 'on' && (
          <>
            <Button variant="secondary" loading={busy} icon={<BellRing size={15} />} onClick={() => void run(() => api.pushTest(), 'Teste enviado. Deve chegar em instantes.')}>Enviar teste</Button>
            <Button variant="ghost" loading={busy} icon={<BellOff size={15} />} onClick={() => void run(disablePush, 'Notificações desativadas neste aparelho.')}>Desativar</Button>
          </>
        )}
      </div>
      <p className="mt-4 text-xs text-zinc-600">Aparelhos seus com notificações ativas: {devices}.</p>
    </Card>
  );
}
