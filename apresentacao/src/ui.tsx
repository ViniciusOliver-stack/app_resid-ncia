import { Player } from '@remotion/player';
import type { ComponentType, CSSProperties, ReactNode } from 'react';

export const cx = (...parts: (string | false | null | undefined)[]): string => parts.filter(Boolean).join(' ');

/** Entrada com atraso escalonado (`i` = posição na sequência). Só anima quando o slide está ativo. */
export function Reveal({ i = 0, pop = false, className, style, children }: {
  i?: number;
  pop?: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div className={cx(pop ? 'rv-pop' : 'rv', className)} style={{ ['--i' as string]: i, ...style }}>
      {children}
    </div>
  );
}

/** Rótulo pequeno em mono, no topo de cada slide. */
export function Eyebrow({ children, tone = 'dark' }: { children: ReactNode; tone?: 'dark' | 'paper' }) {
  return (
    <p className={cx('flex items-center gap-4 font-mono text-[26px] font-medium uppercase tracking-[0.22em]', tone === 'paper' ? 'text-flame' : 'text-flame')}>
      <span className="h-[3px] w-14 rounded-full bg-flame" />
      {children}
    </p>
  );
}

/** Título de slide: o trecho em itálico serifado (entre <em>) é o destaque. */
export function Title({ children, size = 108, className }: { children: ReactNode; size?: number; className?: string }) {
  return (
    <h1
      className={cx('font-display font-bold tracking-[-0.035em] [&_em]:font-serif [&_em]:font-normal [&_em]:italic [&_em]:tracking-[-0.02em]', className)}
      style={{ fontSize: size, lineHeight: 0.98, textWrap: 'balance' }}
    >
      {children}
    </h1>
  );
}

export function Bullet({ children, tone = 'dark' }: { children: ReactNode; tone?: 'dark' | 'paper' }) {
  return (
    <li className="flex items-start gap-6 text-[40px] leading-[1.25]">
      <span className="mt-[18px] size-[14px] shrink-0 rounded-full bg-flame" />
      <span className={tone === 'paper' ? 'text-ink/80' : 'text-white/80'}>{children}</span>
    </li>
  );
}

/** Janela do app: a captura já traz os controles do macOS, então só ganha moldura, sombra e brilho. */
export function MacWindow({ src, alt, width, className, style }: { src: string; alt: string; width: number; className?: string; style?: CSSProperties }) {
  return (
    <div
      className={cx('overflow-hidden rounded-[30px] border border-white/10 bg-ink-2 shadow-[0_50px_140px_-20px_rgba(0,0,0,0.85),0_0_0_1px_rgba(255,255,255,0.04),0_0_120px_-30px_rgba(99,102,255,0.55)]', className)}
      style={{ width, ...style }}
    >
      <img src={src} alt={alt} className="block h-auto w-full" draggable={false} />
    </div>
  );
}

/** Moldura de celular para as capturas mobile (390×844). */
export function PhoneFrame({ src, alt, width, className, style }: { src: string; alt: string; width: number; className?: string; style?: CSSProperties }) {
  const border = Math.round(width * 0.028);
  const strip = Math.round(width * 0.085);
  return (
    <div
      className={cx('relative overflow-hidden shadow-[0_50px_120px_-20px_rgba(0,0,0,0.9),0_0_90px_-30px_rgba(99,102,255,0.5)]', className)}
      style={{ width, borderRadius: width * 0.16, border: `${border}px solid #1b1e2b`, background: '#121212', ...style }}
    >
      {/* Faixa de status acima da tela: o recorte do app começa no cabeçalho, então o "notch" não pode cobri-lo. */}
      <div className="relative" style={{ height: strip }}>
        <span className="absolute left-1/2 -translate-x-1/2 rounded-full bg-black" style={{ top: strip * 0.28, width: width * 0.26, height: strip * 0.46 }} />
      </div>
      <img src={src} alt={alt} className="block h-auto w-full" draggable={false} />
    </div>
  );
}

const HOLD_FRAMES = 30 * 60 * 30; // 30 minutos a 30 quadros por segundo

/**
 * Encaixa uma composição do Remotion no slide. Só monta quando o slide está ativo, então a animação
 * recomeça do zero cada vez que o slide aparece. Composições "longas" (18000 quadros) rodam como laço.
 */
export function Anim({ comp, width, height, frames, fps = 30, active, loop = false, className, style, props }: {
  comp: ComponentType<any>;
  width: number;
  height: number;
  frames: number;
  fps?: number;
  active: boolean;
  loop?: boolean;
  className?: string;
  style?: CSSProperties;
  props?: Record<string, unknown>;
}) {
  return (
    <div className={className} style={{ width, height, ...style }} aria-hidden>
      {active && (
        <Player
          component={comp}
          inputProps={props ?? {}}
          // Ao terminar, o Player volta ao quadro 0 e a cena esvazia. Como cada composição segura o quadro
          // final depois da última transição, basta estender a duração: o slide fica "montado" durante a fala.
          durationInFrames={frames + HOLD_FRAMES}
          initiallyMuted
          fps={fps}
          compositionWidth={width}
          compositionHeight={height}
          loop={loop}
          autoPlay
          controls={false}
          clickToPlay={false}
          doubleClickToFullscreen={false}
          spaceKeyToPlayOrPause={false}
          acknowledgeRemotionLicense
          style={{ width, height }}
        />
      )}
    </div>
  );
}
