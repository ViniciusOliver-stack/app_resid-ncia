import { Plus, ShoppingCart, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type ListItem, type Product, type Unit } from '../api.ts';
import { useActiveMembers, useMembers } from '../members.tsx';
import { formatBRL, formatDate, parseBRL, todayIso } from '../money.ts';
import { Alert, Avatar, Badge, Button, Card, EmptyState, Field, Modal, MoneyField, PageHeader, Select, Wait, cx } from '../ui.tsx';
import { UNIT_LABELS, useSpendableCards } from './Stock.tsx';

type Filter = 'todos' | 'minhas' | 'livres';

const qtyLabel = (i: { quantity: number; unit: Unit }): string => `${String(i.quantity).replace('.', ',')} ${i.unit}`;

export function Shopping() {
  const { me, byId } = useMembers();
  const members = useActiveMembers();
  const [data, setData] = useState<{ open: ListItem[]; bought: ListItem[] }>();
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<Filter>('todos');
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [checkout, setCheckout] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, pantry] = await Promise.all([api.shopping(), api.pantry()]);
      setData(list);
      setProducts(pantry.products);
      setChecked((cur) => new Set([...cur].filter((id) => list.open.some((i) => i.id === id))));
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const open = data?.open ?? [];
  const shown = open.filter((i) => filter === 'todos' || (filter === 'minhas' ? i.assigneeId === me.id : i.assigneeId === null));
  const selected = open.filter((i) => checked.has(i.id));
  const toggle = (id: number) => setChecked((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  return (
    <>
      <PageHeader
        title="Lista de compras"
        subtitle={open.length > 0 ? `${open.length} ${open.length === 1 ? 'item' : 'itens'} para comprar` : 'Tudo o que precisa ser comprado na próxima ida ao mercado.'}
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {notice && <div className="mb-4"><Alert tone="green">{notice}</Alert></div>}

      <AddItem products={products} members={members} onAdded={load} onError={setError} />

      <div className="mb-4 mt-6 flex gap-1.5" role="group" aria-label="Filtrar a lista">
        {([['todos', 'Todos'], ['minhas', 'Os meus'], ['livres', 'Sem responsável']] as const).map(([id, label]) => (
          <button
            key={id} type="button" onClick={() => setFilter(id)} aria-pressed={filter === id}
            className={cx('rounded-full px-3 py-1 text-sm', filter === id ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300')}
          >
            {label}
          </button>
        ))}
      </div>

      {!data ? <Wait error={error} onRetry={load} /> : open.length === 0 ? (
        <EmptyState icon={<ShoppingCart size={30} strokeWidth={1.5} />} title="A lista está vazia">
          Adicione o que falta acima. Quando a despensa marcar algo como acabando, ele aparece aqui sozinho.
        </EmptyState>
      ) : shown.length === 0 ? (
        <p className="py-8 text-center text-sm text-zinc-500">Nada neste filtro.</p>
      ) : (
        <ul className="space-y-2 pb-20">
          {shown.map((item) => {
            const on = checked.has(item.id);
            const assignee = item.assigneeId ? byId(item.assigneeId) : undefined;
            return (
              <li key={item.id} className={cx('flex items-center gap-3 rounded-2xl border bg-card px-4 py-3 transition-colors', on ? 'border-blue-500/50 bg-blue-500/5' : 'border-line')}>
                <input type="checkbox" checked={on} onChange={() => toggle(item.id)} aria-label={`Marcar ${item.name} como comprado`} className="size-5 shrink-0 accent-blue-500" />
                <div className="min-w-0 flex-1">
                  <p className={cx('truncate font-medium', on ? 'text-zinc-500 line-through' : 'text-white')}>{item.name}</p>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
                    <span>{qtyLabel(item)}</span>
                    {item.reason && <Badge tone={item.reason === 'acabou' ? 'red' : 'orange'}>{item.reason === 'acabou' ? 'Acabou' : 'Acabando'}</Badge>}
                    {item.note && <span>· {item.note}</span>}
                  </p>
                </div>
                <label className="flex shrink-0 items-center gap-2">
                  {assignee ? <Avatar name={assignee.displayName} color={assignee.color} size="sm" /> : <span className="grid size-6 place-items-center rounded-full border border-dashed border-line text-[10px] text-zinc-600">?</span>}
                  <span className="sr-only">Responsável por {item.name}</span>
                  <select
                    value={item.assigneeId ?? ''} onChange={(e) => void act(() => api.updateListItem(item.id, { assigneeId: e.target.value ? Number(e.target.value) : null }))}
                    className="h-8 max-w-32 rounded-full border border-line bg-window px-2 text-xs text-zinc-300"
                  >
                    <option value="">Ninguém</option>
                    {members.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
                  </select>
                </label>
                <button type="button" aria-label={`Remover ${item.name}`} onClick={() => void act(() => api.removeListItem(item.id))} className="grid size-8 shrink-0 place-items-center rounded-full text-zinc-600 hover:bg-white/5 hover:text-red-400">
                  <Trash2 size={15} strokeWidth={1.75} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {data && data.bought.length > 0 && (
        <details className="mt-6 rounded-2xl border border-line">
          <summary className="cursor-pointer px-4 py-3 text-sm text-zinc-400 hover:text-white">Comprados recentemente ({data.bought.length})</summary>
          <ul className="divide-y divide-line border-t border-line">
            {data.bought.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 flex-1 truncate text-zinc-300">{i.name}</span>
                <span className="text-xs text-zinc-500">{qtyLabel(i)}{i.closedAt && ` · ${formatDate(i.closedAt.slice(0, 10))}`}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {selected.length > 0 && (
        <div className="sticky bottom-0 -mx-5 mt-4 border-t border-line bg-window/95 px-5 py-3 backdrop-blur lg:-mx-8 lg:px-8">
          <div className="flex items-center gap-3">
            <p className="flex-1 text-sm text-zinc-300">{selected.length} {selected.length === 1 ? 'item marcado' : 'itens marcados'}</p>
            <Button variant="ghost" size="sm" icon={<X size={14} />} onClick={() => setChecked(new Set())}>Limpar</Button>
            <Button onClick={() => setCheckout(true)}>Finalizar compra</Button>
          </div>
        </div>
      )}

      {checkout && (
        <CheckoutModal
          items={selected} onClose={() => setCheckout(false)}
          onDone={(message) => { setCheckout(false); setChecked(new Set()); setNotice(message); void load(); }}
        />
      )}
    </>
  );
}

function AddItem({ products, members, onAdded, onError }: {
  products: Product[];
  members: ReturnType<typeof useActiveMembers>;
  onAdded: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState<Unit>('un');
  const [assignee, setAssignee] = useState('');
  const [busy, setBusy] = useState(false);

  const known = products.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  const qty = Number(quantity.replace(',', '.'));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    onError('');
    try {
      await api.addListItem({
        ...(known ? { productId: known.id } : { name: name.trim(), unit }),
        quantity: qty, assigneeId: assignee ? Number(assignee) : null,
      });
      setName('');
      setQuantity('1');
      await onAdded();
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <div className="min-w-48 flex-1">
          <Field label="Adicionar à lista" value={name} onChange={(e) => setName(e.target.value)} list="list-products" maxLength={60} placeholder="Ex.: Café" />
          <datalist id="list-products">{products.map((p) => <option key={p.id} value={p.name} />)}</datalist>
        </div>
        <div className="w-24"><Field label="Qtd." inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></div>
        {!known && name.trim() && (
          <div className="w-32">
            <Select label="Unidade" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
              {(Object.keys(UNIT_LABELS) as Unit[]).map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
            </Select>
          </div>
        )}
        <div className="w-40">
          <Select label="Quem compra" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Ninguém</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.displayName}</option>)}
          </Select>
        </div>
        <Button type="submit" loading={busy} disabled={!name.trim() || !(qty > 0)} icon={<Plus size={16} />} className="mb-px">Adicionar</Button>
      </form>
    </Card>
  );
}

function CheckoutModal({ items, onClose, onDone }: { items: ListItem[]; onClose: () => void; onDone: (message: string) => void }) {
  const { byId } = useMembers();
  const cards = useSpendableCards();
  const [prices, setPrices] = useState<Record<number, string>>({});
  const [store, setStore] = useState('');
  const [cardId, setCardId] = useState('');
  const [on, setOn] = useState(todayIso());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const parsed = items.map((i) => ({ item: i, cents: prices[i.id]?.trim() ? parseBRL(prices[i.id]!) : null, bad: !!prices[i.id]?.trim() && parseBRL(prices[i.id]!) === null }));
  const total = parsed.reduce((s, p) => s + (p.cents ?? 0), 0);
  const card = cards.find((c) => String(c.id) === cardId);
  const anyBad = parsed.some((p) => p.bad);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.checkout({
        items: parsed.map((p) => ({ itemId: p.item.id, priceCents: p.cents })),
        store: store.trim() || null, vrCardId: cardId ? Number(cardId) : null, boughtOn: on,
      });
      onDone(`Compra registrada: ${res.count} ${res.count === 1 ? 'item entrou' : 'itens entraram'} na despensa${res.totalCents > 0 ? ` (${formatBRL(res.totalCents)})` : ''}.`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="Finalizar compra" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <ul className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
          {items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 rounded-2xl bg-black/20 py-2 pl-4 pr-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-zinc-200">{i.name}</p>
                <p className="text-xs text-zinc-500">{qtyLabel(i)}{i.assigneeId && ` · ${byId(i.assigneeId)?.displayName}`}</p>
              </div>
              <input
                aria-label={`Preço de ${i.name}`} inputMode="decimal" placeholder="R$ 0,00" value={prices[i.id] ?? ''}
                onChange={(e) => setPrices({ ...prices, [i.id]: e.target.value })}
                className={cx('h-9 w-28 rounded-full border bg-card px-3 text-right text-sm text-white', parsed.find((p) => p.item.id === i.id)?.bad ? 'border-red-500/60' : 'border-line')}
              />
            </li>
          ))}
        </ul>
        <p className="pl-4 text-xs text-zinc-500">O preço é do total daquele item. Pode deixar em branco se não quiser registrar.</p>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Onde comprou" value={store} onChange={(e) => setStore(e.target.value)} maxLength={60} />
          <Field label="Data" type="date" value={on} max={todayIso()} onChange={(e) => setOn(e.target.value)} />
        </div>
        <Select label="Pago com" value={cardId} onChange={(e) => setCardId(e.target.value)}>
          <option value="">Outra forma</option>
          {cards.map((c) => <option key={c.id} value={c.id}>VR de {byId(c.userId)?.displayName ?? '—'} ({formatBRL(c.balanceCents)})</option>)}
        </Select>
        {card && total > 0 && (
          <Alert tone={card.balanceCents - total < 0 ? 'orange' : 'blue'}>
            Total {formatBRL(total)}. O VR vai de {formatBRL(card.balanceCents)} para {formatBRL(card.balanceCents - total)}.
          </Alert>
        )}
        {cardId && total === 0 && <p className="pl-4 text-xs text-orange-400">Informe os preços para descontar do VR.</p>}
        {!cardId && total > 0 && <p className="pl-4 text-sm text-zinc-400">Total: <span className="font-medium text-white">{formatBRL(total)}</span></p>}
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} disabled={anyBad || (!!cardId && total === 0)} className="w-full">Registrar compra</Button>
      </form>
    </Modal>
  );
}
