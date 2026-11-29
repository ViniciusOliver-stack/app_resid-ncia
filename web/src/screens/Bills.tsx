import { Pencil, Plus, Receipt, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type Bill, type BoletoReading, type Charge, type MemberSummary } from '../api.ts';
import { BILL_ICONS, CHARGE_ICONS, ChargeIcon } from '../icons.tsx';
import { useActiveMembers, useMembers } from '../members.tsx';
import { addMonths, capFirst, centsToInput, currentMonth, formatBRL, formatDate, monthLabel, parseBRL, todayIso } from '../money.ts';
import { TagChip, TagFilter, TagPicker, distinctTags } from '../tags.tsx';
import { Alert, Avatar, Badge, Button, Card, ConfirmModal, EmptyState, Field, Modal, MoneyField, MonthNav, PageHeader, Select, Wait, cx } from '../ui.tsx';
import { ChargeCard } from './ChargeCard.tsx';
import { PayModal } from './PayModal.tsx';
import { BoletoNotes, ScanButton, useScanEnabled } from './Proof.tsx';

const CATEGORIES = [
  ['aluguel', 'Aluguel'], ['condominio', 'Condomínio'], ['consumo', 'Luz, água, gás'], ['assinatura', 'Internet e assinaturas'], ['outros', 'Outros'],
] as const;

export function Bills() {
  const { me, byId } = useMembers();
  const isAdmin = me.role === 'admin';
  const [month, setMonth] = useState(currentMonth());
  const [charges, setCharges] = useState<Charge[]>();
  const [bills, setBills] = useState<Bill[]>([]);
  const [summary, setSummary] = useState<MemberSummary[]>([]);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<Charge>();
  const [paying, setPaying] = useState<{ chargeId: number; userId: number }>();
  const [tagFilter, setTagFilter] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [c, b, s] = await Promise.all([api.monthCharges(month), api.bills(), api.summary(month)]);
      setCharges(c.charges);
      setBills(b.bills);
      setSummary(s.members);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [month]);
  useEffect(() => {
    setCharges(undefined);
    void load();
  }, [load]);

  // Contas de valor variável que ainda esperam o valor deste mês.
  const waiting = bills.filter((b) => b.active && b.amountCents === null && !charges?.some((c) => c.recurringId === b.id));
  const sum = (pick: (m: MemberSummary) => number) => summary.reduce((s, m) => s + pick(m), 0);
  const tags = distinctTags(charges ?? []);
  const shown = (charges ?? []).filter((c) => tagFilter === null || c.tags.some((t) => t.id === tagFilter));

  return (
    <>
      <PageHeader
        title="Contas do mês"
        subtitle="O que vence e o que falta pagar neste mês. As contas em si ficam em “Contas cadastradas”."
      />
      <div className="mb-6"><MonthNav label={capFirst(monthLabel(month))} onPrev={() => setMonth(addMonths(month, -1))} onNext={() => setMonth(addMonths(month, 1))} /></div>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {notice && <div className="mb-4"><Alert tone="green">{notice}</Alert></div>}

      {summary.length > 0 && charges && charges.length > 0 && (
        <section aria-label="Resumo do mês" className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <Card className="col-span-2 p-4 xl:col-span-1">
            <p className="text-xs text-zinc-500">Da casa neste mês</p>
            <p className="mt-1 text-xl font-semibold text-white">{formatBRL(sum((m) => m.owedCents))}</p>
            <p className="mt-0.5 text-xs text-zinc-500">{formatBRL(sum((m) => m.remainingCents))} ainda em aberto</p>
          </Card>
          {summary.map((m) => {
            const person = byId(m.userId);
            return (
              <Card key={m.userId} className="p-4">
                <div className="flex items-center gap-2">
                  <Avatar name={person?.displayName ?? '?'} color={person?.color ?? ''} size="sm" />
                  <p className="truncate text-xs text-zinc-400">{person?.displayName}{m.userId === me.id && ' (você)'}</p>
                </div>
                <p className="mt-2 text-xl font-semibold text-white">{formatBRL(m.remainingCents)}</p>
                <p className="mt-0.5 text-xs text-zinc-500">
                  falta de {formatBRL(m.owedCents)}
                  {m.creditCents > 0 && <span className="text-blue-400"> · crédito {formatBRL(m.creditCents)}</span>}
                </p>
              </Card>
            );
          })}
        </section>
      )}

      {waiting.length > 0 && (
        <section aria-label="Contas aguardando valor" className="mb-6 space-y-3">
          {waiting.map((b) => <WaitingBill key={b.id} bill={b} month={month} isAdmin={isAdmin} onSaved={load} />)}
        </section>
      )}

      {!charges ? <Wait error={error} onRetry={load} grid rows={2} /> : charges.length === 0 && waiting.length === 0 ? (
        <EmptyState icon={<Receipt size={30} strokeWidth={1.5} />} title="Nenhuma conta neste mês">
          {isAdmin ? 'Cadastre o aluguel, o condomínio e as demais contas em “Contas cadastradas”.' : 'O administrador ainda não cadastrou as contas fixas.'}
        </EmptyState>
      ) : (
        <>
          <TagFilter tags={tags} active={tagFilter} onChange={setTagFilter} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {shown.map((c) => (
              <ChargeCard
                key={c.id} charge={c} onPay={(userId) => setPaying({ chargeId: c.id, userId })}
                onChanged={(message) => { if (message) setNotice(message); void load(); }}
                actions={isAdmin && c.paidCents === 0 && <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => setRemoving(c)}>Tirar deste mês</Button>}
              />
            ))}
          </div>
        </>
      )}

      {removing && (
        <ConfirmModal
          title="Tirar esta cobrança do mês?" danger action="Tirar do mês"
          body={`"${removing.title}" de ${capFirst(monthLabel(month))} some da lista e não volta sozinha. A conta cadastrada continua valendo nos outros meses. Só dá para tirar o que ninguém pagou ainda.`}
          onConfirm={async () => { await api.deleteCharge(removing.id); setRemoving(undefined); setNotice('Cobrança retirada do mês.'); await load(); }}
          onClose={() => setRemoving(undefined)}
        />
      )}
      {paying && <PayModal preselect={paying} onClose={() => setPaying(undefined)} onPaid={() => { setPaying(undefined); void load(); }} />}
    </>
  );
}

