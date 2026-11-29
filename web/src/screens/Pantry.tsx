import { CheckCircle2, ListPlus, Plus, ScanLine, Search, ShoppingBasket, Undo2, UtensilsCrossed } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, type Product } from '../api.ts';
import { days, formatBRL, formatDate } from '../money.ts';
import { Alert, Badge, Button, Card, EmptyState, PageHeader, Wait, cx } from '../ui.tsx';
import { ReceiptModal } from './Receipt.tsx';
import { StockModal } from './Stock.tsx';

const STATUS = {
  tem: { label: 'Tem', tone: 'green' },
  acabando: { label: 'Acabando', tone: 'orange' },
  comprar: { label: 'Comprar', tone: 'red' },
} as const;

type Filter = 'todos' | Product['status'];

const quantity = (p: Product): string => {
  const n = Math.round(p.onHand * 100) / 100;
  return `${String(n).replace('.', ',')} ${p.unit}`;
};

function forecast(p: Product): { main: string; sub?: string; tone: string } {
  if (p.status === 'comprar') return { main: p.purchases === 0 ? 'Nunca comprado' : 'Sem estoque', tone: 'text-zinc-500' };
  if (p.expectedEndDate === null || p.daysLeft === null) {
    return { main: 'Aprendendo', sub: 'Aparece depois da 1ª vez que acabar', tone: 'text-zinc-500' };
  }
  const when = formatDate(p.expectedEndDate);
  const dur = `dura ~${days(p.avgDurationDays ?? 0)}`;
  if (p.daysLeft < 0) return { main: `Passou do previsto há ${days(-p.daysLeft)}`, sub: `${dur}, era para ${when}`, tone: 'text-orange-400' };
  if (p.daysLeft === 0) return { main: 'Deve acabar hoje', sub: dur, tone: 'text-orange-400' };
  return { main: `Acaba em ~${days(p.daysLeft)}`, sub: `${dur} · ${when}`, tone: p.daysLeft <= 3 ? 'text-orange-400' : 'text-zinc-300' };
}

