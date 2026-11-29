import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, prog } from './helpers.ts';

// Números reais do projeto, contados na entrada.
const STATS = [
  { value: 5, label: 'fases entregues', color: C.flame, fmt: (v: number) => String(Math.round(v)) },
  { value: 11, label: 'telas', color: C.azure, fmt: (v: number) => String(Math.round(v)) },
  { value: 25, label: 'tabelas no banco', color: C.mint, fmt: (v: number) => String(Math.round(v)) },
  { value: 47, label: 'testes automáticos', color: C.gold, fmt: (v: number) => String(Math.round(v)) },
  { value: 8.2, label: 'mil linhas de código', color: C.sky, fmt: (v: number) => v.toFixed(1).replace('.', ',') },
];

export function StatsCount() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill>
      {STATS.map((s, i) => {
        const enter = spring({ frame: frame - i * 9, fps, config: { damping: 14 } });
        const n = prog(frame, 8 + i * 9, 62 + i * 9);
        return (
          <div
            key={s.label}
            style={{
              position: 'absolute', left: i * 326, top: 0, width: 296, height: 380, borderRadius: 36, padding: '38px 30px', background: C.panel,
              border: `1px solid ${C.line}`, opacity: enter, transform: `translateY(${(1 - enter) * 60}px)`, boxShadow: `0 40px 80px -44px ${s.color}`,
              display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
            }}
          >
            <div style={{ width: 54, height: 8, borderRadius: 8, background: s.color }} />
            <div>
              <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 128, letterSpacing: '-0.06em', color: '#fff', lineHeight: 0.9 }}>
                {s.fmt(s.value * n)}
              </div>
              <div style={{ fontFamily: 'Bricolage Grotesque', fontSize: 32, color: C.muted, marginTop: 18, lineHeight: 1.15 }}>{s.label}</div>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
}
