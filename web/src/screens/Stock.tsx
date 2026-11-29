import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type Product, type Unit, type VrCard } from '../api.ts';
import { useMembers } from '../members.tsx';
import { formatBRL, parseBRL, todayIso } from '../money.ts';
import { Alert, Button, Field, Modal, MoneyField, Select } from '../ui.tsx';

export const UNIT_LABELS: Record<Unit, string> = { un: 'unidade', kg: 'kg', g: 'g', l: 'litro', ml: 'ml', pct: 'pacote', cx: 'caixa' };

/** Cartões de VR que a pessoa pode usar para pagar (o dela; o administrador vê todos). */
export function useSpendableCards(): VrCard[] {
  const { me } = useMembers();
  const [cards, setCards] = useState<VrCard[]>([]);
  useEffect(() => {
    api.vr().then((r) => setCards(r.cards.filter((c) => c.userId === me.id || me.role === 'admin'))).catch(() => undefined);
  }, [me.id, me.role]);
  return cards;
}

/** Entrada de estoque: compra avulsa ou "já tenho". Se o produto estava na lista, ela se resolve. */
export function StockModal({ product, products, onClose, onSaved }: {
  product?: Product;
  products: Product[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { byId } = useMembers();
  const cards = useSpendableCards();
  const [name, setName] = useState(product?.name ?? '');
  const [unit, setUnit] = useState<Unit>(product?.unit ?? 'un');
  const [quantity, setQuantity] = useState(product?.activeLot ? String(product.activeLot.quantity).replace('.', ',') : '1');
  const [price, setPrice] = useState('');
  const [store, setStore] = useState('');
  const [cardId, setCardId] = useState('');
  const [on, setOn] = useState(todayIso());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const known = products.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  const qty = Number(quantity.replace(',', '.'));
  const priceCents = price.trim() ? parseBRL(price) : null;
  const card = cards.find((c) => String(c.id) === cardId);
  const valid = name.trim() && qty > 0 && (price.trim() === '' || priceCents !== null) && (!cardId || priceCents !== null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.addStock({
        ...(known ? { productId: known.id } : { name: name.trim(), unit }),
        quantity: qty, priceCents, store: store.trim() || null, vrCardId: cardId ? Number(cardId) : null, boughtOn: on,
      });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title={product ? `Comprei ${product.name}` : 'Adicionar ao estoque'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Field label="Produto" value={name} onChange={(e) => setName(e.target.value)} list="stock-products" disabled={!!product} autoFocus={!product} maxLength={60} placeholder="Ex.: Arroz 5kg" />
          <datalist id="stock-products">{products.map((p) => <option key={p.id} value={p.name} />)}</datalist>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantidade" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          {known ? (
            <Field label="Unidade" value={UNIT_LABELS[known.unit]} disabled readOnly />
          ) : (
            <Select label="Unidade" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
              {(Object.keys(UNIT_LABELS) as Unit[]).map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
            </Select>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MoneyField label="Quanto pagou (opcional)" value={price} onChange={setPrice} />
          <Field label="Onde comprou" value={store} onChange={(e) => setStore(e.target.value)} maxLength={60} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Select label="Pago com" value={cardId} onChange={(e) => setCardId(e.target.value)}>
            <option value="">Outra forma</option>
            {cards.map((c) => <option key={c.id} value={c.id}>VR de {byId(c.userId)?.displayName ?? '—'}</option>)}
          </Select>
          <Field label="Data" type="date" value={on} max={todayIso()} onChange={(e) => setOn(e.target.value)} />
        </div>
        {card && priceCents !== null && (
          <Alert tone={card.balanceCents - priceCents < 0 ? 'orange' : 'blue'}>
            O VR vai de {formatBRL(card.balanceCents)} para {formatBRL(card.balanceCents - priceCents)}.
          </Alert>
        )}
        {cardId && priceCents === null && <p className="pl-4 text-xs text-orange-400">Informe quanto pagou para descontar do VR.</p>}
        {product?.onList && <p className="pl-4 text-xs text-zinc-500">Este item está na lista de compras e sai dela ao salvar.</p>}
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} disabled={!valid} className="w-full">Adicionar</Button>
      </form>
    </Modal>
  );
}
