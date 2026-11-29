import { ArrowLeft, Home, KeyRound, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { api, errorMessage, type Me } from '../api.ts';
import { StrengthMeter, usePasswordStrength } from '../strength.tsx';
import { Alert, Button, Field, PasswordField } from '../ui.tsx';

export function TrafficLights() {
  return (
    <div className="flex gap-2" aria-hidden>
      <span className="size-3 rounded-full bg-[#ff5f56]" />
      <span className="size-3 rounded-full bg-[#ffbd2e]" />
      <span className="size-3 rounded-full bg-[#27c93f]" />
    </div>
  );
}

function AuthWindow({ icon, title, subtitle, children }: { icon: ReactNode; title: string; subtitle: string; children: ReactNode }) {
  return (
    <main className="grid min-h-full place-items-center p-4">
      <div className="w-full max-w-sm overflow-hidden rounded-3xl border border-white/5 bg-window shadow-2xl shadow-black">
        <div className="p-7">
          <div className="mb-6">
            <span className="mb-4 grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white">{icon}</span>
            <h1 className="text-xl font-semibold tracking-tight text-white">{title}</h1>
            <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}

export function Login({ onSignedIn }: { onSignedIn: (user: Me) => void }) {
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (step === 'password') {
        const res = await api.login(username.trim(), password);
        if (res.status === 'ok') onSignedIn(res.user);
        else setStep('code');
      } else {
        onSignedIn((await api.loginSecondFactor(code)).user);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (step === 'code') {
    return (
      <AuthWindow icon={<ShieldCheck size={22} strokeWidth={1.75} />} title="Confirme que é você" subtitle="Digite o código de 6 dígitos do seu app autenticador.">
        <form onSubmit={submit} className="space-y-4">
          <Field
            label="Código"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            autoFocus
            autoComplete="one-time-code"
            inputMode="text"
            placeholder="000000"
            hint="Sem o celular? Use um código de recuperação."
            className="font-mono tracking-widest"
          />
          {error && <Alert>{error}</Alert>}
          <Button type="submit" loading={busy} disabled={code.trim().length < 6} className="w-full">Entrar</Button>
          <Button variant="ghost" className="w-full" icon={<ArrowLeft size={15} />} onClick={() => { setStep('password'); setCode(''); setError(''); }}>
            Voltar
          </Button>
        </form>
      </AuthWindow>
    );
  }

  return (
    <AuthWindow icon={<Home size={22} strokeWidth={1.75} />} title="Casa" subtitle="Entre com o login que o administrador criou para você.">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Login" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus autoComplete="username" autoCapitalize="none" spellCheck={false} />
        <PasswordField label="Senha" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={busy} disabled={!username.trim() || !password} className="w-full">Entrar</Button>
      </form>
    </AuthWindow>
  );
}

/** Formulário de troca de senha, usado no primeiro acesso e na tela de segurança. */
export function PasswordForm({ user, currentLabel, submitLabel, onChanged }: {
  user: Me;
  currentLabel: string;
  submitLabel: string;
  onChanged: (user: Me) => void;
}) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const strength = usePasswordStrength(next, [user.username, user.displayName, user.email ?? '', 'casa']);
  const mismatch = confirm.length > 0 && confirm !== next;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      onChanged(res.user);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {/* Campo oculto para o gerenciador de senhas associar a senha ao login certo. */}
      <input type="text" name="username" value={user.username} autoComplete="username" readOnly hidden />
      <PasswordField label={currentLabel} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
      <PasswordField label="Nova senha" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
      <StrengthMeter password={next} strength={strength} />
      <PasswordField
        label="Repita a nova senha"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
        autoComplete="new-password"
        error={mismatch ? 'As senhas não são iguais.' : undefined}
      />
      {error && <Alert>{error}</Alert>}
      <Button type="submit" loading={busy} disabled={!current || !strength.acceptable || confirm !== next} className="w-full">
        {submitLabel}
      </Button>
    </form>
  );
}

export function FirstAccess({ user, onChanged, onSignOut }: { user: Me; onChanged: (user: Me) => void; onSignOut: () => void }) {
  return (
    <AuthWindow
      icon={<KeyRound size={22} strokeWidth={1.75} />}
      title={`Olá, ${user.displayName}`}
      subtitle="A senha que você recebeu é temporária. Crie a sua para começar."
    >
      <PasswordForm user={user} currentLabel="Senha temporária" submitLabel="Salvar e entrar" onChanged={onChanged} />
      <Button variant="ghost" className="mt-2 w-full" onClick={onSignOut}>Sair</Button>
    </AuthWindow>
  );
}
