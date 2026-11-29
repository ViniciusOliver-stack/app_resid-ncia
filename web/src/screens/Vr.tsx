import { CalendarClock, CreditCard, Plus, Receipt, Trash2, TrendingDown, Wallet } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { api, errorMessage, type VrCard, type VrHouse, type VrTransaction } from '../api.ts';
import { useMembers } from '../members.tsx';
import { addDays, centsToInput, days, formatBRL, formatDate, formatShort, parseBRL, todayIso } from '../money.ts';
import { Alert, Avatar, Badge, Button, Card, ConfirmModal, EmptyState, Field, Modal, MoneyField, PageHeader, Wait, cx } from '../ui.tsx';

export function Vr() {
  const { me, byId } = useMembers();
  const [data, setData] = useState<{ cards: VrCard[]; house: VrHouse }>();
  const [error, setError] = useState('');
  const [form, setForm] = useState<VrCard | 'new'>();
  const [statement, setStatement] = useState<VrCard>();

  const load = useCallback(async () => {
    try {
      setData(await api.vr());
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const mine = data?.cards.find((c) => c.userId === me.id);

  return (
    <>
      <PageHeader
        title="VR"
        subtitle="Saldo de cada morador e até quando o dinheiro da casa dura."
        action={!mine && <Button icon={<Plus size={16} />} onClick={() => setForm('new')}>Cadastrar meu cartão</Button>}
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!data ? <Wait error={error} onRetry={load} rows={2} /> : data.cards.length === 0 ? (
        <EmptyState icon={<Wallet size={30} strokeWidth={1.5} />} title="Nenhum cartão cadastrado">
          Cada morador cadastra o seu, com o dia e o valor da recarga. Depois a casa passa a ver até quando o VR dura.
        </EmptyState>
      ) : (
        <>
          <Projection house={data.house} />
          <h2 className="mb-3 mt-8 text-sm font-medium text-zinc-400">Cartões</h2>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {data.cards.map((card) => {
              const owner = byId(card.userId);
              const can = card.userId === me.id || me.role === 'admin';
              return (
                <Card key={card.id}>
                  <div className="flex items-center gap-3">
                    <Avatar name={owner?.displayName ?? '?'} color={owner?.color ?? ''} size="lg" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-white">{owner?.displayName}{card.userId === me.id && ' (você)'}</p>
                      <p className="text-xs text-zinc-500">{card.label} · recarga dia {card.rechargeDay}{card.rechargeAmountCents > 0 && ` · ${formatBRL(card.rechargeAmountCents)}`}</p>
                    </div>
                    <p className={cx('text-2xl font-semibold tracking-tight', card.balanceCents < 0 ? 'text-red-400' : 'text-white')}>{formatBRL(card.balanceCents)}</p>
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm">
                    <div>
                      <dt className="text-xs text-zinc-500">Gasto por dia</dt>
                      <dd className="text-zinc-200">{card.confidence === 'sem_dados' ? '—' : formatBRL(card.centsPerDay)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500">Próxima recarga</dt>
                      <dd className="text-zinc-200">{card.nextRechargeDate ? formatDate(card.nextRechargeDate) : '—'}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-xs text-zinc-500">Nesse ritmo</dt>
                      <dd className="text-zinc-200">{cardForecast(card)}</dd>
                    </div>
                  </dl>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Button variant="secondary" size="sm" icon={<Receipt size={14} />} onClick={() => setStatement(card)}>Extrato{can ? ' e lançamentos' : ''}</Button>
                    {can && <Button variant="ghost" size="sm" onClick={() => setForm(card)}>Editar cartão</Button>}
                  </div>
                </Card>
              );
            })}
          </div>
        </>
      )}

      {form && <CardForm card={form === 'new' ? undefined : form} onClose={() => setForm(undefined)} onSaved={() => { setForm(undefined); void load(); }} />}
      {statement && <Statement card={statement} onClose={() => { setStatement(undefined); void load(); }} />}
    </>
  );
}

function cardForecast(card: VrCard): string {
  if (card.confidence === 'sem_dados') return 'Lance os gastos para ver a projeção.';
  if (card.balanceCents <= 0) return 'Sem saldo.';
  const last = card.shortfallDate ? addDays(card.shortfallDate, -1) : null;
  if (!last) return 'O saldo cobre os próximos 4 meses.';
  const next = card.nextRechargeDate;
  if (card.uncoveredDays > 0 && next) return `O dinheiro vai até ${formatDate(last)}. Ficam ${days(card.uncoveredDays)} sem VR antes da recarga de ${formatShort(next)}.`;
  return `O dinheiro vai até ${formatDate(last)}${next && last >= next ? ', já contando as recargas' : ''}.`;
}

// ───────────── Projeção da casa

export function Projection({ house }: { house: VrHouse }) {
  const last = house.shortfallDate ? addDays(house.shortfallDate, -1) : null;
  const tight = house.uncoveredDays > 0 && house.nextRechargeDate;
  const noData = house.confidence === 'sem_dados';
  const delta = house.monthlyRechargeCents - house.monthlySpendCents;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs text-zinc-500">Saldo da casa</p>
          <p className="text-3xl font-semibold tracking-tight text-white">{formatBRL(house.balanceCents)}</p>
        </div>
        <div className="max-w-xl flex-1 basis-80">
          {noData ? (
            <p className="text-sm text-zinc-400">Lance alguns gastos do VR para a casa ver até quando o dinheiro dura.</p>
          ) : (
            <>
              <p className="flex items-start gap-2 text-base text-white">
                <TrendingDown size={18} strokeWidth={1.75} className={cx('mt-0.5 shrink-0', tight ? 'text-orange-400' : 'text-blue-400')} />
                <span>
                  Nesse ritmo, o dinheiro {last ? <>vai até <strong>{formatDate(last)}</strong></> : <strong>cobre os próximos 4 meses</strong>}.
                </span>
              </p>
              {tight && house.nextRechargeDate && (
                <p className="mt-2 flex items-start gap-2 text-sm text-orange-400">
                  <CalendarClock size={16} strokeWidth={1.75} className="mt-0.5 shrink-0" />
                  A próxima recarga é {formatDate(house.nextRechargeDate)}: ficam {days(house.uncoveredDays)} sem VR até lá.
                </p>
              )}
              {!tight && house.nextRechargeDate && (
                <p className="mt-2 text-sm text-green-400">A recarga de {formatDate(house.nextRechargeDate)} chega antes do saldo acabar.</p>
              )}
              {house.runoutDate && <p className="mt-1 text-xs text-zinc-500">Sem nenhuma recarga, o saldo zeraria em {formatDate(house.runoutDate)}.</p>}
              <p className="mt-1 text-xs text-zinc-500">
                Saem cerca de {formatBRL(house.monthlySpendCents)} por mês; entram {formatBRL(house.monthlyRechargeCents)}
                {house.monthlyRechargeCents > 0 && <> ({delta >= 0 ? 'sobram' : 'faltam'} {formatBRL(Math.abs(delta))})</>}.
              </p>
              {house.confidence === 'baixa' && <div className="mt-2"><Badge tone="orange">Estimativa ainda fraca: poucos dias de gasto registrados</Badge></div>}
            </>
          )}
        </div>
      </div>
      {!noData && <BalanceChart series={house.series} />}
    </Card>
  );
}

function BalanceChart({ series }: { series: VrHouse['series'] }) {
  const uid = useId().replace(/:/g, '');
  // Desenha na largura real do cartão: assim letras e traços têm sempre o mesmo tamanho,
  // em vez de esticar ou encolher junto com a tela.
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.max(260, Math.floor(entry.contentRect.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const W = width, H = width < 480 ? 160 : 190, padX = 8, padTop = 14, padBottom = 26;
  const values = series.map((p) => p.balanceCents);
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const x = (i: number) => padX + (i / (series.length - 1)) * (W - padX * 2);
  const y = (v: number) => padTop + (1 - (v - min) / (max - min)) * (H - padTop - padBottom);
  const zero = y(0);
  const line = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.balanceCents).toFixed(1)}`).join(' ');
  const area = `${line} L${x(series.length - 1).toFixed(1)},${zero.toFixed(1)} L${x(0).toFixed(1)},${zero.toFixed(1)} Z`;
  const jumps = series.flatMap((p, i) => (i > 0 && p.balanceCents - series[i - 1]!.balanceCents > 0 ? [i] : []));
  const first = series[0]!;
  const lastPoint = series[series.length - 1]!;
  const negative = min < 0;

  return (
    <figure ref={ref} className="mt-6">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" className="block max-w-full" aria-label={`Saldo projetado de ${formatDate(first.date)} a ${formatDate(lastPoint.date)}: de ${formatBRL(first.balanceCents)} a ${formatBRL(lastPoint.balanceCents)}`}>
        <defs>
          <clipPath id={`${uid}a`}><rect x="0" y="0" width={W} height={zero} /></clipPath>
          <clipPath id={`${uid}b`}><rect x="0" y={zero} width={W} height={H - zero} /></clipPath>
        </defs>
        <line x1={padX} x2={W - padX} y1={zero} y2={zero} stroke="#52525b" strokeDasharray={negative ? '4 4' : undefined} />
        <path d={area} fill="#3b82f6" fillOpacity="0.14" clipPath={`url(#${uid}a)`} />
        <path d={area} fill="#ef4444" fillOpacity="0.2" clipPath={`url(#${uid}b)`} />
        <path d={line} fill="none" stroke="#3b82f6" strokeWidth="2" strokeLinejoin="round" />
        {jumps.map((i) => <circle key={i} cx={x(i)} cy={y(series[i]!.balanceCents)} r="3.5" fill="#22c55e" stroke="#121212" strokeWidth="1.5"><title>Recarga em {formatDate(series[i]!.date)}</title></circle>)}
        {series.map((p, i) => (
          <rect key={p.date} x={x(i) - (W / series.length) / 2} y="0" width={W / series.length} height={H - padBottom} fill="transparent">
            <title>{formatDate(p.date)}: {formatBRL(p.balanceCents)}</title>
          </rect>
        ))}
        <text x={padX} y={H - 6} fontSize="11" fill="#71717a">{formatShort(first.date)}</text>
        <text x={W - padX} y={H - 6} fontSize="11" fill="#71717a" textAnchor="end">{formatShort(lastPoint.date)}</text>
        <text x={W / 2} y={H - 6} fontSize="11" fill="#71717a" textAnchor="middle">{formatShort(series[Math.floor(series.length / 2)]!.date)}</text>
        <text x={padX + 2} y={padTop - 3} fontSize="11" fill="#a1a1aa">{formatBRL(max)}</text>
        {negative && <text x={padX + 2} y={H - padBottom - 4} fontSize="11" fill="#f87171">{formatBRL(min)}</text>}
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-x-4 text-xs text-zinc-500">
        <span>Próximos 60 dias</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-green-500" /> recarga</span>
        {negative && <span className="text-red-400">Área vermelha: saldo negativo</span>}
      </figcaption>
    </figure>
  );
}

// ───────────── Cartão

function CardForm({ card, onClose, onSaved }: { card?: VrCard; onClose: () => void; onSaved: () => void }) {
  const [label, setLabel] = useState(card?.label ?? 'VR');
  const [day, setDay] = useState(String(card?.rechargeDay ?? 5));
  const [amount, setAmount] = useState(card ? centsToInput(card.rechargeAmountCents) : '');
  const [initial, setInitial] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const d = Number(day);
  const amountCents = amount.trim() ? parseBRL(amount) : 0;
  const initialCents = initial.trim() ? parseBRL(initial) : 0;
  const valid = label.trim() && d >= 1 && d <= 31 && amountCents !== null && initialCents !== null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (card) await api.updateCard(card.id, { label: label.trim(), rechargeDay: d, rechargeAmountCents: amountCents! });
      else await api.createCard({ label: label.trim(), rechargeDay: d, rechargeAmountCents: amountCents!, initialBalanceCents: initialCents! });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title={card ? 'Editar cartão' : 'Cadastrar meu cartão'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome do cartão" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Recarga no dia" type="number" min={1} max={31} value={day} onChange={(e) => setDay(e.target.value)} />
          <MoneyField label="Valor da recarga" value={amount} onChange={setAmount} />
        </div>
        {!card && <MoneyField label="Saldo de hoje (opcional)" value={initial} onChange={setInitial} hint="O que já tem no cartão agora." />}
        <p className="pl-4 text-xs text-zinc-500">A recarga entra sozinha no saldo a cada mês, no dia indicado. Se um mês cair diferente, registre um ajuste no extrato.</p>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} disabled={!valid} className="w-full">{card ? 'Salvar' : 'Cadastrar'}</Button>
      </form>
    </Modal>
  );
}

// ───────────── Extrato e lançamentos

const KINDS = { gasto: 'Gasto', recarga: 'Recarga', ajuste: 'Ajuste' } as const;

function Statement({ card, onClose }: { card: VrCard; onClose: () => void }) {
  const { me, byId } = useMembers();
  const can = card.userId === me.id || me.role === 'admin';
  const [data, setData] = useState<{ balanceCents: number; transactions: VrTransaction[] }>();
  const [error, setError] = useState('');
  const [kind, setKind] = useState<VrTransaction['kind']>('gasto');
  const [amount, setAmount] = useState('');
  const [on, setOn] = useState(todayIso());
  const [note, setNote] = useState('');
  const [negative, setNegative] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<VrTransaction>();

  const load = useCallback(async () => {
    try {
      setData(await api.cardTransactions(card.id));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [card.id]);
  useEffect(() => void load(), [load]);

  const cents = parseBRL(amount);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cents) return;
    setBusy(true);
    setError('');
    try {
      await api.addVrTransaction(card.id, { kind, amountCents: kind === 'ajuste' && negative ? -cents : cents, occurredOn: on, note: note.trim() || null });
      setAmount('');
      setNote('');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`${byId(card.userId)?.displayName ?? ''} · ${card.label}`} onClose={onClose}>
      <div className="space-y-5">
        <p className="text-sm text-zinc-500">Saldo <span className="text-lg font-semibold text-white">{formatBRL(data?.balanceCents ?? card.balanceCents)}</span></p>

        {can && (
          <form onSubmit={submit} className="space-y-3 rounded-2xl border border-line bg-black/20 p-4">
            <div className="flex gap-1.5" role="radiogroup" aria-label="Tipo de lançamento">
              {(Object.keys(KINDS) as VrTransaction['kind'][]).map((k) => (
                <button
                  key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                  className={cx('rounded-full px-3 py-1 text-sm', kind === k ? 'bg-blue-600 text-white' : 'bg-white/5 text-zinc-400 hover:text-white')}
                >
                  {KINDS[k]}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <MoneyField label="Valor" value={amount} onChange={setAmount} />
              <Field label="Data" type="date" value={on} max={todayIso()} onChange={(e) => setOn(e.target.value)} />
            </div>
            {kind === 'ajuste' && (
              <label className="flex cursor-pointer items-center gap-2 pl-4 text-sm text-zinc-400">
                <input type="checkbox" checked={negative} onChange={(e) => setNegative(e.target.checked)} className="accent-blue-500" /> Tira dinheiro do saldo
              </label>
            )}
            <Field label="Observação (opcional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder={kind === 'gasto' ? 'Ex.: Mercado' : ''} />
            <Button type="submit" loading={busy} disabled={!cents} className="w-full">Lançar</Button>
          </form>
        )}
        {error && <Alert>{error}</Alert>}

        <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
          {data?.transactions.map((t) => (
            <li key={t.id} className="flex items-center gap-3 rounded-2xl bg-black/20 px-4 py-2.5 text-sm">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/5 text-zinc-400">
                {t.fromPurchase ? <CreditCard size={15} strokeWidth={1.75} /> : <Wallet size={15} strokeWidth={1.75} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-zinc-200">{t.note ?? KINDS[t.kind]}{t.auto && <span className="ml-2 text-xs text-zinc-500">automática</span>}</p>
                <p className="text-xs text-zinc-500">{formatDate(t.occurredOn)} · {KINDS[t.kind]}</p>
              </div>
              <span className={cx('font-medium', t.amountCents < 0 ? 'text-red-400' : 'text-green-400')}>
                {t.amountCents > 0 ? '+' : '−'}{formatBRL(Math.abs(t.amountCents))}
              </span>
              {can && !t.auto && (
                <button type="button" aria-label="Apagar lançamento" onClick={() => setRemoving(t)} className="grid size-8 place-items-center rounded-full text-zinc-600 hover:bg-white/5 hover:text-red-400">
                  <Trash2 size={15} strokeWidth={1.75} />
                </button>
              )}
            </li>
          ))}
          {data && data.transactions.length === 0 && <li className="text-sm text-zinc-600">Sem lançamentos ainda.</li>}
        </ul>
      </div>
      {removing && (
        <ConfirmModal
          title="Apagar lançamento?" danger action="Apagar"
          body={`${removing.note ?? KINDS[removing.kind]} de ${formatBRL(Math.abs(removing.amountCents))} em ${formatDate(removing.occurredOn)} sai do extrato e o saldo é recalculado.${removing.fromPurchase ? ' O item continua na despensa.' : ''}`}
          onConfirm={async () => { await api.deleteVrTransaction(removing.id); setRemoving(undefined); await load(); }}
          onClose={() => setRemoving(undefined)}
        />
      )}
    </Modal>
  );
}
