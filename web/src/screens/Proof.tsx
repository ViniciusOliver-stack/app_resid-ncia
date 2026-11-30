import { FileCheck2, ImageUp, ScanLine } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage, type BoletoReading, type Charge, type ComprovanteReading } from '../api.ts';
import { ACCEPT_DOCS, prepareFile } from '../image.ts';
import { useMembers } from '../members.tsx';
import { formatBRL, formatDate } from '../money.ts';
import { Alert, Button, Modal } from '../ui.tsx';

const PHOTO_CHARS = 900_000; // ~675 KB: a foto fica guardada no banco, então não adianta ser enorme

/** A leitura por foto está ligada no servidor? (guardado: a resposta não muda durante a sessão) */
let scanEnabledCache: boolean | undefined;
export function useScanEnabled(): boolean {
  const [enabled, setEnabled] = useState(scanEnabledCache ?? false);
  useEffect(() => {
    if (scanEnabledCache !== undefined) return;
    api.scanStatus().then((r) => { scanEnabledCache = r.enabled; setEnabled(r.enabled); }).catch(() => undefined);
  }, []);
  return enabled;
}

/** Botão que abre a câmera/galeria, reduz a foto e entrega o resultado da leitura. */
export function ScanButton<T>({ label, kind, onRead, onError, variant = 'secondary', size = 'md', block }: {
  label: string;
  kind: 'boleto' | 'comprovante';
  onRead: (reading: T) => void;
  onError: (message: string) => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'sm' | 'md';
  block?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const photo = await prepareFile(file, PHOTO_CHARS);
      const reading = kind === 'boleto' ? await api.scanBoleto(photo) : await api.scanComprovante(photo);
      onRead(reading as T);
    } catch (err) {
      onError(errorMessage(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <>
      <input ref={input} type="file" accept={ACCEPT_DOCS} className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
      <Button
        variant={variant} size={size} loading={busy} icon={<ScanLine size={size === 'sm' ? 14 : 16} />}
        className={block ? 'w-full' : undefined} onClick={() => input.current?.click()}
      >
        {busy ? 'Lendo…' : label}
      </Button>
    </>
  );
}

/** Botão "Ver boleto/comprovante" que abre a foto guardada. Todos os moradores veem. */
export function ProofLink({ attachmentId, label, size = 'sm' }: { attachmentId: number; label: string; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  const [pdf, setPdf] = useState(false); // a imagem não carregou: é um PDF
  const url = `/api/attachments/${attachmentId}`;
  return (
    <>
      <Button variant="ghost" size={size} icon={<FileCheck2 size={14} />} onClick={() => setOpen(true)}>{label}</Button>
      {open && (
        <Modal title={label} onClose={() => setOpen(false)} wide>
          <div className="space-y-3">
            <div className="max-h-[70vh] overflow-auto rounded-2xl border border-line bg-black">
              {pdf ? (
                <p className="p-6 text-center text-sm text-zinc-300">Este comprovante é um PDF. Use o link abaixo para abrir.</p>
              ) : (
                <img src={url} alt={label} onError={() => setPdf(true)} className="mx-auto block max-w-full" />
              )}
            </div>
            <a href={url} target="_blank" rel="noreferrer" className="inline-block text-sm text-blue-400 hover:underline">{pdf ? 'Abrir o PDF' : 'Abrir em tamanho real'}</a>
          </div>
        </Modal>
      )}
    </>
  );
}

/** Resumo do que a leitura do boleto achou, com os avisos que importam. */
export function BoletoNotes({ reading }: { reading: BoletoReading }) {
  return (
    <div className="space-y-2">
      {reading.fromCode ? (
        <Alert tone="green">Valor e vencimento conferidos pelo código de barras. Confira só o nome e a divisão.</Alert>
      ) : (
        <Alert tone="blue">Li a foto. Confira o valor e a data: a leitura de imagem pode errar.</Alert>
      )}
      {reading.codeInvalid && <Alert tone="orange">O código de barras da foto não bateu (dígito verificador). Use o valor com cautela e confira no boleto.</Alert>}
      {reading.amountCents === null && <Alert tone="orange">Não consegui ler o valor. Preencha à mão.</Alert>}
    </div>
  );
}

/** Anexa a foto do boleto a uma cobrança que já existe. Mostra o que foi lido ao lado do que está cadastrado. */
export function AttachBoletoModal({ charge, onClose, onDone }: { charge: Charge; onClose: () => void; onDone: (message: string) => void }) {
  const [reading, setReading] = useState<BoletoReading>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!reading) return;
    setBusy(true);
    setError('');
    try {
      await api.attachToCharge(charge.id, reading.attachmentId);
      onDone(`Boleto anexado a ${charge.title}.`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const valueDiffers = reading?.amountCents != null && reading.amountCents !== charge.totalCents;
  const dateDiffers = reading?.dueDate != null && charge.dueDate != null && reading.dueDate !== charge.dueDate;

  return (
    <Modal title={charge.attachmentId ? 'Trocar o boleto' : 'Anexar boleto'} onClose={onClose}>
      <div className="space-y-4">
        {!reading ? (
          <>
            <p className="text-sm text-zinc-400">
              Fotografe o boleto ou a conta, ou escolha o PDF. O arquivo fica guardado e todos os moradores conseguem abrir, como comprovante.
            </p>
            {error && <Alert>{error}</Alert>}
            <ScanButton<BoletoReading> label="Tirar ou escolher foto" kind="boleto" block variant="primary" onRead={setReading} onError={setError} />
            <p className="text-xs text-zinc-500">A foto é enviada ao Google (Gemini) para a leitura. Evite fotografar dados de cartão.</p>
          </>
        ) : (
          <>
            <dl className="space-y-2 rounded-2xl border border-line bg-card p-3 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-zinc-500">Valor no boleto</dt><dd className={valueDiffers ? 'font-semibold text-orange-400' : 'text-white'}>{reading.amountCents != null ? formatBRL(reading.amountCents) : '—'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-zinc-500">Valor cadastrado</dt><dd className="text-zinc-300">{formatBRL(charge.totalCents)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-zinc-500">Vencimento no boleto</dt><dd className={dateDiffers ? 'font-semibold text-orange-400' : 'text-white'}>{reading.dueDate ? formatDate(reading.dueDate) : '—'}</dd></div>
              {charge.dueDate && <div className="flex justify-between gap-3"><dt className="text-zinc-500">Vencimento cadastrado</dt><dd className="text-zinc-300">{formatDate(charge.dueDate)}</dd></div>}
            </dl>
            <BoletoNotes reading={reading} />
            {(valueDiffers || dateDiffers) && (
              <Alert tone="orange">Os dados do boleto são diferentes dos cadastrados. A foto será anexada mesmo assim; para corrigir o valor ou a data, edite o item.</Alert>
            )}
            {error && <Alert>{error}</Alert>}
            <div className="flex gap-3">
              <Button variant="secondary" onClick={() => setReading(undefined)}>Outra foto</Button>
              <Button className="flex-1" loading={busy} icon={<ImageUp size={16} />} onClick={() => void save()}>Anexar este boleto</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** O que o comprovante diz de quem pagou e para quem. */
export function ComprovanteNotes({ reading }: { reading: ComprovanteReading }) {
  const { me } = useMembers();
  const payer = reading.payerName?.trim();
  const sameName = payer && me.displayName && payer.toLowerCase().includes(me.displayName.split(' ')[0]!.toLowerCase());
  return (
    <div className="space-y-2">
      <Alert tone="blue">
        Li o comprovante{reading.recipientName ? <>: pagamento para <strong>{reading.recipientName}</strong></> : ''}. Confira o valor e a data.
      </Alert>
      {payer && !sameName && <Alert tone="orange">O pagador no comprovante é “{payer}”, diferente do seu nome. Registre só se o pagamento é seu.</Alert>}
      {reading.amountCents === null && <Alert tone="orange">Não consegui ler o valor. Preencha à mão.</Alert>}
    </div>
  );
}