function WaitingBill({ bill, month, isAdmin, onSaved }: { bill: Bill; month: string; isAdmin: boolean; onSaved: () => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [boleto, setBoleto] = useState<BoletoReading>();
  const scanOn = useScanEnabled();
  const cents = parseBRL(value);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cents) return;
    setBusy(true);
    setError('');
    try {
      await api.setBillMonth(bill.id, month, cents, boleto?.attachmentId ?? null);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-wrap items-center gap-4 p-4">
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-orange-500/10 text-orange-400"><ChargeIcon name={bill.icon} /></span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="font-medium text-white">{bill.title}</p>
        <p className="text-sm text-zinc-500">{isAdmin ? `Informe o valor de ${monthLabel(month)}.` : 'Aguardando o administrador informar o valor.'}</p>
      </div>
      {isAdmin && scanOn && (
        <div className="w-full sm:w-auto">
          <ScanButton<BoletoReading>
            label={boleto ? 'Ler outra foto' : 'Ler boleto'} kind="boleto" size="sm" block
            onRead={(r) => { setBoleto(r); setError(''); if (r.amountCents) setValue(centsToInput(r.amountCents)); }}
            onError={setError}
          />
        </div>
      )}
      {isAdmin && (
        <form onSubmit={submit} className="flex w-full items-end gap-2 sm:w-auto">
          <div className="min-w-0 flex-1 sm:w-36 sm:flex-none"><MoneyField label="Valor do mês" value={value} onChange={setValue} error={error || undefined} /></div>
          <Button type="submit" loading={busy} disabled={!cents} className="mb-[1px]">Gerar</Button>
        </form>
      )}
      {boleto && <div className="w-full"><BoletoNotes reading={boleto} /></div>}
    </Card>
  );
}

