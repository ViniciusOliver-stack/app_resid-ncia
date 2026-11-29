import { ChevronLeft, ChevronRight, Maximize2, StickyNote } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cx } from './ui.tsx';
import type { SlideDef } from './types.ts';

const W = 1920;
const H = 1080;

const fromHash = (max: number): number => {
  const n = Number(window.location.hash.replace('#', ''));
  return Number.isInteger(n) && n >= 1 && n <= max ? n - 1 : 0;
};

/** Escala o palco 1920×1080 inteiro para caber na janela, sem reorganizar nada (letterbox se preciso). */
function useStage() {
  const [box, setBox] = useState({ scale: 1, x: 0, y: 0 });
  useEffect(() => {
    const fit = () => {
      const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
      setBox({ scale, x: (window.innerWidth - W * scale) / 2, y: (window.innerHeight - H * scale) / 2 });
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return box;
}

export function Deck({ slides }: { slides: SlideDef[] }) {
  const [index, setIndex] = useState(() => fromHash(slides.length));
  const [notes, setNotes] = useState(false);
  const [idle, setIdle] = useState(false);
  const stage = useStage();
  const touch = useRef<number | null>(null);
  const idleTimer = useRef<number>(0);

  const go = useCallback((n: number) => setIndex(Math.max(0, Math.min(slides.length - 1, n))), [slides.length]);
  const next = useCallback(() => setIndex((i) => Math.min(slides.length - 1, i + 1)), [slides.length]);
  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  useEffect(() => {
    window.history.replaceState(null, '', `#${index + 1}`);
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); next(); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); prev(); }
      else if (e.key === 'Home') go(0);
      else if (e.key === 'End') go(slides.length - 1);
      else if (e.key === 'n' || e.key === 'N') setNotes((v) => !v);
      else if (e.key === 'f' || e.key === 'F') void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, next, prev, slides.length]);

  // Os controles somem sozinhos quando o mouse para.
  useEffect(() => {
    const wake = () => {
      setIdle(false);
      window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(() => setIdle(true), 2600);
    };
    wake();
    window.addEventListener('mousemove', wake);
    window.addEventListener('touchstart', wake);
    return () => {
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('touchstart', wake);
      window.clearTimeout(idleTimer.current);
    };
  }, []);

  const current = slides[index]!;

  return (
    <div
      className="deck-viewport"
      onTouchStart={(e) => { touch.current = e.touches[0]?.clientX ?? null; }}
      onTouchEnd={(e) => {
        const start = touch.current;
        const end = e.changedTouches[0]?.clientX;
        touch.current = null;
        if (start === null || end === undefined || Math.abs(end - start) < 50) return;
        if (end < start) next(); else prev();
      }}
    >
      <div className="deck-stage" style={{ transform: `translate(${stage.x}px, ${stage.y}px) scale(${stage.scale})` }}>
        {slides.map((s, i) => (
          <section key={s.id} className={cx('slide', i === index && 'active')} data-theme={s.theme} aria-hidden={i !== index} aria-label={`Slide ${i + 1} de ${slides.length}`}>
            <div className="slide-body">
              {s.render({ active: i === index })}
              {!s.bare && (
                <div className={cx('pointer-events-none absolute bottom-[40px] left-[120px] right-[120px] flex justify-between font-mono text-[20px] uppercase tracking-[0.24em]', s.theme === 'paper' ? 'text-ink/45' : 'text-white/35')}>
                  <span>Casa · novembro de 2026</span>
                  <span>{String(i + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')}</span>
                </div>
              )}
            </div>
          </section>
        ))}
      </div>

      {/* progresso */}
      <div className="pointer-events-none fixed left-0 right-0 top-0 z-[1000] h-[4px] bg-white/5">
        <div className="h-full bg-gradient-to-r from-azure via-indigo to-flame transition-[width] duration-500" style={{ width: `${((index + 1) / slides.length) * 100}%` }} />
      </div>

      {/* notas de fala (fora do palco) */}
      {notes && (
        <div className="fixed inset-x-0 bottom-0 z-[1001] border-t border-white/10 bg-black/90 px-8 py-5 text-[17px] leading-relaxed text-zinc-200 backdrop-blur">
          <div className="mx-auto max-w-4xl">
            <p className="mb-1 font-mono text-[12px] uppercase tracking-[0.2em] text-flame">Notas · slide {index + 1}</p>
            {current.notes}
          </div>
        </div>
      )}

      <div className="deck-controls flex items-center gap-2 rounded-full border border-white/10 bg-black/60 p-1.5 backdrop-blur" data-idle={idle && !notes}>
        <button type="button" onClick={prev} disabled={index === 0} aria-label="Slide anterior" className="grid size-10 place-items-center rounded-full text-white/80 hover:bg-white/10 disabled:opacity-30">
          <ChevronLeft size={20} />
        </button>
        <span className="min-w-[72px] text-center font-mono text-[13px] tracking-widest text-white/70">{index + 1} / {slides.length}</span>
        <button type="button" onClick={next} disabled={index === slides.length - 1} aria-label="Próximo slide" className="grid size-10 place-items-center rounded-full text-white/80 hover:bg-white/10 disabled:opacity-30">
          <ChevronRight size={20} />
        </button>
        <span className="mx-1 h-5 w-px bg-white/15" />
        <button type="button" onClick={() => setNotes((v) => !v)} aria-label="Notas de fala (N)" aria-pressed={notes} className={cx('grid size-10 place-items-center rounded-full hover:bg-white/10', notes ? 'text-flame' : 'text-white/80')}>
          <StickyNote size={18} />
        </button>
        <button type="button" onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())} aria-label="Tela cheia (F)" className="grid size-10 place-items-center rounded-full text-white/80 hover:bg-white/10">
          <Maximize2 size={17} />
        </button>
      </div>
    </div>
  );
}
