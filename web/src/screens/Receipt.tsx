import { Camera, ImagePlus, Plus, ScanLine, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, errorMessage, type Product, type ScannedReceipt, type Unit } from '../api.ts';
import { ACCEPT_DOCS_XML, prepareFile, type Photo } from '../image.ts';
import { useMembers } from '../members.tsx';
import { centsToInput, formatBRL, parseBRL, todayIso } from '../money.ts';
import { Alert, Button, Field, Modal, Select, cx } from '../ui.tsx';
import { UNIT_LABELS, useSpendableCards } from './Stock.tsx';

const MAX_PHOTOS = 4;
const TOTAL_CHARS = 4_000_000; // o corpo da requisição na Vercel passa de ~4,5 MB e dá erro

/** `url` vazio = PDF ou XML (sem miniatura); `label` diz qual. */
type Shot = { id: number; url: string; photo: Photo; label?: string };

type Row = {
  key: number;
  on: boolean;
  name: string;
  quantity: string;
  unit: Unit;
  price: string;
  /** Produto que a leitura associou. Se a pessoa mudar o nome, a associação se desfaz. */
  linked: { id: number; name: string } | null;
};

const inputClass = 'h-10 w-full rounded-2xl border border-line bg-card px-3 text-sm text-white placeholder:text-zinc-600 focus:border-blue-500/60 disabled:opacity-40';

let rowKey = 0;
let shotKey = 0;

/**
 * Foto da nota → itens da despensa. A leitura (IA) só SUGERE: a pessoa confere cada linha, corrige o que
 * estiver errado e só então grava. As fotos não ficam guardadas.
 */
