import { ArrowRight, HandCoins, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type Debt, type Payment, type Settlement } from '../api.ts';
import { useMembers } from '../members.tsx';
import { centsToInput, formatBRL, formatDate, methodLabel, parseBRL } from '../money.ts';
import { Alert, Avatar, Badge, Button, Card, ConfirmModal, EmptyState, Field, Modal, MoneyField, PageHeader, Wait } from '../ui.tsx';
import { PayModal } from './PayModal.tsx';
import { ProofLink } from './Proof.tsx';

export function Settle() {
  const { me, byId } = useMembers();
  const [debts, setDebts] = useState<Debt[]>();
  const [credit, setCredit] = useState(0);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState(false);
  const [transfer, setTransfer] = useState<Debt>();
  const [undo, setUndo] = useState<{ kind: 'payment' | 'settlement'; id: number; label: string }>();

  const load = useCallback(async () => {
    try {
      const [b, p, s] = await Promise.all([api.balances(), api.payments(me.role === 'admin' ? undefined : me.id), api.settlements()]);
      setDebts(b.debts);
      setCredit(b.myCreditCents);
      setPayments(p.payments);
      setSettlements(s.settlements);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [me.id, me.role]);
  useEffect(() => void load(), [load]);

  const who = (id: number) => byId(id)?.displayName ?? '—';
  const person = (id: number, size: 'sm' | 'md' = 'md') => <Avatar name={who(id)} color={byId(id)?.color ?? ''} size={size} />;
  const mine = debts?.filter((d) => d.fromId === me.id || d.toId === me.id) ?? [];
  const others = debts?.filter((d) => d.fromId !== me.id && d.toId !== me.id) ?? [];

  const debtRow = (d: Debt) => (
    <li key={`${d.fromId}-${d.toId}`} className="flex flex-wrap items-center gap-3 rounded-2xl bg-black/20 px-4 py-3">
      {person(d.fromId)}
      <ArrowRight size={16} strokeWidth={1.75} className="text-zinc-600" aria-label="deve a" />
      {person(d.toId)}
      <p className="min-w-0 flex-1 text-sm text-zinc-300">
        <span className="font-medium text-white">{d.fromId === me.id ? 'Você' : who(d.fromId)}</span> deve a{' '}
        <span className="font-medium text-white">{d.toId === me.id ? 'você' : who(d.toId)}</span>
      </p>
      <span className="font-semibold text-white">{formatBRL(d.cents)}</span>
      {d.fromId === me.id && (
        <Button size="sm" onClick={() => setTransfer(d)}>Registrar repasse</Button>
      )}
    </li>
  );

  return (
    <>
      <PageHeader
        title="Acerto"
        subtitle="Quem deve a quem na casa, seu crédito e o histórico de pagamentos."
        action={<Button icon={<Plus size={16} />} onClick={() => setPaying(true)}>Registrar pagamento</Button>}
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <h2 className="mb-4 font-medium text-white">Quem deve a quem</h2>
          {!debts ? <Wait error={error} onRetry={load} rows={2} /> : debts.length === 0 ? (
            <EmptyState icon={<HandCoins size={28} strokeWidth={1.5} />} title="Tudo certo entre vocês">
              Quando alguém pagar a parte de outro morador, o saldo aparece aqui.
            </EmptyState>
          ) : (
            <ul className="space-y-2">
              {mine.map(debtRow)}
              {others.length > 0 && mine.length > 0 && <li className="px-1 pt-2 text-xs text-zinc-600">Entre os outros moradores</li>}
              {others.map(debtRow)}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="mb-1 font-medium text-white">Seu crédito</h2>
          <p className="text-3xl font-semibold tracking-tight text-white">{formatBRL(credit)}</p>
          <p className="mt-2 text-sm text-zinc-500">
            {credit > 0 ? 'Abate sozinho as próximas cobranças em que você participa.' : 'Pagou a mais ou antecipou algo? O que sobrar fica aqui para os próximos meses.'}
          </p>
        </Card>
      </div>

      <section aria-label="Pagamentos" className="mt-8">
        <h2 className="mb-3 text-sm font-medium text-zinc-400">{me.role === 'admin' ? 'Pagamentos da casa' : 'Seus pagamentos'}</h2>
        {payments.length === 0 ? <p className="text-sm text-zinc-600">Nenhum pagamento registrado.</p> : (
          <ul className="space-y-2">
            {payments.map((p) => (
              <li key={p.id} className="flex items-start gap-3 rounded-2xl border border-line bg-card px-4 py-3">
                {person(p.payerId, 'sm')}
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-white">
                    {formatBRL(p.amountCents)} <span className="text-zinc-500">· {who(p.payerId)} · {methodLabel(p.method)} · {formatDate(p.paidAt)}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {p.allocations.length === 0 ? 'Tudo como crédito' : p.allocations.map((a) => `${a.title}${a.beneficiaryId !== p.payerId ? ` (parte de ${who(a.beneficiaryId)})` : ''}: ${formatBRL(a.amountCents)}`).join(' · ')}
                  </p>
                  {p.note && <p className="mt-0.5 text-xs text-zinc-500">{p.note}</p>}
                  {p.creditCents > 0 && p.allocations.length > 0 && <Badge tone="blue">{formatBRL(p.creditCents)} de crédito</Badge>}
                  {p.attachmentId && <div className="mt-1"><ProofLink attachmentId={p.attachmentId} label="Ver comprovante" /></div>}
                </div>
                {(p.payerId === me.id || me.role === 'admin') && (
                  <button
                    type="button" aria-label="Desfazer pagamento" title="Desfazer"
                    onClick={() => setUndo({ kind: 'payment', id: p.id, label: `o pagamento de ${formatBRL(p.amountCents)}` })}
                    className="grid size-8 place-items-center rounded-full text-zinc-600 hover:bg-white/5 hover:text-red-400"
                  >
                    <Trash2 size={15} strokeWidth={1.75} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {settlements.length > 0 && (
        <section aria-label="Repasses" className="mt-8">
          <h2 className="mb-3 text-sm font-medium text-zinc-400">Repasses entre moradores</h2>
          <ul className="space-y-2">
            {settlements.map((s) => (
              <li key={s.id} className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-sm">
                {person(s.fromId, 'sm')}
                <span className="min-w-0 flex-1 text-zinc-300">
                  {who(s.fromId)} repassou <span className="text-white">{formatBRL(s.amountCents)}</span> a {who(s.toId)}
                  <span className="text-zinc-500"> · {formatDate(s.settledOn)}</span>
                </span>
                <button
                  type="button" aria-label="Desfazer repasse" title="Desfazer"
                  onClick={() => setUndo({ kind: 'settlement', id: s.id, label: `o repasse de ${formatBRL(s.amountCents)}` })}
                  className="grid size-8 place-items-center rounded-full text-zinc-600 hover:bg-white/5 hover:text-red-400"
                >
                  <Trash2 size={15} strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {paying && <PayModal onClose={() => setPaying(false)} onPaid={() => { setPaying(false); void load(); }} />}
      {transfer && <TransferModal debt={transfer} onClose={() => setTransfer(undefined)} onDone={() => { setTransfer(undefined); void load(); }} />}
      {undo && (
        <ConfirmModal
          title="Desfazer?" body={`Vamos apagar ${undo.label}. Os saldos voltam ao que eram antes.`} action="Desfazer" danger
          onConfirm={async () => {
            await (undo.kind === 'payment' ? api.deletePayment(undo.id) : api.deleteSettlement(undo.id));
            setUndo(undefined);
            await load();
          }}
          onClose={() => setUndo(undefined)}
        />
      )}
    </>
  );
}

function TransferModal({ debt, onClose, onDone }: { debt: Debt; onClose: () => void; onDone: () => void }) {
  const { byId } = useMembers();
  const [amount, setAmount] = useState(centsToInput(debt.cents));
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const cents = parseBRL(amount);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!cents) return;
    setBusy(true);
    setError('');
    try {
      await api.settle(debt.toId, cents, note.trim() || null);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title={`Repasse a ${byId(debt.toId)?.displayName ?? ''}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-zinc-400">Registre o dinheiro que você já passou para {byId(debt.toId)?.displayName}. Você deve {formatBRL(debt.cents)}.</p>
        <MoneyField label="Valor repassado" value={amount} onChange={setAmount} autoFocus />
        <Field label="Observação (opcional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} disabled={!cents} className="w-full">Registrar repasse</Button>
      </form>
    </Modal>
  );
}
