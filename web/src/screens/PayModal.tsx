import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, errorMessage, type Charge, type ComprovanteReading, type PaymentMethod } from '../api.ts';
import { useMembers } from '../members.tsx';
import { capFirst, centsToInput, formatBRL, formatDate, methodLabel, monthLabel, parseBRL, todayIso } from '../money.ts';
import { Alert, Button, Field, Modal, MoneyField, Select, cx } from '../ui.tsx';
import { ComprovanteNotes, ScanButton, useScanEnabled } from './Proof.tsx';

type Mode = 'auto' | 'manual' | 'credit' | 'useCredit';

/** Quando é: "Novembro de 2026" para conta fixa; "Compra" (com o vencimento, se houver) para compra. */
/** Observação do pagamento a partir do comprovante lido (para quem, e a mensagem do pagador). */
function comprovanteNote(r: ComprovanteReading | undefined): string | null {
  if (!r) return null;
  const text = [r.recipientName ? `Para ${r.recipientName}` : '', r.description ?? ''].filter(Boolean).join(' — ');
  return text ? text.slice(0, 200) : null;
}

export function chargeWhen(c: Charge): string {
  if (c.competence) return capFirst(monthLabel(c.competence));
  return c.dueDate ? `Compra, vence ${formatDate(c.dueDate)}` : 'Compra';
}

/** "Aluguel · novembro de 2026" para conta fixa; "Sofá · compra" (com vencimento, se houver) para compra. */
export function chargeLabel(c: Charge): string {
  if (c.competence) return `${c.title} · ${monthLabel(c.competence)}`;
  return c.dueDate ? `${c.title} · compra, vence ${formatDate(c.dueDate)}` : `${c.title} · compra`;
}

