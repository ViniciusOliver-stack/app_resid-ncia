import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, prog } from './helpers.ts';

// Alertas reais do app, chegando como notificações do sistema.
const ITEMS = [
  { tone: C.flame, glyph: '$', title: 'Internet vence em 3 dias', body: 'Sua parte em aberto: R$ 40,00.' },
  { tone: C.sky, glyph: '≡', title: 'Esposa passou Papel higiênico para você', body: 'Está na lista de compras.' },
  { tone: C.mint, glyph: 'V', title: 'Seu VR deve acabar em 2 dias', body: 'A próxima recarga é dia 05/12: ficam 3 dias sem VR.' },
  { tone: C.gold, glyph: '!', title: 'Café acabou', body: 'Esposa marcou. Já está na lista de compras.' },
];

export function PushNotifications() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill>
      {ITEMS.map((n, i) => {
        const start = 20 + i * 62;
        const enter = spring({ frame: frame - start, fps, config: { damping: 13, stiffness: 120 } });
        // as mais antigas recuam um pouco quando chega uma nova
        const age = ITEMS.slice(i + 1).reduce((s, _, k) => s + prog(frame, 20 + (i + 1 + k) * 62, 50 + (i + 1 + k) * 62), 0);
        const y = 30 + i * 226;
        return (
          <div
            key={n.title}
            style={{
              position: 'absolute', left: 0, top: y, width: 760, height: 196, borderRadius: 44, padding: '30px 34px', display: 'flex', gap: 26,
              background: 'rgba(31,35,49,0.94)', border: '1px solid rgba(255,255,255,0.13)', opacity: enter * (1 - age * 0.12),
              transform: `translateY(${(1 - enter) * -120}px) scale(${(0.9 + 0.1 * enter) * (1 - age * 0.015)})`,
              boxShadow: `0 36px 80px -30px rgba(0,0,0,0.9), 0 0 60px -30px ${n.tone}`,
            }}
          >
            <div style={{ width: 72, height: 72, borderRadius: 22, background: n.tone, flex: '0 0 auto', display: 'grid', placeItems: 'center', fontFamily: 'Bricolage Grotesque', fontWeight: 800, fontSize: 40, color: '#14110a' }}>
              {n.glyph}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontFamily: 'JetBrains Mono', fontSize: 20, color: C.muted, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                <span>Casa</span>
                <span>agora</span>
              </div>
              <div style={{ fontFamily: 'Bricolage Grotesque', fontWeight: 700, fontSize: 34, color: '#fff', lineHeight: 1.12, marginTop: 8, letterSpacing: '-0.01em' }}>{n.title}</div>
              <div style={{ fontFamily: 'Bricolage Grotesque', fontSize: 27, color: C.muted, marginTop: 6, lineHeight: 1.2 }}>{n.body}</div>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
}
