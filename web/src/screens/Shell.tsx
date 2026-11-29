import {
  Bell, HandCoins, History, Home, ListChecks, LogOut, MoreHorizontal, Package, Receipt, ShieldCheck, ShoppingCart, Users, UtensilsCrossed, Wallet, WifiOff, X, type LucideIcon,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type Me, type Member } from '../api.ts';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { MembersProvider } from '../members.tsx';
import { ensureRegistered } from '../push.ts';
import { Avatar, cx } from '../ui.tsx';
import { Activity } from './Activity.tsx';
import { TrafficLights } from './Auth.tsx';
import { Bills, BillsRegistry } from './Bills.tsx';
import { Notices } from './Notices.tsx';
import { Overview } from './Overview.tsx';
import { Pantry } from './Pantry.tsx';
import { Purchases } from './Purchases.tsx';
import { Security } from './Security.tsx';
import { Settle } from './Settle.tsx';
import { Shopping } from './Shopping.tsx';
import { UsersAdmin } from './Users.tsx';
import { Vr } from './Vr.tsx';

type Tab = { id: string; label: string; short?: string; icon: LucideIcon; adminOnly?: boolean };

const MODULES: Tab[] = [
  { id: 'overview', label: 'Visão geral', short: 'Início', icon: Home },
  { id: 'bills', label: 'Contas do mês', short: 'Contas', icon: Receipt },
  { id: 'registry', label: 'Contas cadastradas', short: 'Cadastro', icon: ListChecks },
  { id: 'purchases', label: 'Compras da casa', short: 'Compras', icon: Package },
  { id: 'settle', label: 'Acerto', icon: HandCoins },
  { id: 'vr', label: 'VR', icon: Wallet },
  { id: 'list', label: 'Lista de compras', short: 'Lista', icon: ShoppingCart },
  { id: 'pantry', label: 'Despensa', icon: UtensilsCrossed },
  { id: 'notices', label: 'Avisos', icon: Bell },
  { id: 'activity', label: 'Atividade', icon: History },
];

const SETTINGS: Tab[] = [
  { id: 'users', label: 'Moradores', icon: Users, adminOnly: true },
  { id: 'security', label: 'Segurança', icon: ShieldCheck },
];

const TAB_IDS = new Set([...MODULES, ...SETTINGS].map((t) => t.id));
// No celular, só o que se usa todo dia fica na barra; o resto vai em "Mais".
const PRIMARY = ['overview', 'bills', 'list', 'notices'];

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return online;
}

