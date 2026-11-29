import { Laptop, ShieldCheck, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type DeviceSession, type Me } from '../api.ts';
import { Alert, Badge, Button, Card, CopyBlock, Field, Modal, PageHeader, PasswordField } from '../ui.tsx';
import { PasswordForm } from './Auth.tsx';

export function Security({ user, onUserChange }: { user: Me; onUserChange: (user: Me) => void }) {
  const [dialog, setDialog] = useState<'enable' | 'disable'>();
  const [passwordSaved, setPasswordSaved] = useState(false);

  return (
    <>
      <PageHeader title="Segurança" subtitle="Sua senha, a verificação em duas etapas e os aparelhos conectados." />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="font-medium text-white">Verificação em duas etapas</h2>
            <Badge tone={user.totpEnabled ? 'green' : 'orange'}>{user.totpEnabled ? 'Ativa' : 'Desativada'}</Badge>
          </div>
          <p className="mb-5 text-sm text-zinc-500">
            {user.totpEnabled
              ? 'Além da senha, o login pede um código do seu app autenticador.'
              : 'Com ela, quem descobrir sua senha ainda precisa do seu celular para entrar. Funciona com Google Authenticator, Authy, 1Password e similares.'}
          </p>
          {user.totpEnabled
            ? <Button variant="danger" onClick={() => setDialog('disable')}>Desativar</Button>
            : <Button icon={<ShieldCheck size={16} />} onClick={() => setDialog('enable')}>Ativar</Button>}
        </Card>

        <Card className="xl:row-span-2">
          <h2 className="mb-4 font-medium text-white">Trocar senha</h2>
          {passwordSaved && <div className="mb-4"><Alert tone="green">Senha alterada. Os outros aparelhos foram desconectados.</Alert></div>}
          <PasswordForm
            user={user} currentLabel="Senha atual" submitLabel="Salvar nova senha"
            onChanged={(u) => { onUserChange(u); setPasswordSaved(true); }}
          />
        </Card>

        <Devices key={String(passwordSaved) + String(user.totpEnabled)} />
      </div>

      {dialog === 'enable' && <EnableTotp onClose={() => setDialog(undefined)} onEnabled={() => onUserChange({ ...user, totpEnabled: true })} />}
      {dialog === 'disable' && <DisableTotp onClose={() => setDialog(undefined)} onDisabled={(u) => { onUserChange(u); setDialog(undefined); }} />}
    </>
  );
}

function EnableTotp({ onClose, onEnabled }: { onClose: () => void; onEnabled: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; qr: string }>();
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<string[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.setupTotp().then(setSetup).catch((err) => setError(errorMessage(err)));
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      setRecovery((await api.enableTotp(code)).recoveryCodes);
      onEnabled();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (recovery) {
    return (
      <Modal title="Guarde os códigos de recuperação" onClose={onClose}>
        <div className="space-y-4">
          <Alert tone="orange">Eles aparecem só agora. Cada um vale uma vez e substitui o código do app se você ficar sem o celular.</Alert>
          <CopyBlock value={recovery.join('\n')} label="Copiar códigos" />
          <Button className="w-full" onClick={onClose}>Já guardei</Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Ativar duas etapas" onClose={onClose}>
      {!setup ? (
        error ? <Alert>{error}</Alert> : <p className="text-sm text-zinc-500">Gerando…</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-zinc-400">1. Abra o app autenticador e leia o QR code.</p>
          <img src={setup.qr} alt="QR code para o app autenticador" width={200} height={200} className="mx-auto rounded-2xl bg-white p-2" />
          <details className="text-sm text-zinc-500">
            <summary className="cursor-pointer pl-1 hover:text-zinc-300">Não consegue ler? Digite a chave</summary>
            <div className="mt-2"><CopyBlock value={setup.secret} label="Copiar chave" /></div>
          </details>
          <p className="text-sm text-zinc-400">2. Digite o código de 6 dígitos que o app mostra.</p>
          <Field
            label="Código" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric" autoComplete="one-time-code" placeholder="000000" className="font-mono tracking-widest"
          />
          {error && <Alert>{error}</Alert>}
          <Button type="submit" loading={busy} disabled={code.length !== 6} className="w-full">Ativar</Button>
        </form>
      )}
    </Modal>
  );
}

function DisableTotp({ onClose, onDisabled }: { onClose: () => void; onDisabled: (user: Me) => void }) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      onDisabled((await api.disableTotp(password, code)).user);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="Desativar duas etapas" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-zinc-400">Confirme com a senha e um código do app (ou um código de recuperação).</p>
        <PasswordField label="Senha" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        <Field label="Código" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" className="font-mono tracking-widest" />
        {error && <Alert>{error}</Alert>}
        <Button type="submit" variant="danger" loading={busy} disabled={!password || code.trim().length < 6} className="w-full">Desativar</Button>
      </form>
    </Modal>
  );
}

function describeDevice(userAgent: string | null): { name: string; mobile: boolean } {
  const ua = userAgent ?? '';
  const mobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  const system = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return { name: system ? `${browser} no ${system}` : browser, mobile };
}

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function Devices() {
  const [sessions, setSessions] = useState<DeviceSession[]>();
  const [error, setError] = useState('');
  const load = useCallback(() => {
    api.sessions().then((r) => setSessions(r.sessions)).catch((err) => setError(errorMessage(err)));
  }, []);
  useEffect(load, [load]);

  return (
    <Card>
      <h2 className="mb-4 font-medium text-white">Aparelhos conectados</h2>
      {error && <Alert>{error}</Alert>}
      <ul className="space-y-3">
        {sessions?.map((s) => {
          const device = describeDevice(s.userAgent);
          const Icon = device.mobile ? Smartphone : Laptop;
          return (
            <li key={s.id} className="flex items-center gap-3">
              <Icon size={18} strokeWidth={1.75} className="shrink-0 text-zinc-500" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-zinc-200">{device.name}</p>
                <p className="text-xs text-zinc-500">Último uso em {dateTime.format(new Date(s.lastSeenAt))}</p>
              </div>
              {s.current
                ? <Badge tone="blue">Este aparelho</Badge>
                : <Button variant="ghost" size="sm" onClick={() => void api.endSession(s.id).then(load)}>Desconectar</Button>}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