/** Pagamento em qualquer modo. `preselect` abre já com aquele item marcado; com crédito guardado, abre em "usar crédito". */
export function PayModal({ preselect, onClose, onPaid }: {
  preselect?: { chargeId: number; userId: number };
  onClose: () => void;
  onPaid: () => void;
}) {
  const { me, byId } = useMembers();
  const [charges, setCharges] = useState<Charge[]>();
  const [credit, setCredit] = useState(0);
  const [mode, setMode] = useState<Mode>(preselect ? 'manual' : 'auto');
  const [amount, setAmount] = useState('');
  const [amountTouched, setAmountTouched] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('pix');
  const [paidAt, setPaidAt] = useState(todayIso());
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const scanOn = useScanEnabled();
  const [comprovante, setComprovante] = useState<ComprovanteReading>();

  useEffect(() => {
    Promise.all([api.openCharges(), api.balances()]).then(([open, balances]) => {
      setCharges(open.charges);
      setCredit(balances.myCreditCents);
      if (!preselect) return;
      const share = open.charges.find((c) => c.id === preselect.chargeId)?.shares.find((s) => s.userId === preselect.userId);
      if (!share) return;
      const key = `${preselect.chargeId}:${preselect.userId}`;
      if (balances.myCreditCents > 0 && preselect.userId === me.id) {
        // Já tem crédito guardado: o caminho natural é gastar ele primeiro.
        setMode('useCredit');
        setPicked({ [key]: centsToInput(Math.min(balances.myCreditCents, share.remainingCents)) });
      } else {
        setPicked({ [key]: centsToInput(share.remainingCents) });
        setAmount(centsToInput(share.remainingCents));
      }
    }).catch((err) => setError(errorMessage(err)));
  }, [preselect, me.id]);

  const rows = useMemo(
    () => (charges ?? []).flatMap((c) => c.shares.filter((s) => s.remainingCents > 0).map((s) => ({ charge: c, share: s }))),
    [charges],
  );
  const visibleRows = mode === 'useCredit' ? rows.filter((r) => r.share.userId === me.id) : rows;
  const myOpen = rows.filter((r) => r.share.userId === me.id).reduce((sum, r) => sum + r.share.remainingCents, 0);
  const pickedTotal = Object.values(picked).reduce((sum, v) => sum + (parseBRL(v) ?? 0), 0);
  const pickingMode = mode === 'manual' || mode === 'useCredit';
  const amountCents = parseBRL(amount) ?? (mode === 'manual' ? pickedTotal : 0);

  const modes: { id: Mode; title: string; hint: string }[] = [
    ...(credit > 0 ? [{ id: 'useCredit' as const, title: 'Usar meu crédito', hint: `Você tem ${formatBRL(credit)} guardados. Não sai dinheiro novo.` }] : []),
    { id: 'auto', title: 'Abater das minhas contas', hint: 'Da que vence primeiro para a última.' },
    { id: 'manual', title: 'Escolher onde abater', hint: 'Em itens específicos, meus ou de outra pessoa.' },
    { id: 'credit', title: 'Guardar como crédito', hint: 'Fica guardado para usar quando quiser.' },
  ];

  const setPick = (key: string, value: string) => {
    const next = { ...picked, [key]: value };
    setPicked(next);
    if (mode === 'manual' && !amountTouched) {
      const sum = Object.values(next).reduce((s, v) => s + (parseBRL(v) ?? 0), 0);
      setAmount(sum > 0 ? centsToInput(sum) : '');
    }
  };

  const changeMode = (next: Mode) => {
    setMode(next);
    setError('');
    // Em "usar crédito" só vale a parte da própria pessoa.
    if (next === 'useCredit') setPicked((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => k.endsWith(`:${me.id}`))));
  };

  const surplus = mode === 'credit' ? amountCents : mode === 'manual' ? Math.max(0, amountCents - pickedTotal) : mode === 'auto' ? Math.max(0, amountCents - myOpen) : 0;

  const allocations = () => Object.entries(picked).flatMap(([key, v]) => {
    const cents = parseBRL(v);
    if (!cents) return [];
    const [chargeId, userId] = key.split(':').map(Number) as [number, number];
    return [{ chargeId, beneficiaryId: userId, amountCents: cents }];
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (mode === 'useCredit') {
        await api.useCredit(allocations().map(({ chargeId, amountCents }) => ({ chargeId, amountCents })));
      } else {
        await api.pay({
          amountCents, method, paidAt, mode, allocations: mode === 'manual' ? allocations() : [],
          note: comprovanteNote(comprovante), attachmentId: comprovante?.attachmentId ?? null,
        });
      }
      onPaid();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  /** Preenche o pagamento com o que o comprovante disse; se um único item em aberto tem exatamente esse valor, já escolhe ele. */
  const applyComprovante = (r: ComprovanteReading) => {
    setComprovante(r);
    setError('');
    if (r.method) setMethod(r.method);
    if (r.paidOn) setPaidAt(r.paidOn);
    if (r.amountCents) {
      setAmount(centsToInput(r.amountCents));
      setAmountTouched(true);
      const matches = rows.filter((x) => x.share.userId === me.id && x.share.remainingCents === r.amountCents);
      if (matches.length === 1) {
        setMode('manual');
        setPicked({ [`${matches[0]!.charge.id}:${me.id}`]: centsToInput(r.amountCents) });
      } else if (mode === 'useCredit') {
        changeMode('auto');
      }
    }
  };

  const overCredit = mode === 'useCredit' && pickedTotal > credit;
  const canSubmit = mode === 'useCredit' ? pickedTotal > 0 && !overCredit : amountCents > 0 && (mode !== 'manual' || pickedTotal > 0);

  return (
    <Modal title={mode === 'useCredit' ? 'Pagar com crédito' : 'Registrar pagamento'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="sr-only">Como pagar</legend>
          {modes.map((m) => (
            <label
              key={m.id}
              className={cx('flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors', mode === m.id ? 'border-blue-500/60 bg-blue-500/5' : 'border-line hover:border-zinc-600')}
            >
              <input type="radio" name="mode" checked={mode === m.id} onChange={() => changeMode(m.id)} className="mt-1 accent-blue-500" />
              <span>
                <span className="block text-sm font-medium text-white">{m.title}</span>
                <span className="block text-xs text-zinc-500">{m.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {scanOn && mode !== 'useCredit' && (
          <div className="space-y-2 rounded-2xl border border-dashed border-line p-3">
            <ScanButton<ComprovanteReading> label={comprovante ? 'Ler outro comprovante' : 'Preencher com a foto do comprovante'} kind="comprovante" block onRead={applyComprovante} onError={setError} />
            {comprovante ? <ComprovanteNotes reading={comprovante} /> : (
              <p className="text-xs text-zinc-500">Pix, transferência ou pagamento de boleto. A foto fica guardada como comprovante, visível para todos.</p>
            )}
          </div>
        )}

        {mode !== 'useCredit' && (
          <MoneyField
            label="Valor pago"
            value={amount}
            onChange={(v) => { setAmount(v); setAmountTouched(true); }}
            hint={mode === 'auto' ? `Você tem ${formatBRL(myOpen)} em aberto.` : undefined}
          />
        )}

        {pickingMode && (
          <div className="space-y-2">
            <p className="pl-4 text-xs font-medium text-zinc-400">
              {mode === 'useCredit' ? `Quanto do crédito vai em cada item (sobram ${formatBRL(Math.max(0, credit - pickedTotal))})` : 'Quanto vai em cada item'}
            </p>
            {!charges ? <p className="pl-4 text-sm text-zinc-500">Carregando…</p> : visibleRows.length === 0 ? (
              <p className="pl-4 text-sm text-zinc-500">Não há nada em aberto.</p>
            ) : (
              <ul className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
                {visibleRows.map(({ charge, share }) => {
                  const key = `${charge.id}:${share.userId}`;
                  const owner = byId(share.userId);
                  return (
                    <li key={key} className="flex items-center gap-3 rounded-2xl bg-black/20 py-2 pl-4 pr-2">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm text-zinc-200">{charge.title}</p>
                        <p className="text-xs text-zinc-500">
                          <span className="text-zinc-400">{chargeWhen(charge)}</span>
                          {' · '}{share.userId === me.id ? 'sua parte' : `parte de ${owner?.displayName ?? '—'}`}
                          {' · '}falta {formatBRL(share.remainingCents)}
                        </p>
                      </div>
                      <input
                        aria-label={`Valor em ${chargeLabel(charge)}`}
                        inputMode="decimal"
                        placeholder="0,00"
                        value={picked[key] ?? ''}
                        onChange={(e) => setPick(key, e.target.value)}
                        className="h-9 w-24 rounded-full border border-line bg-card px-3 text-right text-sm text-white"
                      />
                    </li>
                  );
                })}
              </ul>
            )}
            {overCredit && <p className="pl-4 text-xs text-red-400">O total passa do seu crédito de {formatBRL(credit)}.</p>}
          </div>
        )}

        {mode !== 'useCredit' && (
          <div className="grid grid-cols-2 gap-3">
            <Select label="Forma" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {(['pix', 'credito', 'debito', 'dinheiro', 'boleto', 'transferencia'] as const).map((m) => (
                <option key={m} value={m}>{methodLabel(m)}</option>
              ))}
            </Select>
            <Field label="Data" type="date" value={paidAt} max={todayIso()} onChange={(e) => setPaidAt(e.target.value)} />
          </div>
        )}

        {surplus > 0 && amountCents > 0 && (
          <Alert tone="blue">{formatBRL(surplus)} ficam como crédito. Você usa depois em "Pagar minha parte", e ele abate sozinho as próximas contas fixas.</Alert>
        )}
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} disabled={!canSubmit || (mode !== 'useCredit' && !paidAt)} className="w-full">
          {mode === 'useCredit' ? `Usar ${pickedTotal > 0 ? formatBRL(pickedTotal) : 'crédito'}` : `Registrar ${amountCents > 0 ? formatBRL(amountCents) : ''}`}
        </Button>
      </form>
    </Modal>
  );
}
