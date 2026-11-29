import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, prog } from './helpers.ts';

// Código de 6 dígitos que muda a cada janela, como no app autenticador. Os números são só ilustração.
const WINDOW = 150;
const CHIPS = ['k3m9q-x7bnp', 'a8w2r-4zhtd', 'p5c7j-e9vsy'];

const digitsOf = (n: number): string => {
  let s = (n + 1) * 7919;
  let out = '';
  for (let i = 0; i < 6; i++) {
    s = (s * 9301 + 49297) % 233280;
    out += String(Math.floor((s / 233280) * 10));
  }
  return out;
};

export function TotpRing() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const win = Math.floor(frame / WINDOW);
  const t = (frame % WINDOW) / WINDOW;
  const flip = prog(frame % WINDOW, 0, 14);
  const code = digitsOf(win);
  const R = 215;
  const CIRC = 2 * Math.PI * R;
  const color = t > 0.8 ? C.flame : t > 0.6 ? C.gold : C.mint;

  return (
    <AbsoluteFill>
      <svg width={760} height={760} style={{ position: 'absolute', inset: 0 }}>
        <g transform="translate(380 290)">
          <circle r={R} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth={22} />
          <circle
            r={R} fill="none" stroke={color} strokeWidth={22} strokeLinecap="round" strokeDasharray={CIRC} strokeDashoffset={CIRC * t}
            transform="rotate(-90)" style={{ filter: `drop-shadow(0 0 14px ${color})` }}
          />
        </g>
      </svg>
      <div style={{ position: 'absolute', left: 0, width: 760, top: 175, textAlign: 'center' }}>
        <div style={{ fontFamily: 'JetBrains Mono', fontSize: 24, letterSpacing: '0.18em', color: C.muted, textTransform: 'uppercase' }}>app autenticador</div>
        <div
          style={{
            fontFamily: 'JetBrains Mono', fontWeight: 700, fontSize: 80, letterSpacing: '0.03em', color: '#fff', marginTop: 14, whiteSpace: 'nowrap',
            opacity: flip, transform: `translateY(${(1 - flip) * 26}px)`,
          }}
        >
          {code.slice(0, 3)} {code.slice(3)}
        </div>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontSize: 28, color: C.muted, marginTop: 4 }}>muda a cada 30 segundos</div>
      </div>

      <div style={{ position: 'absolute', left: 0, width: 760, top: 570, textAlign: 'center', opacity: prog(frame, 30, 50) }}>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 600, fontSize: 30, color: C.text, marginBottom: 18 }}>
          + 8 códigos de recuperação, de uso único
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center' }}>
          {CHIPS.map((c, i) => {
            const pop = spring({ frame: frame - (52 + i * 8), fps, config: { damping: 12 } });
            return (
              <span
                key={c}
                style={{
                  fontFamily: 'JetBrains Mono', fontSize: 24, color: C.text, background: C.panel, border: `1px solid ${C.line}`, padding: '8px 18px',
                  borderRadius: 99, opacity: pop, transform: `scale(${pop})`,
                }}
              >
                {c}
              </span>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
}
