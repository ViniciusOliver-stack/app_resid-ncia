import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, lerp, prog } from './helpers.ts';

// O app mede quanto cada compra durou, tira a média e diz quando a atual acaba.
const PAST = [
  { label: '1ª compra', days: 24 },
  { label: '2ª compra', days: 20 },
  { label: '3ª compra', days: 22 },
];
const AVG = 22;
const USED = 12;

export function PantryPrediction() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const avg = prog(frame, 92, 116);
  const sweep = prog(frame, 122, 205);
  const R = 150;
  const CIRC = 2 * Math.PI * R;
  const used = (USED / AVG) * sweep;
  const left = lerp(AVG, AVG - USED, sweep);
  const barMax = 400;
  const color = used > 0.5 ? C.gold : C.mint;

  return (
    <AbsoluteFill>
      <div style={{ position: 'absolute', left: 0, top: 0, fontFamily: 'JetBrains Mono', fontSize: 24, letterSpacing: '0.16em', color: C.muted, textTransform: 'uppercase', opacity: prog(frame, 0, 16) }}>
        Arroz 5 kg · compras anteriores
      </div>

      {PAST.map((p, i) => {
        const grow = prog(frame, 14 + i * 18, 60 + i * 18);
        const y = 90 + i * 118;
        return (
          <div key={p.label} style={{ position: 'absolute', left: 0, top: y }}>
            <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 500, fontSize: 30, color: C.text, marginBottom: 12 }}>{p.label}</div>
            <div style={{ position: 'relative', height: 34 }}>
              <div style={{ width: (p.days / 30) * barMax * grow, height: 34, borderRadius: 99, background: 'linear-gradient(90deg, #3b4cff, #6a8bff)' }} />
              {/* o número fica numa coluna fixa, depois da linha da média, para ela nunca cortar o texto */}
              <div style={{ position: 'absolute', left: (24 / 30) * barMax + 22, top: 1, fontFamily: 'JetBrains Mono', fontWeight: 700, fontSize: 26, color: '#fff', opacity: grow, whiteSpace: 'nowrap' }}>
                {Math.round(p.days * grow)} dias
              </div>
            </div>
          </div>
        );
      })}

      {/* média */}
      <div style={{ position: 'absolute', left: (AVG / 30) * barMax - 2, top: 120, width: 4, height: 330, background: C.flame, borderRadius: 4, opacity: avg, transform: `scaleY(${avg})`, transformOrigin: 'top' }} />
      <div style={{ position: 'absolute', left: 0, top: 470, opacity: avg, transform: `translateY(${(1 - avg) * 16}px)` }}>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 44, color: '#fff', letterSpacing: '-0.02em' }}>
          dura <span style={{ color: C.flame }}>~22 dias</span>
        </div>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontSize: 28, color: C.muted, marginTop: 4 }}>média das últimas compras</div>
      </div>

      {/* anel do lote atual */}
      <svg width={900} height={700} style={{ position: 'absolute', inset: 0 }}>
        <g transform="translate(650 300)">
          <circle r={R} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth={30} />
          <circle
            r={R} fill="none" stroke={color} strokeWidth={30} strokeLinecap="round" strokeDasharray={CIRC}
            strokeDashoffset={CIRC * (1 - used)} transform="rotate(-90)" style={{ filter: `drop-shadow(0 0 16px ${color})` }}
          />
        </g>
      </svg>
      <div style={{ position: 'absolute', left: 650 - 150, top: 300 - 80, width: 300, textAlign: 'center', opacity: prog(frame, 112, 130) }}>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 112, letterSpacing: '-0.05em', color: '#fff', lineHeight: 1 }}>
          ~{Math.round(left)}
        </div>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontSize: 32, color: C.muted, marginTop: 4 }}>dias restantes</div>
      </div>
      <div style={{ position: 'absolute', left: 650 - 200, top: 520, width: 400, textAlign: 'center', opacity: prog(frame, 206, 228) }}>
        <span
          style={{
            fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 32, color: '#1a1100', background: C.gold, padding: '10px 28px', borderRadius: 99,
            display: 'inline-block', transform: `scale(${spring({ frame: frame - 206, fps, config: { damping: 11 } })})`,
          }}
        >
          Acaba em 30/11
        </span>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontSize: 28, color: C.muted, marginTop: 16 }}>comprado há 12 dias</div>
      </div>
    </AbsoluteFill>
  );
}
