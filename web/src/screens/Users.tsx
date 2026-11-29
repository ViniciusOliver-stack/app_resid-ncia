import { KeyRound, Plus, ShieldOff, UserCheck, UserX } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, type AdminUser, type Me, type Role } from '../api.ts';
import { AVATAR_COLORS, Alert, Avatar, Badge, Button, Card, CopyBlock, Field, Modal, PageHeader, Select, Wait, cx } from '../ui.tsx';

type Dialog =
  | { kind: 'create' }
  | { kind: 'password'; name: string; password: string }
  | { kind: 'confirm'; title: string; body: string; action: string; run: () => Promise<void> };

export function UsersAdmin({ me }: { me: Me }) {
  const [users, setUsers] = useState<AdminUser[]>();
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<Dialog>();

  const load = useCallback(async () => {
    try {
      setUsers((await api.users()).users as AdminUser[]);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => void load(), [load]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const confirm = (title: string, body: string, action: string, run: () => Promise<void>) =>
    setDialog({ kind: 'confirm', title, body, action, run });

  return (
    <>
      <PageHeader
        title="Moradores"
        subtitle="Crie os acessos, defina quem administra e gere senhas temporárias."
        action={<Button icon={<Plus size={16} />} onClick={() => setDialog({ kind: 'create' })}>Novo morador</Button>}
      />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!users ? (
        <Wait error={error} onRetry={load} grid rows={2} />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {users.map((u) => (
            <Card key={u.id} className={cx(!u.active && 'opacity-60')}>
              <div className="flex items-start gap-3">
                <Avatar name={u.displayName} color={u.color} size="lg" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-white">
                    {u.displayName} {u.id === me.id && <span className="font-normal text-zinc-500">(você)</span>}
                  </p>
                  <p className="truncate text-sm text-zinc-500">{u.username}{u.email ? ` · ${u.email}` : ''}</p>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <Badge tone={u.totpEnabled ? 'green' : 'zinc'}>{u.totpEnabled ? '2 etapas ativa' : 'Sem 2 etapas'}</Badge>
                    {u.mustChangePassword && <Badge tone="orange">Senha temporária</Badge>}
                    {u.locked && <Badge tone="red">Bloqueado</Badge>}
                    {!u.active && <Badge tone="red">Desativado</Badge>}
                  </div>
                </div>
                <select
                  aria-label={`Papel de ${u.displayName}`}
                  value={u.role}
                  onChange={(e) => void act(() => api.updateUser(u.id, { role: e.target.value as Role }))}
                  className="h-8 rounded-full border border-line bg-window px-3 text-xs text-zinc-200"
                >
                  <option value="member">Morador</option>
                  <option value="admin">Administrador</option>
                </select>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                <Button
                  variant="secondary" size="sm" icon={<KeyRound size={14} />}
                  onClick={() => confirm(
                    `Gerar nova senha para ${u.displayName}?`,
                    'A senha atual deixa de valer e os aparelhos conectados são desconectados.',
                    'Gerar senha',
                    async () => {
                      const { generatedPassword } = await api.resetPassword(u.id);
                      await load();
                      setDialog({ kind: 'password', name: u.displayName, password: generatedPassword });
                    },
                  )}
                >
                  Gerar senha
                </Button>
                {u.totpEnabled && (
                  <Button
                    variant="secondary" size="sm" icon={<ShieldOff size={14} />}
                    onClick={() => confirm(
                      `Remover as 2 etapas de ${u.displayName}?`,
                      'Use quando a pessoa perdeu o celular e os códigos de recuperação. Ela poderá ativar de novo depois.',
                      'Remover',
                      async () => { await api.resetTotp(u.id); await load(); setDialog(undefined); },
                    )}
                  >
                    Remover 2 etapas
                  </Button>
                )}
                {u.id !== me.id && (
                  <Button
                    variant={u.active ? 'danger' : 'secondary'} size="sm"
                    icon={u.active ? <UserX size={14} /> : <UserCheck size={14} />}
                    onClick={() => u.active
                      ? confirm(
                          `Desativar ${u.displayName}?`,
                          'A pessoa perde o acesso na hora. O histórico de contas e pagamentos dela é mantido.',
                          'Desativar',
                          async () => { await api.updateUser(u.id, { active: false }); await load(); setDialog(undefined); },
                        )
                      : void act(() => api.updateUser(u.id, { active: true }))}
                  >
                    {u.active ? 'Desativar' : 'Reativar'}
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {dialog?.kind === 'create' && (
        <CreateUser
          onClose={() => setDialog(undefined)}
          onCreated={async (name, password) => { await load(); setDialog({ kind: 'password', name, password }); }}
        />
      )}
      {dialog?.kind === 'password' && (
        <Modal title={`Senha de ${dialog.name}`} onClose={() => setDialog(undefined)}>
          <div className="space-y-4">
            <Alert tone="orange">Copie agora. Esta senha não é guardada e não aparece de novo.</Alert>
            <CopyBlock value={dialog.password} label="Copiar senha" />
            <p className="text-sm text-zinc-500">Entregue pessoalmente ou por um canal seguro. No primeiro acesso, {dialog.name} vai criar a própria senha.</p>
            <Button className="w-full" onClick={() => setDialog(undefined)}>Já copiei</Button>
          </div>
        </Modal>
      )}
      {dialog?.kind === 'confirm' && <Confirm dialog={dialog} onClose={() => setDialog(undefined)} />}
    </>
  );
}

function Confirm({ dialog, onClose }: { dialog: Extract<Dialog, { kind: 'confirm' }>; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true);
    try {
      await dialog.run();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <Modal title={dialog.title} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-zinc-400">{dialog.body}</p>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button loading={busy} onClick={run}>{dialog.action}</Button>
        </div>
      </div>
    </Modal>
  );
}

function CreateUser({ onClose, onCreated }: { onClose: () => void; onCreated: (name: string, password: string) => Promise<void> }) {
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('member');
  const [color, setColor] = useState('');
  const [colors, setColors] = useState<{ name: string; taken: boolean }[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api.colors().then(({ colors }) => {
      setColors(colors);
      setColor(colors.find((c) => !c.taken)?.name ?? '');
    });
  }, []);

  const loginValid = /^[a-z0-9._-]{3,32}$/.test(username);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api.createUser({ username, displayName: displayName.trim(), email: email.trim() || null, role, color });
      await onCreated(res.user.displayName, res.generatedPassword);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal title="Novo morador" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={40} autoFocus hint="Como aparece nas contas e avisos." />
        <Field
          label="Login" value={username} maxLength={32} autoCapitalize="none" spellCheck={false}
          onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))}
          error={username && !loginValid ? '3 a 32 letras minúsculas, números, ponto, hífen ou sublinhado.' : undefined}
        />
        <Field label="E-mail (opcional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Select label="Papel" value={role} onChange={(e) => setRole(e.target.value as Role)}>
          <option value="member">Morador</option>
          <option value="admin">Administrador</option>
        </Select>
        <fieldset>
          <legend className="pl-4 text-xs font-medium text-zinc-400">Cor do avatar</legend>
          <div className="mt-2 flex flex-wrap gap-2 pl-4">
            {colors.map((c) => (
              <button
                key={c.name} type="button" disabled={c.taken} onClick={() => setColor(c.name)}
                aria-label={c.taken ? `${c.name} (em uso)` : c.name} aria-pressed={color === c.name}
                className={cx('size-8 rounded-full transition-transform disabled:opacity-20', AVATAR_COLORS[c.name], color === c.name && 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-window')}
              />
            ))}
          </div>
        </fieldset>
        {error && <Alert>{error}</Alert>}
        <p className="pl-4 text-xs text-zinc-500">A senha temporária é gerada ao salvar e aparece uma única vez.</p>
        <Button type="submit" loading={busy} disabled={!displayName.trim() || !loginValid || !color} className="w-full">Criar e gerar senha</Button>
      </form>
    </Modal>
  );
}
