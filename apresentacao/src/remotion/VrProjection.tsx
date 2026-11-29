import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { brl, C, dayLabel, prog } from './helpers.ts';

// Projeção do VR da casa: o gasto médio tira dinheiro todo dia e cada cartão recarrega no seu dia.
const BASE = '2026-11-20';
const DAYS = 60;
const START = 680;
const RATE = 58.27;
const RECHARGES: Record<number, number> = { 15: 600, 22: 550, 30: 400, 46: 600, 53: 550 };

const SERIES = (() => {
  const out = [START];
  for (let d = 1; d <= DAYS; d++) out.push(out[d - 1]! - RATE + (RECHARGES[d] ?? 0));
  return out;
})();

const W = 1360;
const H = 600;
const X0 = 120;
const X1 = 1320;
const Y0 = 70;
const Y1 = 510;
const V_MIN = -480;
const V_MAX = 740;
const x = (d: number) => X0 + (d / DAYS) * (X1 - X0);
const y = (v: number) => Y1 - ((v - V_MIN) / (V_MAX - V_MIN)) * (Y1 - Y0);

const LINE = SERIES.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
const AREA = `${LINE} L${x(DAYS)},${y(0)} L${x(0)},${y(0)} Z`;

// Último dia com dinheiro sem nenhuma recarga: 680 / 58,27 = 11 dias. Faltam 3 dias até a recarga do dia 15.
const LAST_DAY = 11;
const RECHARGE_DAY = 15;

export function VrProjection() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const reveal = prog(frame, 16, 150) * DAYS;
  const marker = prog(frame, 168, 196);
  const gap = prog(frame, 200, 232);

  return (
    <AbsoluteFill>
      <svg width={W} height={H}>
        <defs>
          <clipPath id="vr-reveal"><rect x={0} y={0} width={x(reveal)} height={H} /></clipPath>
          <clipPath id="vr-above"><rect x={0} y={0} width={W} height={y(0)} /></clipPath>
          <clipPath id="vr-below"><rect x={0} y={y(0)} width={W} height={H - y(0)} /></clipPath>
        </defs>

        {/* grade e eixos */}
        {[-400, 0, 400].map((v) => (
          <g key={v} opacity={prog(frame, 0, 20)}>
            <line x1={X0} x2={X1} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#6a7090' : 'rgba(255,255,255,0.08)'} strokeDasharray={v === 0 ? '8 8' : undefined} />
            <text x={X0 - 16} y={y(v) + 8} textAnchor="end" fontFamily="JetBrains Mono" fontSize={22} fill={v < 0 ? '#f87171' : C.muted}>
              {v === 0 ? 'R$ 0' : `${v < 0 ? '−' : ''}R$ ${Math.abs(v)}`}
            </text>
          </g>
        ))}
        {[0, 10, 20, 30, 40, 50, 60].map((d) => (
          <text key={d} x={x(d)} y={H - 38} textAnchor="middle" fontFamily="JetBrains Mono" fontSize={22} fill={C.muted} opacity={prog(frame, 6, 24)}>
            {dayLabel(BASE, d)}
          </text>
        ))}

        {/* faixa dos dias sem VR */}
        <g opacity={gap}>
          <rect x={x(LAST_DAY + 1)} y={Y0} width={x(RECHARGE_DAY) - x(LAST_DAY + 1)} height={Y1 - Y0} fill="rgba(255,106,43,0.2)" />
          <rect x={x(LAST_DAY + 1)} y={Y0} width={x(RECHARGE_DAY) - x(LAST_DAY + 1)} height={4} fill={C.flame} />
        </g>

        {/* a curva se revela da esquerda para a direita */}
        <g clipPath="url(#vr-reveal)">
          <g clipPath="url(#vr-above)"><path d={AREA} fill={C.azure} fillOpacity={0.2} /></g>
          <g clipPath="url(#vr-below)"><path d={AREA} fill="#ef4444" fillOpacity={0.3} /></g>
          <path d={LINE} fill="none" stroke="#5b8cff" strokeWidth={4} strokeLinejoin="round" />
        </g>

        {/* recargas */}
        {Object.entries(RECHARGES).map(([d, v]) => {
          const day = Number(d);
          const pop = spring({ frame: frame - (16 + (day / DAYS) * 134), fps, config: { damping: 10, stiffness: 160 } });
          return (
            <g key={d} opacity={reveal >= day ? 1 : 0}>
              <circle cx={x(day)} cy={y(SERIES[day]!)} r={11 * pop} fill={C.mint} stroke={C.ink} strokeWidth={3} />
              {day <= 30 && (
                <text x={x(day)} y={y(SERIES[day]!) - 24} textAnchor="middle" fontFamily="JetBrains Mono" fontWeight={700} fontSize={22} fill={C.mint} opacity={pop}>
                  +R$ {v}
                </text>
              )}
            </g>
          );
        })}

        {/* "vai até 01/12" */}
        <g opacity={marker}>
          <line x1={x(LAST_DAY + 0.5)} x2={x(LAST_DAY + 0.5)} y1={Y0 - 4} y2={Y1} stroke={C.flame} strokeWidth={3} strokeDasharray="6 8" />
          <g transform={`translate(${x(LAST_DAY + 0.5) - 190} ${8 - (1 - marker) * 14})`}>
            <rect width={380} height={52} rx={26} fill={C.flame} />
            <text x={190} y={35} textAnchor="middle" fontFamily="Bricolage Grotesque" fontWeight={700} fontSize={28} fill="#fff">
              o dinheiro vai até {dayLabel(BASE, LAST_DAY)}
            </text>
          </g>
        </g>
        <g opacity={gap}>
          {/* alinhado à esquerda da faixa (e à direita da linha tracejada), para a linha não cortar o texto */}
          <text x={x(LAST_DAY + 1) + 10} y={Y1 - 40} textAnchor="start" fontFamily="JetBrains Mono" fontWeight={700} fontSize={22} fill={C.flame}>
            3 dias
          </text>
          <text x={x(LAST_DAY + 1) + 10} y={Y1 - 14} textAnchor="start" fontFamily="JetBrains Mono" fontSize={20} fill={C.flame}>
            sem VR
          </text>
        </g>
        <text x={X1} y={Y0 - 22} textAnchor="end" fontFamily="JetBrains Mono" fontSize={22} fill={C.muted} opacity={prog(frame, 240, 262)}>
          saldo de hoje {brl(START)}
        </text>
      </svg>
    </AbsoluteFill>
  );
}
