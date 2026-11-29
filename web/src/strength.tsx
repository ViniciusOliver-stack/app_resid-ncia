import { useEffect, useState } from 'react';
import { cx } from './ui.tsx';

export const PASSWORD_MIN = 12;
export const PASSWORD_MIN_SCORE = 3;

type Estimate = { score: number; warning: string | null; suggestion: string | null; crackTime: string };
type Estimator = (password: string, context: string[]) => Estimate;

// Os dicionários são grandes; só baixam quando alguém abre uma tela de senha.
let loading: Promise<Estimator> | undefined;
function loadEstimator(): Promise<Estimator> {
  loading ??= Promise.all([
    import('@zxcvbn-ts/core'),
    import('@zxcvbn-ts/language-common'),
    import('@zxcvbn-ts/language-pt-br'),
  ]).then(([core, common, ptBr]) => {
    const zx = new core.ZxcvbnFactory({
      graphs: common.adjacencyGraphs,
      dictionary: { ...common.dictionary, ...ptBr.dictionary },
      translations: ptBr.translations,
    });
    return (password, context) => {
      const r = zx.check(password, context.filter(Boolean));
      return {
        score: r.score,
        warning: r.feedback.warning,
        suggestion: r.feedback.suggestions[0] ?? null,
        crackTime: String(r.crackTimes.offlineSlowHashingXPerSecond.display),
      };
    };
  });
  return loading;
}

/** Mesma regra do servidor: 12+ caracteres e nota 3 de 4. */
export function usePasswordStrength(password: string, context: string[]) {
  const [estimator, setEstimator] = useState<Estimator>();
  useEffect(() => {
    void loadEstimator().then((fn) => setEstimator(() => fn));
  }, []);
  const estimate = estimator && password ? estimator(password, context) : undefined;
  const longEnough = password.length >= PASSWORD_MIN;
  const acceptable = longEnough && !!estimate && estimate.score >= PASSWORD_MIN_SCORE;
  return { estimate, longEnough, acceptable };
}

const LEVELS = [
  { label: 'Muito fraca', bar: 'bg-red-500', text: 'text-red-400' },
  { label: 'Fraca', bar: 'bg-red-500', text: 'text-red-400' },
  { label: 'Razoável', bar: 'bg-orange-500', text: 'text-orange-400' },
  { label: 'Forte', bar: 'bg-green-500', text: 'text-green-400' },
  { label: 'Muito forte', bar: 'bg-green-500', text: 'text-green-400' },
];

export function StrengthMeter({ password, strength }: { password: string; strength: ReturnType<typeof usePasswordStrength> }) {
  const { estimate, longEnough } = strength;
  const score = !password ? -1 : !longEnough ? Math.min(estimate?.score ?? 0, 1) : estimate?.score ?? 0;
  const level = score >= 0 ? LEVELS[score] : undefined;
  const advice = !password
    ? `Pelo menos ${PASSWORD_MIN} caracteres. Uma frase com palavras soltas funciona bem.`
    : !longEnough
      ? `Faltam ${PASSWORD_MIN - password.length} caracteres.`
      : estimate && estimate.score < PASSWORD_MIN_SCORE
        ? estimate.warning ?? estimate.suggestion ?? 'Ainda previsível. Acrescente palavras menos comuns.'
        : estimate
          ? `Tempo estimado para quebrar: ${estimate.crackTime}.`
          : '';

  return (
    <div className="space-y-2 px-4" aria-live="polite">
      <div className="flex gap-1.5" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={cx('h-1.5 flex-1 rounded-full transition-colors', level && i < Math.max(score, 1) ? level.bar : 'bg-white/10')} />
        ))}
      </div>
      <p className="text-xs text-zinc-500">
        {level && <span className={cx('font-medium', level.text)}>{level.label}. </span>}
        {advice}
      </p>
    </div>
  );
}
