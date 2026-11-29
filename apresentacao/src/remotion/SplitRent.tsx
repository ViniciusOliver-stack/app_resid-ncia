import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { brl, C, lerp, prog } from './helpers.ts';

// O aluguel dividido entre três moradores: igual por padrão, depois com um peso diferente.
const PEOPLE = [
  { name: 'Vinicius', letter: 'V', color: C.azure, w: 2 },
  { name: 'Esposa', letter: 'E', color: C.purple, w: 1 },
  { name: 'Leonardo', letter: 'L', color: C.mint, w: 1 },
];
const TOTAL = 3000;

export function SplitRent() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const count = prog(frame, 4, 48);
  const lines = prog(frame, 44, 88);
  const toWeights = prog(frame, 150, 196);
  const totalW = PEOPLE.reduce((s, p) => s + p.w, 0);

  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, textAlign: 'center', opacity: prog(frame, 0, 20) }}>
        <div style={{ fontFamily: 'JetBrains Mono', fontSize: 26, letterSpacing: '0.2em', color: C.muted, textTransform: 'uppercase' }}>
          Aluguel · novembro
        </div>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 124, letterSpacing: '-0.04em', color: '#fff', marginTop: 6 }}>
          {brl(TOTAL * count)}
        </div>
      </div>

      {/* ramos do valor para cada pessoa */}
      <svg width={1000} height={760} style={{ position: 'absolute', inset: 0 }}>
        {PEOPLE.map((p, i) => {
          const x = 160 + i * 340;
          return (
            <path
              key={p.name} d={`M500 215 C500 300 ${x} 290 ${x} 372`} fill="none" stroke={p.color} strokeWidth={4} strokeLinecap="round"
              pathLength={1} strokeDasharray={1} strokeDashoffset={1 - lines} opacity={0.85}
            />
          );
        })}
      </svg>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 262, textAlign: 'center', opacity: prog(frame, 70, 95) }}>
        <span style={{ fontFamily: 'JetBrains Mono', fontSize: 24, color: C.text, background: C.panel, border: `1px solid ${C.line}`, padding: '6px 18px', borderRadius: 99 }}>
          ÷ 3 moradores
        </span>
      </div>

      {PEOPLE.map((p, i) => {
        const enter = spring({ frame: frame - (78 + i * 8), fps, config: { damping: 14 } });
        const equal = TOTAL / 3;
        const weighted = (TOTAL * p.w) / totalW;
        const value = lerp(equal, weighted, toWeights);
        // status final de cada um
        const paidPct = [1, 0.5, 0][i]! * prog(frame, 214, 262);
        const status = frame < 222 ? null : i === 0 ? { t: 'Pago', c: C.mint } : i === 1 ? { t: 'Parcial', c: C.gold } : { t: 'Pendente', c: C.flame };
        return (
          <div
            key={p.name}
            style={{
              position: 'absolute', left: i * 340, top: 372, width: 320, height: 340, borderRadius: 32,
              background: C.panel, border: `1px solid ${C.line}`, padding: 28, transform: `translateY(${(1 - enter) * 50}px) scale(${0.9 + 0.1 * enter})`,
              opacity: enter, boxShadow: `0 30px 70px -30px ${p.color}`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <div style={{ width: 56, height: 56, borderRadius: 99, background: p.color, display: 'grid', placeItems: 'center', fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 28, color: '#fff' }}>
                {p.letter}
              </div>
              <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 600, fontSize: 32, color: C.text }}>{p.name}</div>
            </div>
            <div style={{ marginTop: 26, fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 46, letterSpacing: '-0.03em', color: '#fff', whiteSpace: 'nowrap' }}>
              {brl(value)}
            </div>
            <div style={{ height: 38, marginTop: 8, opacity: prog(frame, 150, 175) }}>
              <span style={{ fontFamily: 'JetBrains Mono', fontSize: 22, color: p.w > 1 ? C.gold : C.muted, background: 'rgba(255,255,255,0.06)', padding: '4px 14px', borderRadius: 99 }}>
                peso {p.w}
              </span>
            </div>
            <div style={{ marginTop: 22, height: 14, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
              <div style={{ width: `${paidPct * 100}%`, height: '100%', borderRadius: 99, background: i === 0 ? C.mint : C.gold }} />
            </div>
            <div style={{ marginTop: 16, height: 36, opacity: status ? prog(frame, 222, 238) : 0 }}>
              {status && (
                <span style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 600, fontSize: 26, color: status.c }}>● {status.t}</span>
              )}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
}
