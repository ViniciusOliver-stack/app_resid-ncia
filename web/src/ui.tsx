import { Check, ChevronLeft, ChevronRight, Copy, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

export const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');

// ───────────── Botão

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  loading?: boolean;
  icon?: ReactNode;
};

const BUTTON_VARIANTS = {
  primary: 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-500 hover:to-indigo-500 shadow-lg shadow-indigo-950/40',
  secondary: 'bg-card text-zinc-200 border border-line hover:bg-card-hover',
  ghost: 'text-zinc-400 hover:text-white hover:bg-white/5',
  danger: 'bg-red-500/10 text-red-400 hover:bg-red-500/20',
};

export function Button({ variant = 'primary', size = 'md', loading, icon, children, className, disabled, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        // Em telas de toque, alvos maiores (mínimo recomendado: ~40-44px).
        size === 'sm' ? 'h-8 px-3.5 text-xs pointer-coarse:h-10 pointer-coarse:px-4' : 'h-10 px-5 text-sm pointer-coarse:h-12',
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 size={16} strokeWidth={1.75} className="animate-spin" /> : icon}
      {children}
    </button>
  );
}

// ───────────── Campos

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string; error?: string };

export function Field({ label, hint, error, className, id, ...rest }: FieldProps) {
  const auto = useId();
  const fieldId = id ?? auto;
  const note = error ?? hint;
  return (
    <div className="space-y-1.5">
      <label htmlFor={fieldId} className="block pl-4 text-xs font-medium text-zinc-400">{label}</label>
      <input
        id={fieldId}
        aria-invalid={!!error}
        aria-describedby={note ? `${fieldId}-note` : undefined}
        className={cx(
          'h-11 w-full rounded-full border bg-card px-4 text-sm text-white placeholder:text-zinc-600 transition-colors',
          error ? 'border-red-500/60' : 'border-line hover:border-zinc-600',
          className,
        )}
        {...rest}
      />
      {note && <p id={`${fieldId}-note`} className={cx('pl-4 text-xs', error ? 'text-red-400' : 'text-zinc-500')}>{note}</p>}
    </div>
  );
}

export function PasswordField(props: Omit<FieldProps, 'type'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Field {...props} type={visible ? 'text' : 'password'} className="pr-12" />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
        className="absolute right-2 top-[26px] grid size-9 place-items-center rounded-full text-zinc-500 hover:text-white"
      >
        {visible ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}
      </button>
    </div>
  );
}

export function Select({ label, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block pl-4 text-xs font-medium text-zinc-400">{label}</label>
      <select id={id} className="h-11 w-full rounded-full border border-line bg-card px-4 text-sm text-white hover:border-zinc-600" {...rest}>
        {children}
      </select>
    </div>
  );
}

// ───────────── Etiquetas, avatar, cartão

const BADGE_TONES = {
  green: 'bg-green-500/10 text-green-400',
  orange: 'bg-orange-500/10 text-orange-400',
  red: 'bg-red-500/10 text-red-400',
  blue: 'bg-blue-500/10 text-blue-400',
  zinc: 'bg-white/5 text-zinc-400',
};

export function Badge({ tone = 'zinc', children }: { tone?: keyof typeof BADGE_TONES; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium', BADGE_TONES[tone])}>{children}</span>;
}

export const AVATAR_COLORS: Record<string, string> = {
  blue: 'bg-blue-500',
  purple: 'bg-purple-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  cyan: 'bg-cyan-500',
  orange: 'bg-orange-500',
  teal: 'bg-teal-500',
};

export function Avatar({ name, color, size = 'md' }: { name: string; color: string; size?: 'sm' | 'md' | 'lg' }) {
  const dims = { sm: 'size-6 text-[10px]', md: 'size-8 text-xs', lg: 'size-10 text-sm' }[size];
  return (
    <span aria-hidden className={cx('grid shrink-0 place-items-center rounded-full font-semibold text-white', dims, AVATAR_COLORS[color] ?? 'bg-zinc-600')}>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cx('rounded-3xl border border-line bg-card p-5', className)}>{children}</section>;
}

export function Alert({ tone = 'red', children }: { tone?: 'red' | 'orange' | 'blue' | 'green'; children: ReactNode }) {
  return <p role={tone === 'red' ? 'alert' : 'status'} className={cx('rounded-2xl px-4 py-3 text-sm', BADGE_TONES[tone])}>{children}</p>;
}

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

// ───────────── Dinheiro, progresso e mês

export function MoneyField({ value, onChange, ...rest }: Omit<FieldProps, 'type' | 'inputMode' | 'value' | 'onChange'> & { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative">
      <Field {...rest} value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" placeholder="0,00" className="pl-11" />
      <span aria-hidden className="pointer-events-none absolute left-4 top-[34px] text-sm text-zinc-500">R$</span>
    </div>
  );
}

export function ProgressBar({ percent, tone = 'blue', label }: { percent: number; tone?: 'blue' | 'green' | 'red'; label: string }) {
  const clamped = Math.max(0, Math.min(100, percent));
  const fill = { blue: 'from-blue-600 to-indigo-600', green: 'from-green-600 to-emerald-500', red: 'from-red-600 to-rose-500' }[tone];
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(clamped)} aria-valuemin={0} aria-valuemax={100} className="h-2 overflow-hidden rounded-full bg-white/10">
      <div className={cx('h-full rounded-full bg-gradient-to-r transition-[width] duration-500', fill)} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function MonthNav({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext: () => void }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-full border border-line bg-card p-1">
      <button type="button" onClick={onPrev} aria-label="Mês anterior" className="grid size-8 place-items-center rounded-full text-zinc-400 hover:bg-white/5 hover:text-white">
        <ChevronLeft size={16} strokeWidth={1.75} />
      </button>
      <span className="min-w-36 text-center text-sm text-white">{label}</span>
      <button type="button" onClick={onNext} aria-label="Próximo mês" className="grid size-8 place-items-center rounded-full text-zinc-400 hover:bg-white/5 hover:text-white">
        <ChevronRight size={16} strokeWidth={1.75} />
      </button>
    </div>
  );
}

