import { Archive, Package, Pencil, Plus } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type BoletoReading, type Charge, type Division } from '../api.ts';
import { CHARGE_ICONS, ChargeIcon, PURCHASE_ICONS } from '../icons.tsx';
import { useActiveMembers, useMembers } from '../members.tsx';
import { centsToInput, formatBRL, parseBRL } from '../money.ts';
import { TagFilter, TagPicker, distinctTags } from '../tags.tsx';
import { Alert, Avatar, Button, ConfirmModal, EmptyState, Field, Modal, MoneyField, PageHeader, Wait, cx } from '../ui.tsx';
import { ChargeCard } from './ChargeCard.tsx';
import { PayModal } from './PayModal.tsx';
import { BoletoNotes, ProofLink, ScanButton, useScanEnabled } from './Proof.tsx';

export function Purchases() {
  const { me } = useMembers();
  const [charges, setCharges] = useState<Charge[]>();
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState<Charge | 'new'>();
  const [paying, setPaying] = useState<{ chargeId: number; userId: number }>();
  const [removing, setRemoving] = useState<Charge>();
  const [tagFilter, setTagFilter] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      setCharges((await api.purchases(showArchived)).charges);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [showArchived]);
  useEffect(() => void load(), [load]);

  const total = charges?.reduce((s, c) => s + c.totalCents, 0) ?? 0;
  const paid = charges?.reduce((s, c) => s + c.paidCents, 0) ?? 0;
  const tags = distinctTags(charges ?? []);
  const shown = (charges ?? []).filter((c) => tagFilter === null || c.tags.some((t) => t.id === tagFilter));

  return (
    <>
      <PageHeader
        title="Compras da casa"
        subtitle={charges && charges.length > 0 && !showArchived ? `${formatBRL(paid)} pagos de ${formatBRL(total)}` : 'Móveis, eletrodomésticos e o que mais a casa comprar.'}
        action={<Button icon={<Plus size={16} />} onClick={() => setForm('new')}>Novo item</Button>}
      />
      <div className="mb-5 flex gap-2">
        {[false, true].map((archived) => (
          <button
            key={String(archived)} type="button" onClick={() => setShowArchived(archived)} aria-pressed={showArchived === archived}
            className={cx('rounded-full px-4 py-1.5 text-sm transition-colors', showArchived === archived ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300')}
          >
            {archived ? 'Arquivadas' : 'Ativas'}
          </button>
        ))}
      </div>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {notice && <div className="mb-4"><Alert tone="green">{notice}</Alert></div>}
      <TagFilter tags={tags} active={tagFilter} onChange={setTagFilter} />
      {!charges ? <Wait error={error} onRetry={load} grid rows={2} /> : charges.length === 0 ? (
        <EmptyState icon={<Package size={30} strokeWidth={1.5} />} title={showArchived ? 'Nada arquivado' : 'Nenhuma compra ainda'}>
          {showArchived ? 'Itens removidos que já tinham pagamento ficam aqui.' : 'Cadastre o que foi comprado e escolha quem divide o valor.'}
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {shown.map((c) => (
            <ChargeCard
              key={c.id} charge={c} onPay={(userId) => setPaying({ chargeId: c.id, userId })} onChanged={() => void load()}
              actions={(c.createdBy === me.id || me.role === 'admin') && (
                <>
                  <Button variant="ghost" size="sm" icon={<Pencil size={14} />} onClick={() => setForm(c)}>Editar</Button>
                  <Button variant="ghost" size="sm" icon={<Archive size={14} />} onClick={() => setRemoving(c)}>{c.paidCents > 0 ? 'Arquivar' : 'Remover'}</Button>
                </>
              )}
            />
          ))}
        </div>
      )}

      {form && (
        <PurchaseForm
          charge={form === 'new' ? undefined : form} onClose={() => setForm(undefined)}
          onSaved={(message) => { setForm(undefined); setNotice(message ?? ''); void load(); }}
        />
      )}
      {paying && <PayModal preselect={paying} onClose={() => setPaying(undefined)} onPaid={() => { setPaying(undefined); void load(); }} />}
      {removing && (
        <ConfirmModal
          title={removing.paidCents > 0 ? `Arquivar "${removing.title}"?` : `Remover "${removing.title}"?`}
          body={removing.paidCents > 0
            ? 'Já há pagamentos neste item, então ele sai da lista mas o histórico fica guardado.'
            : 'O item some de vez. Ninguém pagou nada nele ainda.'}
          action={removing.paidCents > 0 ? 'Arquivar' : 'Remover'} danger
          onConfirm={async () => { await api.deleteCharge(removing.id); setRemoving(undefined); await load(); }}
          onClose={() => setRemoving(undefined)}
        />
      )}
    </>
  );
}

function PurchaseForm({ charge, onClose, onSaved }: { charge?: Charge; onClose: () => void; onSaved: (message?: string) => void }) {
  const { me } = useMembers();
  const members = useActiveMembers();
  const hasPaid = !!charge && charge.paidCents > 0;
  const [tagIds, setTagIds] = useState<number[]>(charge?.tags.map((t) => t.id) ?? []);
  const [asking, setAsking] = useState(false);
  const scanOn = useScanEnabled();
  const [boleto, setBoleto] = useState<BoletoReading>();

  const [title, setTitle] = useState(charge?.title ?? '');
  const [description, setDescription] = useState(charge?.description ?? '');
  const [icon, setIcon] = useState(charge?.icon ?? 'package');
  const [total, setTotal] = useState(charge ? centsToInput(charge.totalCents) : '');
  const [store, setStore] = useState(charge?.store ?? '');
  const [dueDate, setDueDate] = useState(charge?.dueDate ?? '');
  // Quem recebe: o morador que adiantou o dinheiro. '' = ninguém entre os moradores (ex.: boleto pago direto à empresa).
  const [payee, setPayee] = useState<string>(charge ? String(charge.payeeId ?? '') : String(me.id));
  const [chosen, setChosen] = useState<number[]>(charge ? charge.shares.map((s) => s.userId) : [me.id]);
  const [custom, setCustom] = useState<Record<number, string>>(
    charge ? Object.fromEntries(charge.shares.map((s) => [s.userId, centsToInput(s.amountCents)])) : {},
  );
  // Ao editar uma divisão que já era desigual, mantém os valores em vez de igualar sem avisar.
  const amounts = charge?.shares.map((s) => s.amountCents) ?? [];
  const [useCustom, setUseCustom] = useState(amounts.length > 1 && Math.max(...amounts) - Math.min(...amounts) > 1);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const totalCents = parseBRL(total);
  const customSum = chosen.reduce((s, id) => s + (parseBRL(custom[id] ?? '') ?? 0), 0);
  const customOk = !useCustom || (totalCents !== null && customSum === totalCents);

  /** Preenche o formulário com o que a foto do boleto disse. A pessoa ainda confere tudo antes de criar. */
  const applyBoleto = (r: BoletoReading) => {
    setBoleto(r);
    setError('');
    setTitle(r.title);
    if (r.amountCents) setTotal(centsToInput(r.amountCents));
    if (r.beneficiary) setStore(r.beneficiary);
    if (r.dueDate) setDueDate(r.dueDate);
  };

  const toggle = (id: number) => setChosen((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  // Valor ou divisão mudou? Se já há pagamento, o que foi pago volta como crédito, então pedimos confirmação.
  const originalIds = (charge?.shares.map((s) => s.userId) ?? []).sort((a, b) => a - b);
  const originalCustom = amounts.length > 1 && Math.max(...amounts) - Math.min(...amounts) > 1;
  const divisionChanged = !!charge && (
    JSON.stringify([...chosen].sort((a, b) => a - b)) !== JSON.stringify(originalIds)
    || useCustom !== originalCustom
    || (useCustom && charge.shares.some((s) => parseBRL(custom[s.userId] ?? '') !== s.amountCents)));
  const totalChanged = !!charge && totalCents !== charge.totalCents;
  const moneyChanged = totalChanged || divisionChanged;

  const save = async (release: boolean) => {
    setError('');
    setBusy(true);
    try {
      const text = { title: title.trim(), description: description.trim() || null, icon, store: store.trim() || null, dueDate: dueDate || null, tagIds, payeeId: payee ? Number(payee) : null };
      if (charge) {
        const res = await api.updateCharge(charge.id, {
          ...text,
          ...(totalChanged ? { totalCents: totalCents! } : {}),
          ...(divisionChanged ? { division: division() } : {}),
          ...(release ? { releasePayments: true } : {}),
        });
        onSaved(res.releasedCents > 0
          ? `Item atualizado. ${formatBRL(res.releasedCents)} que já estavam pagos voltaram como crédito; use em "Pagar minha parte".`
          : 'Item atualizado.');
      } else {
        await api.createPurchase({ ...text, totalCents: totalCents!, division: division(), attachmentId: boleto?.attachmentId ?? null });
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
    if (hasPaid && moneyChanged) setAsking(true);
    else void save(false);
  };

  const division = (): Division =>
    useCustom
      ? { shares: chosen.map((userId) => ({ userId, amountCents: parseBRL(custom[userId] ?? '') ?? 0 })) }
      : { participants: chosen };

  const equalPart = totalCents && chosen.length ? Math.floor(totalCents / chosen.length) : 0;

  return (
    <Modal title={charge ? 'Editar item' : 'Novo item'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        {!charge && scanOn && (
          <div className="space-y-2 rounded-2xl border border-dashed border-line p-3">
            {!boleto ? (
              <>
                <ScanButton<BoletoReading> label="Preencher com a foto do boleto ou conta" kind="boleto" block onRead={applyBoleto} onError={setError} />
                <p className="text-xs text-zinc-500">A foto fica guardada no item como comprovante, visível para todos os moradores.</p>
              </>
            ) : (
              <>
                <BoletoNotes reading={boleto} />
                <div className="flex flex-wrap items-center gap-2">
                  <ProofLink attachmentId={boleto.attachmentId} label="Ver a foto" />
                  <Button variant="ghost" size="sm" onClick={() => setBoleto(undefined)}>Tirar a foto do item</Button>
                </div>
              </>
            )}
          </div>
        )}
        <Field label="Nome" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} autoFocus placeholder="Ex.: Geladeira" />
        <Field label="Descrição (opcional)" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />

        <fieldset>
          <legend className="pl-4 text-xs font-medium text-zinc-400">Ícone</legend>
          <div className="mt-2 flex flex-wrap gap-1.5 pl-1">
            {PURCHASE_ICONS.map((name) => (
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
          <MoneyField label="Valor total" value={total} onChange={setTotal} />
          <Field label="Onde comprou" value={store} onChange={(e) => setStore(e.target.value)} maxLength={60} />
        </div>
        <Field label="Vencimento (opcional)" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        <TagPicker selected={tagIds} onChange={setTagIds} />

        <label className="block">
          <span className="pl-4 text-xs font-medium text-zinc-400">Quem recebe (a quem os outros pagam)</span>
          <select
            value={payee} onChange={(e) => setPayee(e.target.value)}
            className="mt-1.5 h-11 w-full rounded-full border border-line bg-card px-4 text-sm text-white"
          >
            {members.map((m) => <option key={m.id} value={m.id}>{m.displayName}{m.id === me.id ? ' (você)' : ''}</option>)}
            <option value="">Ninguém (pago direto à empresa)</option>
          </select>
          <span className="mt-1 block pl-4 text-xs text-zinc-500">Quem adiantou o dinheiro. Os outros moradores veem para quem devem pagar a parte deles.</span>
        </label>

        <fieldset className="space-y-2">
          <legend className="pl-4 text-xs font-medium text-zinc-400">Quem divide</legend>
          <ul className="space-y-1.5">
            {members.map((m) => {
              const on = chosen.includes(m.id);
              return (
                <li key={m.id} className={cx('flex items-center gap-3 rounded-2xl border px-3 py-2', on ? 'border-blue-500/50 bg-blue-500/5' : 'border-line')}>
                  <label className="flex flex-1 cursor-pointer items-center gap-3">
                    <input type="checkbox" checked={on} onChange={() => toggle(m.id)} className="accent-blue-500" />
                    <Avatar name={m.displayName} color={m.color} size="sm" />
                    <span className="text-sm text-zinc-200">{m.displayName}{m.id === me.id && ' (você)'}</span>
                  </label>
                  {on && (useCustom ? (
                    <input
                      aria-label={`Parte de ${m.displayName}`} inputMode="decimal" placeholder="0,00"
                      value={custom[m.id] ?? ''} onChange={(e) => setCustom({ ...custom, [m.id]: e.target.value })}
                      className="h-8 w-24 rounded-full border border-line bg-card px-3 text-right text-sm text-white"
                    />
                  ) : equalPart > 0 && <span className="text-sm text-zinc-500">{formatBRL(equalPart)}</span>)}
                </li>
              );
            })}
          </ul>
          <label className="flex cursor-pointer items-center gap-2 pl-4 pt-1 text-sm text-zinc-400">
            <input type="checkbox" checked={useCustom} onChange={(e) => setUseCustom(e.target.checked)} className="accent-blue-500" />
            Dividir em valores diferentes
          </label>
          {useCustom && totalCents !== null && !customOk && (
            <p className="pl-4 text-xs text-orange-400">As partes somam {formatBRL(customSum)}; o total é {formatBRL(totalCents)}.</p>
          )}
        </fieldset>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy && !asking} disabled={!title.trim() || !totalCents || chosen.length === 0 || !customOk} className="w-full">
          {charge ? 'Salvar' : 'Criar item'}
        </Button>
      </form>
      {asking && charge && (
        <Modal title="Este item já tem pagamentos" onClose={() => setAsking(false)}>
          <div className="space-y-4">
            <p className="text-sm text-zinc-400">
              Já foram pagos {formatBRL(charge.paidCents)}. Ao mudar o valor ou a divisão, esses pagamentos saem do item e voltam como crédito de quem pagou.
              Depois cada um usa o crédito em "Pagar minha parte".
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setAsking(false)}>Voltar</Button>
              <Button loading={busy} onClick={() => void save(true)}>Mudar e devolver como crédito</Button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