export function ReceiptModal({ products, onClose, onSaved }: {
  products: Product[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { byId } = useMembers();
  const cards = useSpendableCards();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<'photos' | 'reading' | 'review'>('photos');
  const [shots, setShots] = useState<Shot[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [reading, setReading] = useState<ScannedReceipt>();
  const [rows, setRows] = useState<Row[]>([]);
  const [store, setStore] = useState('');
  const [on, setOn] = useState(todayIso());
  const [cardId, setCardId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Libera as miniaturas ao fechar.
  const urls = useRef<string[]>([]);
  urls.current = shots.map((s) => s.url);
  useEffect(() => () => urls.current.filter(Boolean).forEach((u) => URL.revokeObjectURL(u)), []);

  const perPhoto = Math.floor(Math.min(1_300_000, TOTAL_CHARS / Math.max(1, MAX_PHOTOS)));

  const addFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setError('');
    setPreparing(true);
    try {
      const room = MAX_PHOTOS - shots.length;
      const files = [...list].slice(0, room);
      if (list.length > room) setError(`Cabem até ${MAX_PHOTOS} fotos por nota. As que passaram foram ignoradas.`);
      const added: Shot[] = [];
      for (const file of files) {
        const photo = await prepareFile(file, perPhoto, true);
        added.push({ id: ++shotKey, url: photo.mime === 'image/jpeg' ? URL.createObjectURL(file) : '', photo, label: photo.mime === 'text/xml' ? 'XML' : 'PDF' });
      }
      setShots((cur) => [...cur, ...added]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não consegui preparar a foto.');
    } finally {
      setPreparing(false);
      if (camera.current) camera.current.value = '';
      if (gallery.current) gallery.current.value = '';
    }
  };

  const removeShot = (id: number) => {
    setShots((cur) => {
      const gone = cur.find((s) => s.id === id);
      if (gone?.url) URL.revokeObjectURL(gone.url);
      return cur.filter((s) => s.id !== id);
    });
  };

  const read = async () => {
    setError('');
    setStep('reading');
    try {
      const result = await api.scanReceipt(shots.map((s) => s.photo));
      setReading(result);
      setStore(result.store ?? '');
      if (result.date && result.date <= todayIso()) setOn(result.date);
      setRows(result.items.map((it): Row => ({
        key: ++rowKey, on: true, name: it.productName ?? it.name, quantity: String(it.quantity).replace('.', ','), unit: it.unit,
        price: it.totalCents ? centsToInput(it.totalCents) : '', linked: it.productId ? { id: it.productId, name: it.productName ?? it.name } : null,
      })));
      setStep('review');
    } catch (err) {
      setError(errorMessage(err));
      setStep('photos');
    }
  };

  const patch = (key: number, change: Partial<Row>) => setRows((cur) => cur.map((r) => (r.key === key ? { ...r, ...change } : r)));

  /** Produto da despensa para o nome digitado (o associado pela leitura ou um de mesmo nome). */
  const productOf = (row: Row): Product | undefined => {
    const typed = row.name.trim().toLowerCase();
    if (row.linked && row.linked.name.trim().toLowerCase() === typed) return products.find((p) => p.id === row.linked!.id);
    return products.find((p) => p.name.trim().toLowerCase() === typed);
  };

  const chosen = useMemo(() => rows.filter((r) => r.on), [rows]);
  const parsed = chosen.map((r) => {
    const qty = Number(r.quantity.replace(',', '.'));
    const cents = r.price.trim() ? parseBRL(r.price) : null;
    return { row: r, qty, cents, ok: r.name.trim().length > 0 && qty > 0 && (r.price.trim() === '' || cents !== null) };
  });
  const sumCents = parsed.reduce((s, p) => s + (p.cents ?? 0), 0);
  const missingPrice = parsed.filter((p) => p.cents === null).length;
  const card = cards.find((c) => String(c.id) === cardId);
  const allValid = parsed.length > 0 && parsed.every((p) => p.ok) && (!cardId || missingPrice === 0);
  const totalDiffers = reading?.totalCents != null && reading.totalCents > 0 && Math.abs(reading.totalCents - sumCents) > 1;

  const save = async () => {
    setError('');
    setBusy(true);
    try {
      const result = await api.saveReceipt({
        store: store.trim() || null,
        boughtOn: on,
        vrCardId: cardId ? Number(cardId) : null,
        items: parsed.map(({ row, qty, cents }) => {
          const known = productOf(row);
          return {
            ...(known ? { productId: known.id } : { name: row.name.trim(), unit: row.unit }),
            quantity: qty,
            priceCents: cents,
          };
        }),
      });
      onSaved(`${result.count} ${result.count === 1 ? 'item entrou' : 'itens entraram'} no estoque (${formatBRL(result.totalCents)})${result.newProducts ? `, ${result.newProducts} ${result.newProducts === 1 ? 'produto novo' : 'produtos novos'}` : ''}.`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="Ler nota de mercado" onClose={onClose} wide={step === 'review'}>
      {step === 'photos' && (
        <div className="space-y-4">
          <p className="text-sm text-zinc-400">
            Fotografe a nota de cima para baixo. Se ela for longa, tire várias fotos (até {MAX_PHOTOS}) com um pedacinho repetido entre elas.
            Se você tem o <strong className="font-medium text-white">PDF ou o XML</strong> da nota fiscal (DANFE), envie o arquivo: a leitura sai bem mais exata.
          </p>
          <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void addFiles(e.target.files)} />
          <input ref={gallery} type="file" accept={ACCEPT_DOCS_XML} multiple className="hidden" onChange={(e) => void addFiles(e.target.files)} />

          {shots.length > 0 && (
            <ul className="grid grid-cols-4 gap-2">
              {shots.map((s, i) => (
                <li key={s.id} className="relative aspect-[3/4] overflow-hidden rounded-2xl border border-line bg-black">
                  {s.url ? (
                    <img src={s.url} alt={`Foto ${i + 1} da nota`} className="size-full object-cover" />
                  ) : (
                    <span className="grid size-full place-items-center text-sm font-semibold text-zinc-300">{s.label}</span>
                  )}
                  <span className="absolute bottom-1 left-1 rounded-full bg-black/70 px-2 text-xs text-white">{i + 1}</span>
                  <button
                    type="button" onClick={() => removeShot(s.id)} aria-label={`Remover foto ${i + 1}`}
                    className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-black/70 text-white hover:bg-red-600"
                  >
                    <X size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" icon={<Camera size={16} />} loading={preparing} disabled={shots.length >= MAX_PHOTOS} onClick={() => camera.current?.click()}>Tirar foto</Button>
            <Button variant="secondary" icon={<ImagePlus size={16} />} loading={preparing} disabled={shots.length >= MAX_PHOTOS} onClick={() => gallery.current?.click()}>Galeria, PDF ou XML</Button>
          </div>
          <p className="text-xs text-zinc-500">
            Os arquivos são enviados ao Google (Gemini) só para a leitura e não ficam guardados no app. Evite enviar CPF ou dados de cartão.
          </p>
          {error && <Alert>{error}</Alert>}
          <Button icon={<ScanLine size={16} />} className="w-full" disabled={shots.length === 0 || preparing} onClick={() => void read()}>
            Ler {shots.length > 1 ? `${shots.length} arquivos` : 'nota'}
          </Button>
        </div>
      )}

      {step === 'reading' && (
        <div className="flex flex-col items-center gap-4 py-10 text-center" role="status" aria-live="polite">
          <div className="size-10 animate-spin rounded-full border-2 border-white/10 border-t-blue-400" />
          <p className="text-white">Lendo a nota, item por item…</p>
          <p className="text-sm text-zinc-500">Pode levar até um minuto quando a nota é grande.</p>
        </div>
      )}

      {step === 'review' && reading && (
        <div className="space-y-4">
          {rows.length === 0 ? (
            <Alert tone="orange">Não encontrei itens nessa nota. Tente de novo com uma foto mais nítida e bem iluminada, ou adicione os itens abaixo.</Alert>
          ) : (
            <p className="text-sm text-zinc-400">
              Li {rows.length} {rows.length === 1 ? 'item' : 'itens'}. <strong className="font-medium text-white">Confira cada linha</strong>: a leitura pode errar nome, quantidade ou valor. Desmarque o que não quiser lançar.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Mercado" value={store} onChange={(e) => setStore(e.target.value)} maxLength={60} />
            <Field label="Data da compra" type="date" value={on} max={todayIso()} onChange={(e) => setOn(e.target.value)} />
            <Select label="Pago com" value={cardId} onChange={(e) => setCardId(e.target.value)}>
              <option value="">Outra forma</option>
              {cards.map((c) => <option key={c.id} value={c.id}>VR de {byId(c.userId)?.displayName ?? '—'}</option>)}
            </Select>
          </div>

          <datalist id="receipt-products">{products.map((p) => <option key={p.id} value={p.name} />)}</datalist>
          <ul className="max-h-[40vh] space-y-2 overflow-y-auto pr-1" aria-label="Itens lidos">
            {rows.map((r) => {
              const known = productOf(r);
              const p = parsed.find((x) => x.row.key === r.key);
              const invalid = r.on && p && !p.ok;
              return (
                <li
                  key={r.key}
                  className={cx(
                    'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 rounded-2xl border p-3 sm:grid-cols-[auto_minmax(0,1fr)_5rem_7rem_7.5rem_auto]',
                    r.on ? 'border-line bg-card' : 'border-line/50 opacity-50', invalid && 'border-red-500/60',
                  )}
                >
                  <input
                    type="checkbox" checked={r.on} onChange={(e) => patch(r.key, { on: e.target.checked })}
                    aria-label={`Lançar ${r.name || 'item'}`} className="size-4 shrink-0 accent-blue-500"
                  />
                  <input
                    value={r.name} onChange={(e) => patch(r.key, { name: e.target.value })} maxLength={60} aria-label="Nome do produto" list="receipt-products"
                    className={inputClass} disabled={!r.on}
                  />
                  <div className="col-span-3 row-start-2 grid grid-cols-3 gap-2 pl-6 sm:contents">
                    <input
                      value={r.quantity} onChange={(e) => patch(r.key, { quantity: e.target.value })} inputMode="decimal" aria-label="Quantidade"
                      placeholder="Qtd." className={inputClass} disabled={!r.on}
                    />
                    {known ? (
                      <input value={known.unit} readOnly disabled aria-label="Unidade" className={inputClass} />
                    ) : (
                      <select value={r.unit} onChange={(e) => patch(r.key, { unit: e.target.value as Unit })} aria-label="Unidade" className={inputClass} disabled={!r.on}>
                        {(Object.keys(UNIT_LABELS) as Unit[]).map((u) => <option key={u} value={u}>{u}</option>)}
                      </select>
                    )}
                    <input
                      value={r.price} onChange={(e) => patch(r.key, { price: e.target.value })} inputMode="decimal" aria-label="Valor da linha em reais"
                      placeholder="R$ valor" className={cx(inputClass, r.on && r.price.trim() === '' && 'border-orange-500/50')} disabled={!r.on}
                    />
                  </div>
                  <button
                    type="button" onClick={() => setRows((cur) => cur.filter((x) => x.key !== r.key))} aria-label={`Remover ${r.name || 'item'}`}
                    className="col-start-3 row-start-1 grid size-8 shrink-0 place-items-center rounded-full text-zinc-500 hover:bg-white/5 hover:text-red-400 sm:col-start-auto sm:row-start-auto"
                  >
                    <Trash2 size={15} />
                  </button>
                  <p className="col-span-full pl-6 text-xs text-zinc-500">
                    {known ? <>Já está na despensa: <span className="text-zinc-300">{known.name}</span></> : 'Produto novo: será criado'}
                    {r.on && r.price.trim() === '' && <span className="text-orange-400"> · sem valor lido</span>}
                  </p>
                </li>
              );
            })}
          </ul>

          <Button
            variant="ghost" size="sm" icon={<Plus size={14} />}
            onClick={() => setRows((cur) => [...cur, { key: ++rowKey, on: true, name: '', quantity: '1', unit: 'un', price: '', linked: null }])}
          >
            Adicionar item que faltou
          </Button>

          <div className="rounded-2xl border border-line bg-card p-3 text-sm">
            <div className="flex items-center justify-between"><span className="text-zinc-400">Soma dos itens marcados</span><span className="font-semibold text-white">{formatBRL(sumCents)}</span></div>
            {reading.totalCents != null && reading.totalCents > 0 && (
              <div className="mt-1 flex items-center justify-between"><span className="text-zinc-500">Total impresso na nota</span><span className="text-zinc-300">{formatBRL(reading.totalCents)}</span></div>
            )}
          </div>
          {totalDiffers && (
            <Alert tone="orange">
              A soma dos itens ({formatBRL(sumCents)}) é diferente do total da nota ({formatBRL(reading.totalCents!)}). Pode haver item faltando, desconto ou valor mal lido. Confira antes de salvar.
            </Alert>
          )}
          {card && missingPrice === 0 && <Alert tone="blue">O VR vai de {formatBRL(card.balanceCents)} para {formatBRL(card.balanceCents - sumCents)}.</Alert>}
          {cardId && missingPrice > 0 && <p className="text-xs text-orange-400">Para descontar do VR, todos os itens marcados precisam de valor.</p>}
          {error && <Alert>{error}</Alert>}

          <div className="sticky -bottom-6 -mx-6 flex flex-wrap gap-3 border-t border-line bg-window px-6 pb-6 pt-4">
            <Button variant="secondary" onClick={() => { setStep('photos'); setError(''); }}>Voltar às fotos</Button>
            <Button className="flex-1" loading={busy} disabled={!allValid} onClick={() => void save()}>
              Lançar {parsed.length} {parsed.length === 1 ? 'item' : 'itens'} no estoque
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
