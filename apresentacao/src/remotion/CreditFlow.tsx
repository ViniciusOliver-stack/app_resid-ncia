import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { brl, C, lerp, prog } from './helpers.ts';

// Um pagamento de R$ 500 abatido em itens escolhidos; a sobra vira crédito e abate o mês seguinte.
const card = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 30 } as const;

function Bar({ base, add, color }: { base: number; add: number; color: string }) {
  return (
    <div style={{ height: 16, borderRadius: 99, background: 'rgba(255,255,255,0.08)', overflow: 'hidden', display: 'flex' }}>
      <div style={{ width: `${base * 100}%`, background: '#3b4160' }} />
      <div style={{ width: `${add * 100}%`, background: color, boxShadow: `0 0 18px ${color}` }} />
    </div>
  );
}

export function CreditFlow() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const paid = prog(frame, 14, 54);
  const flow = prog(frame, 60, 100);
  const apply = prog(frame, 92, 150);
  const strip = spring({ frame: frame - 188, fps, config: { damping: 16 } });
  const rent = prog(frame, 222, 262);

  const item = (y: number, title: string, sub: string, base: number, add: number, amount: number, color: string, delay: number) => {
    const enter = spring({ frame: frame - delay, fps, config: { damping: 15 } });
    return (
      <div style={{ ...card, position: 'absolute', left: 480, top: y, width: 720, height: 150, padding: '26px 34px', opacity: enter, transform: `translateX(${(1 - enter) * 60}px)` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 600, fontSize: 36, color: C.text }}>{title}</div>
          <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 40, color, letterSpacing: '-0.02em' }}>+ {brl(amount * apply)}</div>
        </div>
        <div style={{ fontFamily: 'JetBrains Mono', fontSize: 22, color: C.muted, margin: '6px 0 18px' }}>{sub}</div>
        <Bar base={base} add={add * apply} color={color} />
      </div>
    );
  };

  const pathY = [75, 255, 435];
  const flowPath = (y: number) => `M320 310 C410 310 390 ${y} 480 ${y}`;

  return (
    <AbsoluteFill>
      {/* pagamento */}
      <div style={{ ...card, position: 'absolute', left: 0, top: 205, width: 320, height: 210, padding: '30px 32px', opacity: prog(frame, 0, 16), boxShadow: `0 30px 80px -30px ${C.flame}` }}>
        <div style={{ fontFamily: 'JetBrains Mono', fontSize: 22, letterSpacing: '0.16em', color: C.muted, textTransform: 'uppercase' }}>Você pagou</div>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 54, letterSpacing: '-0.04em', color: '#fff', marginTop: 12, whiteSpace: 'nowrap' }}>
          {brl(500 * paid)}
        </div>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontSize: 25, color: C.gold, marginTop: 8, whiteSpace: 'nowrap' }}>você escolhe o destino</div>
      </div>

      {/* fluxos */}
      <svg width={1200} height={680} style={{ position: 'absolute', inset: 0 }}>
        {pathY.map((y, i) => (
          <g key={y} opacity={flow * (frame < 232 ? 1 : 0.4)}>
            <path d={flowPath(y)} fill="none" stroke={[C.azure, C.sky, C.mint][i]} strokeWidth={4} strokeLinecap="round" strokeDasharray="2 14" strokeDashoffset={-frame * 2.2} />
          </g>
        ))}
      </svg>

      {item(0, 'Sofá retrátil', 'falta R$ 900,00 da sua parte', 0.5, 300 / 1800, 300, C.azure, 40)}
      {item(180, 'Geladeira', 'falta R$ 1.066,67 da sua parte', 0.06, 100 / 3200, 100, C.sky, 52)}

      {/* sobra vira crédito */}
      <div style={{ ...card, position: 'absolute', left: 480, top: 360, width: 720, height: 150, padding: '26px 34px', opacity: spring({ frame: frame - 64, fps, config: { damping: 15 } }), borderColor: 'rgba(62,224,161,0.5)', boxShadow: `0 30px 70px -34px ${C.mint}` }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 600, fontSize: 36, color: C.text }}>Sobrou como crédito</div>
          <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 40, color: C.mint, letterSpacing: '-0.02em' }}>{brl(100 * apply)}</div>
        </div>
        <div style={{ fontFamily: 'JetBrains Mono', fontSize: 22, color: C.muted, marginTop: 6 }}>guardado para os próximos meses</div>
      </div>

      {/* mês seguinte */}
      <div
        style={{
          position: 'absolute', left: 0, top: 560, width: 1200, height: 100, borderRadius: 30, padding: '0 40px', display: 'flex', alignItems: 'center',
          justifyContent: 'space-between', background: 'linear-gradient(90deg, rgba(62,224,161,0.16), rgba(62,224,161,0.04))', border: '1px solid rgba(62,224,161,0.4)',
          opacity: strip, transform: `translateY(${(1 - strip) * 40}px)`,
        }}
      >
        <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 600, fontSize: 36, color: C.text }}>
          Aluguel de dezembro <span style={{ fontFamily: 'JetBrains Mono', fontSize: 24, color: C.mint, marginLeft: 14, whiteSpace: 'nowrap' }}>crédito aplicado</span>
        </div>
        <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 48, letterSpacing: '-0.03em', display: 'flex', gap: 22, alignItems: 'baseline' }}>
          <span style={{ color: C.muted, textDecoration: 'line-through', fontSize: 38, opacity: 1 - rent * 0.4 }}>{brl(1000)}</span>
          <span style={{ color: C.mint }}>{brl(lerp(1000, 900, rent))}</span>
        </div>
      </div>
    </AbsoluteFill>
  );
}
