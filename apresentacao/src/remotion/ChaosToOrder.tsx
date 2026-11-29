import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { C, HOUSE_PATH, lerp, prog } from './helpers.ts';

// Os "sistemas" que a casa usa hoje: papéis soltos que, no fim, viram um lugar só.
const NOTES = [
  { t: 'planilha_final_v7.xlsx', c: '#ffe27a', x: 70, y: 90, r: -6 },
  { t: 'grupo da casa (214 msgs)', c: '#bfe8ff', x: 560, y: 50, r: 4 },
  { t: 'quem pagou o gás?', c: '#ffc4d6', x: 700, y: 270, r: -3 },
  { t: 'acabou o café?!', c: '#c8f2c0', x: 40, y: 380, r: 5 },
  { t: 'Pix de R$ 50 → pra quem?', c: '#ffd9a8', x: 380, y: 330, r: -5 },
  { t: 'caderninho do mercado', c: '#e6d4ff', x: 600, y: 540, r: 3 },
  { t: 'a luz venceu ontem', c: '#ffe27a', x: 120, y: 620, r: -4 },
  { t: 'cadê o boleto?', c: '#bfe8ff', x: 360, y: 130, r: 6 },
];

export function ChaosToOrder() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const cx = 550;
  const cy = 395;
  const icon = spring({ frame: frame - 135, fps, config: { damping: 11, stiffness: 120 } });

  return (
    <AbsoluteFill>
      {NOTES.map((n, i) => {
        const enter = spring({ frame: frame - i * 6, fps, config: { damping: 13 } });
        const go = spring({ frame: frame - (96 + i * 4), fps, config: { damping: 18, stiffness: 90 } });
        const wobbleX = Math.sin(frame / 17 + i) * 9 * (1 - go);
        const wobbleY = Math.cos(frame / 21 + i * 2) * 11 * (1 - go);
        const fade = 1 - Math.min(1, Math.max(0, (go - 0.72) / 0.28));
        return (
          <div
            key={n.t}
            style={{
              position: 'absolute', left: lerp(n.x, cx - 120, go) + wobbleX, top: lerp(n.y, cy - 30, go) + wobbleY,
              transform: `rotate(${lerp(n.r, 0, go)}deg) scale(${enter * (1 - 0.8 * go)})`, opacity: fade * enter,
              background: n.c, color: '#1a1b22', padding: '22px 30px', borderRadius: 6, whiteSpace: 'nowrap',
              fontFamily: 'Bricolage Grotesque', fontWeight: 600, fontSize: 32, letterSpacing: '-0.01em',
              boxShadow: '0 18px 36px -14px rgba(60,40,10,0.45), 0 2px 0 rgba(0,0,0,0.06)',
            }}
          >
            {n.t}
          </div>
        );
      })}

      {/* ondas ao nascer o app */}
      {[0, 1, 2].map((k) => {
        const p = prog(frame, 140 + k * 14, 200 + k * 14);
        return (
          <div
            key={k}
            style={{
              position: 'absolute', left: cx - 130, top: cy - 130, width: 260, height: 260, borderRadius: 70,
              border: `3px solid ${C.indigo}`, opacity: (1 - p) * (frame > 140 ? 0.55 : 0), transform: `scale(${1 + p * 1.1})`,
            }}
          />
        );
      })}

      {/* o app */}
      <div
        style={{
          position: 'absolute', left: cx - 130, top: cy - 130, width: 260, height: 260, borderRadius: 70,
          background: 'linear-gradient(135deg, #2563eb, #4f46e5)', transform: `scale(${icon})`, opacity: icon,
          boxShadow: '0 40px 80px -20px rgba(55,48,163,0.7)', display: 'grid', placeItems: 'center',
        }}
      >
        <svg width={170} height={170} viewBox="96 104 320 300">
          <path d={HOUSE_PATH} fill="none" stroke="#fff" strokeWidth={28} strokeLinejoin="round" />
        </svg>
      </div>

      <div
        style={{
          position: 'absolute', left: 0, right: 0, top: cy + 175, textAlign: 'center', opacity: prog(frame, 175, 205),
          transform: `translateY(${(1 - prog(frame, 175, 205)) * 20}px)`, color: '#14161f',
          fontFamily: 'Instrument Serif', fontStyle: 'italic', fontSize: 64,
        }}
      >
        um só lugar.
      </div>
    </AbsoluteFill>
  );
}
