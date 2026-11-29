import { Plus, Tag as TagIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorMessage, type Tag } from './api.ts';
import { AVATAR_COLORS, Alert, cx } from './ui.tsx';

// Classes completas para o Tailwind enxergar cada uma.
const TONES: Record<string, string> = {
  blue: 'bg-blue-500/10 text-blue-400',
  purple: 'bg-purple-500/10 text-purple-400',
  emerald: 'bg-emerald-500/10 text-emerald-400',
  amber: 'bg-amber-500/10 text-amber-400',
  rose: 'bg-rose-500/10 text-rose-400',
  cyan: 'bg-cyan-500/10 text-cyan-400',
  orange: 'bg-orange-500/10 text-orange-400',
  teal: 'bg-teal-500/10 text-teal-400',
  zinc: 'bg-white/5 text-zinc-400',
};

const TAG_COLORS = ['blue', 'purple', 'emerald', 'amber', 'rose', 'cyan', 'orange', 'teal', 'zinc'];

export function TagChip({ tag, active, onClick }: { tag: Tag; active?: boolean; onClick?: () => void }) {
  const className = cx(
    'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium transition-shadow',
    TONES[tag.color] ?? TONES.zinc,
    onClick && 'cursor-pointer hover:brightness-125',
    active && 'ring-1 ring-current',
  );
  return onClick
    ? <button type="button" onClick={onClick} aria-pressed={active} className={className}>{tag.name}</button>
    : <span className={className}>{tag.name}</span>;
}

/** Escolha de tags, com criação na hora ("Nova tag"). */
export function TagPicker({ selected, onChange }: { selected: number[]; onChange: (ids: number[]) => void }) {
  const [tags, setTags] = useState<Tag[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState('zinc');
  const [error, setError] = useState('');

  useEffect(() => {
    api.tags().then((r) => setTags(r.tags)).catch((err) => setError(errorMessage(err)));
  }, []);

  const toggle = (id: number) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const create = async () => {
    const clean = name.trim();
    if (!clean) return;
    setError('');
    try {
      const { tag } = await api.createTag(clean, color);
      setTags((cur) => [...cur, tag].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')));
      onChange([...selected, tag.id]);
      setName('');
      setAdding(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <fieldset>
      <legend className="pl-4 text-xs font-medium text-zinc-400">Tags</legend>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-1">
        {tags.map((t) => <TagChip key={t.id} tag={t} active={selected.includes(t.id)} onClick={() => toggle(t.id)} />)}
        {!adding && (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1 rounded-full border border-dashed border-line px-2.5 py-0.5 text-xs text-zinc-500 hover:text-white">
            <Plus size={12} /> Nova tag
          </button>
        )}
      </div>
      {adding && (
        <div className="mt-3 space-y-2 rounded-2xl border border-line bg-black/20 p-3">
          <div className="flex items-center gap-2">
            <TagIcon size={14} className="text-zinc-500" />
            <input
              value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder="Nome da tag" autoFocus aria-label="Nome da nova tag"
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void create(); } }}
              className="h-8 min-w-0 flex-1 rounded-full border border-line bg-card px-3 text-sm text-white"
            />
            <button type="button" onClick={create} disabled={!name.trim()} className="h-8 rounded-full bg-blue-600 px-3 text-xs font-medium text-white disabled:opacity-40">Criar</button>
            <button type="button" onClick={() => { setAdding(false); setError(''); }} className="h-8 rounded-full px-2 text-xs text-zinc-500 hover:text-white">Cancelar</button>
          </div>
          <div className="flex gap-1.5 pl-6" role="radiogroup" aria-label="Cor da tag">
            {TAG_COLORS.map((c) => (
              <button
                key={c} type="button" role="radio" aria-checked={color === c} aria-label={c} onClick={() => setColor(c)}
                className={cx('size-5 rounded-full', c === 'zinc' ? 'bg-zinc-500' : AVATAR_COLORS[c], color === c && 'ring-2 ring-white ring-offset-2 ring-offset-[#121212]')}
              />
            ))}
          </div>
        </div>
      )}
      {error && <div className="mt-2"><Alert>{error}</Alert></div>}
    </fieldset>
  );
}

/** Filtro por tag acima das listas; mostra só as tags que aparecem nos itens. */
export function TagFilter({ tags, active, onChange }: { tags: Tag[]; active: number | null; onChange: (id: number | null) => void }) {
  if (tags.length === 0) return null;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por tag">
      <button
        type="button" onClick={() => onChange(null)} aria-pressed={active === null}
        className={cx('rounded-full px-2.5 py-0.5 text-xs font-medium', active === null ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-300')}
      >
        Todas
      </button>
      {tags.map((t) => <TagChip key={t.id} tag={t} active={active === t.id} onClick={() => onChange(active === t.id ? null : t.id)} />)}
    </div>
  );
}

/** Tags distintas de uma lista de itens, em ordem alfabética. */
export function distinctTags(items: { tags: Tag[] }[]): Tag[] {
  const map = new Map<number, Tag>();
  for (const item of items) for (const t of item.tags) map.set(t.id, t);
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