export function BillForm({ bill, onClose, onSaved }: { bill?: Bill; month: string; onClose: () => void; onSaved: (message?: string) => void }) {
  const members = useActiveMembers();
  const [startsOn, setStartsOn] = useState(bill?.startsOn ?? todayIso());
  const [tagIds, setTagIds] = useState<number[]>(bill?.tags.map((t) => t.id) ?? []);
  const [asking, setAsking] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState<'current' | 'next'>('current');
  const [title, setTitle] = useState(bill?.title ?? '');
  const [category, setCategory] = useState<Bill['category']>(bill?.category ?? 'aluguel');
  const [icon, setIcon] = useState(bill?.icon ?? 'home');
  const [variable, setVariable] = useState(bill ? bill.amountCents === null : false);
  const [amount, setAmount] = useState(bill?.amountCents ? centsToInput(bill.amountCents) : '');
  const [dueDay, setDueDay] = useState(String(bill?.dueDay ?? 5));
  const [active, setActive] = useState(bill?.active ?? true);
  const [weights, setWeights] = useState<Record<number, number>>(
    bill ? Object.fromEntries(bill.participants.map((p) => [p.userId, p.weight])) : Object.fromEntries(members.map((m) => [m.id, 1])),
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const cents = parseBRL(amount);
  const day = Number(dueDay);
  const participants = Object.entries(weights).map(([userId, weight]) => ({ userId: Number(userId), weight }));
  const valid = title.trim() && day >= 1 && day <= 31 && participants.length > 0 && (variable || cents);

  // Mudou valor ou divisão de uma conta que já existe? Então é preciso dizer a partir de quando vale.
  const original = bill?.participants ?? [];
  const weightsChanged = !!bill && (participants.length !== original.length
    || participants.some((p) => original.find((o) => o.userId === p.userId)?.weight !== p.weight));
  const amountChanged = !!bill && !variable && cents !== bill.amountCents;
  const needsWhen = !!bill && !variable && (amountChanged || weightsChanged);

  const save = async (from?: 'current' | 'next') => {
    setError('');
    setBusy(true);
    try {
      const input = { title: title.trim(), category, icon, amountCents: variable ? null : cents, dueDay: day, startsOn, tagIds, participants };
      if (bill) {
        const res = await api.updateBill(bill.id, { ...input, active, effectiveFrom: from });
        const notes = [
          res.releasedCents > 0 ? `${formatBRL(res.releasedCents)} que já estavam pagos voltaram como crédito; use em "Pagar minha parte"` : '',
          res.archivedCharges > 0 ? `${res.archivedCharges} ${res.archivedCharges === 1 ? 'cobrança anterior ao novo início saiu' : 'cobranças anteriores ao novo início saíram'} da lista` : '',
          res.keptPaidCharges > 0 ? `${res.keptPaidCharges} anterior ao novo início já tem pagamento e foi mantida` : '',
        ].filter(Boolean);
        onSaved(notes.length ? `Conta atualizada. ${notes.join('. ')}.` : 'Conta atualizada.');
      } else {
        await api.createBill(input);
        onSaved();
      }
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
      setAsking(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (needsWhen) setAsking(true);
    else void save();
  };

  const total = participants.reduce((s, p) => s + p.weight, 0);

  return (
    <Modal title={bill ? 'Editar conta fixa' : 'Nova conta fixa'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} autoFocus placeholder="Ex.: Aluguel" />
        <Select label="Tipo" value={category} onChange={(e) => setCategory(e.target.value as Bill['category'])}>
          {CATEGORIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </Select>
        <fieldset>
          <legend className="pl-4 text-xs font-medium text-zinc-400">Ícone</legend>
          <div className="mt-2 flex flex-wrap gap-1.5 pl-1">
            {BILL_ICONS.map((name) => (
              <button
                key={name} type="button" onClick={() => setIcon(name)} aria-pressed={icon === name} aria-label={CHARGE_ICONS[name]?.label}
                className={cx('grid size-10 place-items-center rounded-2xl transition-colors', icon === name ? 'bg-blue-500/15 text-blue-400 ring-1 ring-blue-500/50' : 'bg-white/5 text-zinc-400 hover:text-white')}
              >
                <ChargeIcon name={name} size={18} />
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <MoneyField label="Valor mensal" value={amount} onChange={setAmount} disabled={variable} />
          <Field label="Vence no dia" type="number" min={1} max={31} value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
        </div>
        <Field
          label="Começa a valer em" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)}
          hint="Nenhuma cobrança é criada antes do mês desta data."
        />
        <TagPicker selected={tagIds} onChange={setTagIds} />
        <label className="flex cursor-pointer items-center gap-2 pl-4 text-sm text-zinc-400">
          <input type="checkbox" checked={variable} onChange={(e) => setVariable(e.target.checked)} className="accent-blue-500" />
          O valor muda todo mês (luz, água, gás)
        </label>

        <fieldset className="space-y-2">
          <legend className="pl-4 text-xs font-medium text-zinc-400">Quem divide</legend>
          <ul className="space-y-1.5">
            {members.map((m) => {
              const on = m.id in weights;
              return (
                <li key={m.id} className={cx('flex items-center gap-3 rounded-2xl border px-3 py-2', on ? 'border-blue-500/50 bg-blue-500/5' : 'border-line')}>
                  <label className="flex flex-1 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox" checked={on} className="accent-blue-500"
                      onChange={() => setWeights((cur) => {
                        const next = { ...cur };
                        if (on) delete next[m.id]; else next[m.id] = 1;
                        return next;
                      })}
                    />
                    <Avatar name={m.displayName} color={m.color} size="sm" />
                    <span className="text-sm text-zinc-200">{m.displayName}</span>
                  </label>
                  {on && (
                    <label className="flex items-center gap-2 text-xs text-zinc-500">
                      peso
                      <input
                        type="number" min={1} max={100} value={weights[m.id]} aria-label={`Peso de ${m.displayName}`}
                        onChange={(e) => setWeights({ ...weights, [m.id]: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })}
                        className="h-8 w-14 rounded-full border border-line bg-card px-2 text-center text-sm text-white"
                      />
                      <span className="w-9 text-right">{cents && !variable ? formatBRL(Math.round((cents * weights[m.id]!) / total)) : `${Math.round((weights[m.id]! / total) * 100)}%`}</span>
                    </label>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="pl-4 text-xs text-zinc-500">Pesos iguais dividem por igual. Para alguém pagar o dobro, dê peso 2.</p>
        </fieldset>

        {bill && (
          <label className="flex cursor-pointer items-center gap-2 pl-4 text-sm text-zinc-400">
            <input type="checkbox" checked={!active} onChange={(e) => setActive(!e.target.checked)} className="accent-blue-500" />
            Pausar (não gerar cobranças novas)
          </label>
        )}
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy && !asking} disabled={!valid || !startsOn} className="w-full">{bill ? 'Salvar' : 'Criar conta'}</Button>
      </form>
      {asking && (
        <Modal title="A partir de quando vale?" onClose={() => setAsking(false)}>
          <div className="space-y-3">
            <p className="text-sm text-zinc-400">Você mudou o valor ou a divisão de {bill?.title}.</p>
            {([
              ['current', `Mês atual (${monthLabel(currentMonth())})`, 'Recalcula a cobrança deste mês e das seguintes. O que já foi pago nelas vira crédito de quem pagou, para usar em "Pagar minha parte".'],
              ['next', `Mês seguinte (${monthLabel(addMonths(currentMonth(), 1))})`, 'Este mês fica como está. A mudança vale daqui para frente.'],
            ] as const).map(([id, title, hint]) => (
              <label key={id} className={cx('flex cursor-pointer items-start gap-3 rounded-2xl border p-3', effectiveFrom === id ? 'border-blue-500/60 bg-blue-500/5' : 'border-line')}>
                <input type="radio" name="when" checked={effectiveFrom === id} onChange={() => setEffectiveFrom(id)} className="mt-1 accent-blue-500" />
                <span>
                  <span className="block text-sm font-medium text-white">{title}</span>
                  <span className="block text-xs text-zinc-500">{hint}</span>
                </span>
              </label>
            ))}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={() => setAsking(false)}>Voltar</Button>
              <Button loading={busy} onClick={() => void save(effectiveFrom)}>Aplicar</Button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}

/** Contas cadastradas: o cadastro das contas que se repetem. Aqui o administrador cria, edita e pausa; o pagamento acontece em "Contas do mês". */
export function BillsRegistry() {
  const { me } = useMembers();
  const isAdmin = me.role === 'admin';
  const [bills, setBills] = useState<Bill[]>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState<Bill | 'new'>();

  const load = useCallback(async () => {
    try {
      setBills((await api.bills()).bills);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <>
      <PageHeader
        title="Contas cadastradas"
        subtitle="As contas que se repetem todo mês. Cada uma gera a cobrança do mês sozinha, com a divisão que você definir."
        action={isAdmin && <Button icon={<Plus size={16} />} onClick={() => setForm('new')}>Nova conta</Button>}
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {notice && <div className="mb-4"><Alert tone="green">{notice}</Alert></div>}

      {!bills ? <Wait error={error} onRetry={load} rows={3} /> : bills.length === 0 ? (
        <EmptyState icon={<Receipt size={30} strokeWidth={1.5} />} title="Nenhuma conta cadastrada">
          {isAdmin ? 'Cadastre o aluguel, o condomínio, a internet e o que se repete todo mês.' : 'O administrador ainda não cadastrou as contas fixas.'}
        </EmptyState>
      ) : (
        <ul className="space-y-2">
          {bills.map((b) => (
            <li key={b.id} className={cx('flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3', !b.active && 'opacity-50')}>
              <span className="text-zinc-400"><ChargeIcon name={b.icon} size={18} /></span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-white">{b.title}</p>
                <p className="text-xs text-zinc-500">
                  {b.amountCents === null ? 'Valor muda todo mês' : formatBRL(b.amountCents)} · vence dia {b.dueDay} · desde {formatDate(b.startsOn)}
                </p>
                {b.tags.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1.5">{b.tags.map((t) => <TagChip key={t.id} tag={t} />)}</div>}
              </div>
              {!b.active && <Badge tone="zinc">Pausada</Badge>}
              {isAdmin && <Button variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={() => setForm(b)}>Editar</Button>}
            </li>
          ))}
        </ul>
      )}

      {form && (
        <BillForm
          bill={form === 'new' ? undefined : form} month={currentMonth()} onClose={() => setForm(undefined)}
          onSaved={(message) => { setForm(undefined); setNotice(message ?? ''); void load(); }}
        />
      )}
    </>
  );
}