/** Esqueleto de carregamento: mantém o espaço da tela para o conteúdo não "pular" quando chega. */
export function Loading({ rows = 3, grid = false }: { rows?: number; grid?: boolean }) {
  return (
    <div role="status" aria-live="polite" className={cx(grid ? 'grid grid-cols-1 gap-4 lg:grid-cols-2' : 'space-y-3')}>
      <span className="sr-only">Carregando…</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={cx('animate-pulse rounded-3xl border border-line bg-card', grid ? 'h-44' : 'h-16')} />
      ))}
    </div>
  );
}

/**
 * Espera da primeira carga de uma tela: esqueleto enquanto carrega; se falhar, o erro já aparece
 * no aviso da própria tela, então aqui só entra o botão de tentar de novo.
 */
export function Wait({ error, onRetry, rows, grid }: { error: string; onRetry: () => void; rows?: number; grid?: boolean }) {
  if (!error) return <Loading rows={rows} grid={grid} />;
  return <div className="py-6 text-center"><Button variant="secondary" size="sm" onClick={onRetry}>Tentar de novo</Button></div>;
}

/** Erro de uma tela inteira, com a opção de tentar de novo. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="grid place-items-center rounded-3xl border border-red-500/20 bg-red-500/5 py-12 text-center">
      <p className="text-sm font-medium text-white">Não deu para carregar</p>
      <p className="mt-1 max-w-sm text-sm text-zinc-400">{message}</p>
      {onRetry && <Button variant="secondary" size="sm" onClick={onRetry} className="mt-4">Tentar de novo</Button>}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="grid place-items-center rounded-3xl border border-dashed border-line px-6 py-14 text-center">
      <span className="mb-3 text-zinc-600">{icon}</span>
      <p className="text-sm font-medium text-white">{title}</p>
      {children && <p className="mt-1 max-w-sm text-sm text-zinc-500">{children}</p>}
    </div>
  );
}

/** Pessoas num mesmo bloco, sobrepostas; o título lista os nomes para quem usa leitor de tela. */
export function AvatarStack({ people }: { people: { name: string; color: string }[] }) {
  return (
    <span className="flex -space-x-2" title={people.map((p) => p.name).join(', ')}>
      {people.map((p) => (
        <span key={p.name} className="rounded-full ring-2 ring-card"><Avatar name={p.name} color={p.color} size="sm" /></span>
      ))}
    </span>
  );
}

// ───────────── Modal

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx('m-auto rounded-3xl border border-line bg-window p-0 text-zinc-300 shadow-2xl backdrop:bg-black/70 backdrop:backdrop-blur-sm', wide ? 'w-[min(94vw,56rem)]' : 'w-[min(92vw,28rem)]')}
    >
      <div className="p-6">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-white/5 hover:text-white">
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function ConfirmModal({ title, body, action, danger, onConfirm, onClose }: {
  title: string;
  body: string;
  action: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const confirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Algo deu errado.');
      setBusy(false);
    }
  };
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-zinc-400">{body}</p>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={confirm}>{action}</Button>
        </div>
      </div>
    </Modal>
  );
}

// ───────────── Segredo exibido uma única vez (senha gerada, códigos)

export function CopyBlock({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-black/30 p-3 pl-4">
      <code className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-sm text-white">{value}</code>
      <Button variant="secondary" size="sm" onClick={copy} aria-label={label} icon={copied ? <Check size={14} /> : <Copy size={14} />}>
        {copied ? 'Copiado' : 'Copiar'}
      </Button>
    </div>
  );
}
