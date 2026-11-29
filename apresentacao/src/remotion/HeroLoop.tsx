import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, HOUSE_PATH, prog } from './helpers.ts';

// Cada módulo do app, orbitando a casa. A composição é "longa" (18.000 quadros) para girar como um laço.
const CHIPS = [
  { label: 'Contas fixas', color: C.azure, r: 290, a: -90 },
  { label: 'Compras', color: C.flame, r: 385, a: -30 },
  { label: 'VR', color: C.mint, r: 290, a: 30 },
  { label: 'Despensa', color: C.gold, r: 385, a: 90 },
  { label: 'Lista', color: C.sky, r: 290, a: 150 },
  { label: 'Avisos', color: C.rose, r: 385, a: 210 },
];

export function HeroLoop() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const draw = prog(frame, 8, 72);
  const pulse = 0.5 + 0.5 * Math.sin(frame / 24);
  const c = 500;

  return (
    <AbsoluteFill>
      {/* brilho atrás da casa */}
      <div
        style={{
          position: 'absolute', left: c - 380, top: c - 380, width: 760, height: 760, borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(99,102,255,0.5), rgba(99,102,255,0.08) 55%, transparent 70%)',
          opacity: 0.65 + 0.35 * pulse, transform: `scale(${1 + 0.05 * pulse})`,
        }}
      />
      {/* órbitas */}
      <svg width={1000} height={1000} style={{ position: 'absolute', inset: 0 }}>
        {[290, 385].map((r, i) => (
          <circle
            key={r} cx={c} cy={c} r={r} fill="none" stroke="rgba(255,255,255,0.13)" strokeWidth={2} strokeDasharray="4 14"
            strokeLinecap="round" opacity={prog(frame, 20 + i * 12, 70 + i * 12)}
            transform={`rotate(${frame * (i ? -0.1 : 0.16)} ${c} ${c})`}
          />
        ))}
        {/* a casa se desenha */}
        <g transform={`translate(${c} ${c}) scale(1.25) translate(-256 -256)`}>
          <path d={HOUSE_PATH} fill="rgba(255,255,255,0.05)" opacity={prog(frame, 50, 90)} />
          <path
            d={HOUSE_PATH} fill="none" stroke="#fff" strokeWidth={26} strokeLinejoin="round" strokeLinecap="round"
            pathLength={1} strokeDasharray={1} strokeDashoffset={1 - draw}
          />
        </g>
      </svg>
      {/* chips dos módulos */}
      {CHIPS.map((chip, i) => {
        const enter = spring({ frame: frame - (70 + i * 9), fps, config: { damping: 14, stiffness: 110 } });
        // Todos giram juntos, na mesma direção e velocidade: a distância entre os selos nunca muda e eles não se sobrepõem.
        const angle = (chip.a * Math.PI) / 180 + frame * 0.0038;
        const bob = Math.sin(frame / 30 + i) * 6;
        const x = c + Math.cos(angle) * chip.r;
        const y = c + Math.sin(angle) * chip.r + bob;
        return (
          <div
            key={chip.label}
            style={{
              position: 'absolute', left: x, top: y, transform: `translate(-50%, -50%) scale(${enter})`, opacity: enter,
              display: 'flex', alignItems: 'center', gap: 12, padding: '14px 26px', borderRadius: 999,
              background: 'rgba(24,27,38,0.92)', border: '1px solid rgba(255,255,255,0.14)', whiteSpace: 'nowrap',
              boxShadow: `0 20px 50px -12px rgba(0,0,0,0.7), 0 0 40px -10px ${chip.color}`,
              fontFamily: 'Bricolage Grotesque', fontWeight: 600, fontSize: 30, color: C.text,
            }}
          >
            <span style={{ width: 14, height: 14, borderRadius: 99, background: chip.color, boxShadow: `0 0 14px ${chip.color}` }} />
            {chip.label}
          </div>
        );
      })}
    </AbsoluteFill>
  );
}