export function Shell({ user, onUserChange, onSignOut }: { user: Me; onUserChange: (user: Me) => void; onSignOut: () => void }) {
  const settings = SETTINGS.filter((t) => !t.adminOnly || user.role === 'admin');
  // Clicar numa notificação push abre o app em /?go=<aba>.
  const [active, setActive] = useState(() => {
    const go = new URLSearchParams(window.location.search).get('go');
    return go && TAB_IDS.has(go) ? go : 'overview';
  });
  const [members, setMembers] = useState<Member[]>([]);
  const [unread, setUnread] = useState(0);
  const [more, setMore] = useState(false);
  const online = useOnline();
  const scroller = useRef<HTMLElement>(null);

  const refreshUnread = useCallback(() => {
    api.unreadCount().then((r) => setUnread(r.unread)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (window.location.search.includes('go=')) window.history.replaceState(null, '', window.location.pathname);
    void ensureRegistered();
    refreshUnread();
    const timer = setInterval(refreshUnread, 60_000);
    const onFocus = () => refreshUnread();
    // Com o app já aberto, o service worker pede para ir à aba da notificação clicada.
    const onMessage = (e: MessageEvent<{ type?: string; link?: string }>) => {
      if (e.data?.type === 'navigate' && e.data.link && TAB_IDS.has(e.data.link)) go(e.data.link);
      refreshUnread();
    };
    window.addEventListener('focus', onFocus);
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  }, [refreshUnread]);

  // Recarrega ao trocar de aba, assim um morador recém-criado já aparece nas divisões.
  useEffect(() => {
    api.users().then((r) => setMembers(r.users)).catch(() => undefined);
    refreshUnread();
  }, [active, refreshUnread]);

  function go(tab: string): void {
    if (!TAB_IDS.has(tab)) return;
    setActive(tab);
    setMore(false);
    scroller.current?.scrollTo({ top: 0 });
  }

  const tabs = [...MODULES, ...settings];
  const current = tabs.find((t) => t.id === active) ?? MODULES[0]!;
  const primary = PRIMARY.map((id) => MODULES.find((t) => t.id === id)!);
  const inMore = !PRIMARY.includes(active);

  const badge = (tab: Tab, small = false) =>
    tab.id === 'notices' && unread > 0 ? (
      <span aria-label={`${unread} não lidas`} className={cx('grid place-items-center rounded-full bg-blue-600 font-semibold text-white', small ? 'absolute -right-2.5 -top-1.5 min-w-4 px-1 text-[10px]' : 'min-w-5 px-1.5 text-[11px]')}>{unread}</span>
    ) : null;

  const navButton = (tab: Tab) => {
    const selected = tab.id === active;
    return (
      <button
        key={tab.id} type="button" onClick={() => go(tab.id)} aria-current={selected ? 'page' : undefined}
        className={cx('flex w-full items-center gap-3 rounded-full px-3.5 py-2 text-left text-sm transition-colors', selected ? 'bg-white/10 font-medium text-white' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-200')}
      >
        <tab.icon size={17} strokeWidth={1.75} className={selected ? 'text-blue-400' : undefined} />
        <span className="flex-1 truncate">{tab.label}</span>
        {badge(tab)}
      </button>
    );
  };

  return (
    <div className="flex h-full items-center justify-center lg:p-6">
      <div className="flex h-full w-full flex-col overflow-hidden bg-window lg:flex-row lg:rounded-3xl lg:border lg:border-white/5 lg:shadow-2xl lg:shadow-black">
        {/* Sidebar (desktop) */}
        <aside className="hidden w-64 shrink-0 flex-col bg-gradient-to-b from-sidebar-from to-sidebar-to p-4 lg:flex">
          <div className="px-2 pb-6 pt-1"><TrafficLights /></div>
          <nav aria-label="Módulos" className="flex-1 space-y-1 overflow-y-auto">
            {MODULES.map(navButton)}
            <p className="px-3.5 pb-1 pt-5 text-[11px] font-medium uppercase tracking-wider text-zinc-600">Ajustes</p>
            {settings.map(navButton)}
          </nav>
          <div className="mt-4 flex items-center gap-3 rounded-2xl border border-line bg-card/60 p-3">
            <Avatar name={user.displayName} color={user.color} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">{user.displayName}</p>
              <p className="text-xs text-zinc-500">{user.role === 'admin' ? 'Administrador' : 'Morador'}</p>
            </div>
            <button type="button" onClick={onSignOut} aria-label="Sair" title="Sair" className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-white/5 hover:text-white">
              <LogOut size={16} strokeWidth={1.75} />
            </button>
          </div>
        </aside>

        {/* Barra superior (celular) */}
        <header className="flex items-center gap-3 border-b border-line px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:hidden">
          <Avatar name={user.displayName} color={user.color} />
          <h1 className="flex-1 truncate text-base font-semibold text-white">{current.label}</h1>
        </header>

        {!online && (
          <div role="status" className="flex items-center justify-center gap-2 bg-orange-500/15 px-4 py-2 text-xs text-orange-300">
            <WifiOff size={14} strokeWidth={1.75} /> Sem conexão. O que você vê pode estar desatualizado.
          </div>
        )}

        <main ref={scroller} className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5 lg:p-8">
          <MembersProvider me={user} members={members}>
            <ErrorBoundary key={active} label={current.label}>
              {active === 'overview' ? <Overview onNavigate={go} />
                : active === 'bills' ? <Bills />
                : active === 'registry' ? <BillsRegistry />
                : active === 'purchases' ? <Purchases />
                : active === 'settle' ? <Settle />
                : active === 'vr' ? <Vr />
                : active === 'list' ? <Shopping />
                : active === 'pantry' ? <Pantry />
                : active === 'activity' ? <Activity />
                : active === 'notices' ? <Notices onNavigate={go} onUnreadChange={refreshUnread} initialTab={unread > 0 ? 'notificacoes' : 'avisos'} />
                : active === 'users' && user.role === 'admin' ? <UsersAdmin me={user} />
                : active === 'security' ? <Security user={user} onUserChange={onUserChange} />
                : <Overview onNavigate={go} />}
            </ErrorBoundary>
          </MembersProvider>
        </main>

        {/* Navegação inferior (celular) */}
        <nav aria-label="Módulos" className="grid grid-cols-5 border-t border-line bg-sidebar-to px-1 pb-[max(0.375rem,env(safe-area-inset-bottom))] pt-1.5 lg:hidden">
          {primary.map((tab) => {
            const selected = tab.id === active;
            return (
              <button
                key={tab.id} type="button" onClick={() => go(tab.id)} aria-current={selected ? 'page' : undefined}
                className={cx('flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl text-[11px]', selected ? 'text-white' : 'text-zinc-500')}
              >
                <span className={cx('relative grid h-7 w-12 place-items-center rounded-full transition-colors', selected && 'bg-white/10')}>
                  <tab.icon size={20} strokeWidth={1.75} className={selected ? 'text-blue-400' : undefined} />
                  {badge(tab, true)}
                </span>
                {tab.short ?? tab.label}
              </button>
            );
          })}
          <button
            type="button" onClick={() => setMore(true)} aria-haspopup="dialog" aria-current={inMore ? 'page' : undefined}
            className={cx('flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl text-[11px]', inMore ? 'text-white' : 'text-zinc-500')}
          >
            <span className={cx('grid h-7 w-12 place-items-center rounded-full transition-colors', inMore && 'bg-white/10')}>
              <MoreHorizontal size={20} strokeWidth={1.75} className={inMore ? 'text-blue-400' : undefined} />
            </span>
            Mais
          </button>
        </nav>
      </div>

      {more && (
        <MoreSheet
          tabs={tabs.filter((t) => !PRIMARY.includes(t.id))} active={active} user={user} badge={badge}
          onPick={go} onClose={() => setMore(false)} onSignOut={onSignOut}
        />
      )}
    </div>
  );
}

function MoreSheet({ tabs, active, user, badge, onPick, onClose, onSignOut }: {
  tabs: Tab[];
  active: string;
  user: Me;
  badge: (tab: Tab) => React.ReactNode;
  onPick: (id: string) => void;
  onClose: () => void;
  onSignOut: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  return (
    <dialog
      ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-label="Mais opções"
      className="m-0 mt-auto w-full max-w-none rounded-t-3xl border border-b-0 border-line bg-window p-0 text-zinc-300 shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mb-4 flex items-center gap-3">
          <Avatar name={user.displayName} color={user.color} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{user.displayName}</p>
            <p className="text-xs text-zinc-500">{user.role === 'admin' ? 'Administrador' : 'Morador'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="grid size-10 place-items-center rounded-full text-zinc-500 hover:bg-white/5 hover:text-white">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
        <ul className="grid grid-cols-3 gap-2">
          {tabs.map((tab) => (
            <li key={tab.id}>
              <button
                type="button" onClick={() => onPick(tab.id)} aria-current={tab.id === active ? 'page' : undefined}
                className={cx('relative flex min-h-20 w-full flex-col items-center justify-center gap-2 rounded-2xl border px-2 text-xs', tab.id === active ? 'border-blue-500/50 bg-blue-500/10 text-white' : 'border-line bg-card text-zinc-300')}
              >
                <tab.icon size={20} strokeWidth={1.75} />
                <span className="text-center leading-tight">{tab.label}</span>
                {badge(tab)}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" onClick={onSignOut} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-red-500/10 text-sm font-medium text-red-400">
          <LogOut size={16} strokeWidth={1.75} /> Sair
        </button>
      </div>
    </dialog>
  );
}