export function Pantry() {
  const [data, setData] = useState<{ products: Product[]; spentThisMonthCents: number; scanEnabled: boolean }>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<Filter>('todos');
  const [search, setSearch] = useState('');
  const [stock, setStock] = useState<Product | 'new'>();
  const [receipt, setReceipt] = useState(false);
  const [busy, setBusy] = useState<number>();

  const load = useCallback(async () => {
    try {
      setData(await api.pantry());
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const run = async (id: number, fn: () => Promise<string | void>) => {
    setBusy(id);
    setNotice('');
    try {
      const message = await fn();
      if (message) setNotice(message);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(undefined);
    }
  };

  const products = data?.products ?? [];
  const counts = { tem: 0, acabando: 0, comprar: 0 };
  for (const p of products) counts[p.status]++;
  const actions = (p: Product, loading: boolean) => (
    <>
      {p.status === 'tem' && (
        <Button variant="secondary" size="sm" loading={loading} onClick={() => void run(p.id, async () => {
          const r = await api.markLow(p.id);
          return r.addedToList ? `${p.name} foi para a lista de compras.` : undefined;
        })}>Acabando</Button>
      )}
      {p.status !== 'comprar' && (
        <Button variant="secondary" size="sm" icon={<CheckCircle2 size={14} />} loading={loading} onClick={() => void run(p.id, async () => {
          const r = await api.markFinished(p.id);
          return `${p.name} durou ${days(r.durationDays)}${r.addedToList ? ' e foi para a lista de compras' : ''}.`;
        })}>Acabou</Button>
      )}
      {p.status === 'comprar' && p.purchases > 0 && (
        <Button variant="ghost" size="sm" icon={<Undo2 size={14} />} loading={loading} onClick={() => void run(p.id, async () => { await api.restoreProduct(p.id); })}>Desfazer</Button>
      )}
      {!p.onList && p.status !== 'tem' && (
        <Button variant="ghost" size="sm" icon={<ListPlus size={14} />} loading={loading} onClick={() => void run(p.id, async () => { await api.listProduct(p.id); return `${p.name} entrou na lista.`; })}>Na lista</Button>
      )}
      <Button size="sm" icon={<ShoppingBasket size={14} />} onClick={() => setStock(p)}>Comprei</Button>
    </>
  );
  const shown = products.filter((p) => (filter === 'todos' || p.status === filter) && p.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <>
      <PageHeader
        title="Despensa"
        subtitle="O que a casa tem, o que está acabando e quando cada coisa deve terminar."
        action={(
          <div className="flex flex-wrap gap-2">
            {data?.scanEnabled && <Button variant="secondary" icon={<ScanLine size={16} />} onClick={() => setReceipt(true)}>Ler nota</Button>}
            <Button icon={<Plus size={16} />} onClick={() => setStock('new')}>Adicionar ao estoque</Button>
          </div>
        )}
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {notice && <div className="mb-4"><Alert tone="green">{notice}</Alert></div>}

      {products.length > 0 && (
        <section aria-label="Resumo" className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="p-4"><p className="text-xs text-zinc-500">Gasto com mercado no mês</p><p className="mt-1 text-xl font-semibold text-white">{formatBRL(data!.spentThisMonthCents)}</p></Card>
          <Card className="p-4"><p className="text-xs text-zinc-500">Tem</p><p className="mt-1 text-xl font-semibold text-green-400">{counts.tem}</p></Card>
          <Card className="p-4"><p className="text-xs text-zinc-500">Acabando</p><p className="mt-1 text-xl font-semibold text-orange-400">{counts.acabando}</p></Card>
          <Card className="p-4"><p className="text-xs text-zinc-500">Para comprar</p><p className="mt-1 text-xl font-semibold text-red-400">{counts.comprar}</p></Card>
        </section>
      )}

      {products.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="flex gap-1.5" role="group" aria-label="Filtrar por situação">
            {(['todos', 'tem', 'acabando', 'comprar'] as const).map((f) => (
              <button
                key={f} type="button" onClick={() => setFilter(f)} aria-pressed={filter === f}
                className={cx('rounded-full px-3 py-1 text-sm', filter === f ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300')}
              >
                {f === 'todos' ? 'Todos' : STATUS[f].label}
              </button>
            ))}
          </div>
          <label className="relative ml-auto">
            <span className="sr-only">Buscar produto</span>
            <Search size={15} strokeWidth={1.75} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar" className="h-9 w-44 rounded-full border border-line bg-card pl-9 pr-3 text-sm text-white placeholder:text-zinc-600" />
          </label>
        </div>
      )}

      {!data ? <Wait error={error} onRetry={load} /> : products.length === 0 ? (
        <EmptyState icon={<UtensilsCrossed size={30} strokeWidth={1.5} />} title="A despensa está vazia">
          Adicione o que a casa já tem ou finalize uma compra pela lista. Depois é só marcar o que está acabando.
        </EmptyState>
      ) : shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">Nenhum produto com esse filtro.</p>
      ) : (
        <div className="hidden overflow-x-auto rounded-3xl border border-line lg:block">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead className="bg-card text-xs text-zinc-500">
              <tr>
                <th scope="col" className="px-5 py-3 font-medium">Item</th>
                <th scope="col" className="px-3 py-3 font-medium">Situação</th>
                <th scope="col" className="whitespace-nowrap px-3 py-3 font-medium">Em estoque</th>
                <th scope="col" className="px-3 py-3 font-medium">Previsão</th>
                <th scope="col" className="px-3 py-3 font-medium">Gasto</th>
                <th scope="col" className="px-5 py-3 text-right font-medium"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((p) => {
                const f = forecast(p);
                const loading = busy === p.id;
                return (
                  <tr key={p.id} className="align-top transition-colors hover:bg-white/[0.02]">
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-white">{p.name}</p>
                      <p className="text-xs text-zinc-500">{p.activeLot ? `Comprado em ${formatDate(p.activeLot.boughtOn)}` : 'Sem compra aberta'}</p>
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="flex flex-wrap gap-1.5">
                        <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                        {p.onList && <Badge tone="blue">Na lista</Badge>}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-zinc-300">{p.status === 'comprar' ? '—' : quantity(p)}</td>
                    <td className="px-3 py-3.5">
                      <p className={f.tone}>{f.main}</p>
                      {f.sub && <p className="text-xs text-zinc-500">{f.sub}</p>}
                    </td>
                    <td className="px-3 py-3.5 text-zinc-300">
                      {p.spentCents > 0 ? formatBRL(p.spentCents) : '—'}
                      {p.lastPriceCents !== null && <p className="text-xs text-zinc-500">última {formatBRL(p.lastPriceCents)}</p>}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap justify-end gap-1.5">{actions(p, loading)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {/* Celular: um cartão por produto, sem rolagem lateral. */}
      {data && shown.length > 0 && (
        <ul className="space-y-3 lg:hidden" aria-label="Produtos">
          {shown.map((p) => {
            const f = forecast(p);
            return (
              <li key={p.id} className="rounded-3xl border border-line bg-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-white">{p.name}</p>
                    <p className="text-xs text-zinc-500">{p.activeLot ? `Comprado em ${formatDate(p.activeLot.boughtOn)}` : 'Sem compra aberta'}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    <Badge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</Badge>
                    {p.onList && <Badge tone="blue">Na lista</Badge>}
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div><dt className="text-xs text-zinc-500">Em estoque</dt><dd className="text-zinc-300">{p.status === 'comprar' ? '—' : quantity(p)}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Gasto</dt><dd className="text-zinc-300">{p.spentCents > 0 ? formatBRL(p.spentCents) : '—'}</dd></div>
                  <div className="col-span-2">
                    <dt className="text-xs text-zinc-500">Previsão</dt>
                    <dd className={f.tone}>{f.main}{f.sub && <span className="block text-xs text-zinc-500">{f.sub}</span>}</dd>
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap gap-2">{actions(p, busy === p.id)}</div>
              </li>
            );
          })}
        </ul>
      )}
      {products.length > 0 && <p className="mt-3 text-xs text-zinc-600">A previsão usa a duração das últimas 3 compras que já acabaram.</p>}

      {receipt && (
        <ReceiptModal
          products={products} onClose={() => setReceipt(false)}
          onSaved={(message) => { setReceipt(false); setNotice(message); void load(); }}
        />
      )}
      {stock && (
        <StockModal
          product={stock === 'new' ? undefined : stock} products={products} onClose={() => setStock(undefined)}
          onSaved={() => { setStock(undefined); void load(); }}
        />
      )}
    </>
  );
}
