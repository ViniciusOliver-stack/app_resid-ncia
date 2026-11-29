import mOverview from '../assets/shots/m-overview.webp';
import mPantry from '../assets/shots/m-pantry.webp';
import mVr from '../assets/shots/m-vr.webp';
import { HeroLoop } from '../remotion/HeroLoop.tsx';
import { StatsCount } from '../remotion/StatsCount.tsx';
import { TotpRing } from '../remotion/TotpRing.tsx';
import type { SlideDef } from '../types.ts';
import { Anim, Bullet, Eyebrow, PhoneFrame, Reveal, Title } from '../ui.tsx';

const STACK = ['React 19', 'Vite', 'Tailwind 4', 'Hono', 'SQLite', 'PWA', 'Remotion'];

export const seguranca: SlideDef = {
  id: 'seguranca',
  theme: 'dark',
  notes: 'Segurança sem complicar a vida de ninguém: o administrador gera a senha e a pessoa troca no primeiro acesso, sem e-mail. Dá para ativar a verificação em duas etapas com app autenticador e códigos de recuperação. Cinco erros bloqueiam a conta por 15 minutos.',
  render: ({ active }) => (
    <>
      <div className="absolute left-[120px] top-[160px] w-[820px]">
        <Reveal i={0}><Eyebrow>Segurança</Eyebrow></Reveal>
        <Reveal i={1} className="mt-10"><Title size={100}>Senha forte, <em className="text-flame">duas etapas</em>, sem e-mail.</Title></Reveal>
        <ul className="mt-14 space-y-7">
          <Reveal i={3}><Bullet>O admin gera a senha; cada um troca no 1º acesso</Bullet></Reveal>
          <Reveal i={4}><Bullet>App autenticador e códigos de recuperação</Bullet></Reveal>
          <Reveal i={5}><Bullet>Bloqueio após 5 erros, sessão por aparelho</Bullet></Reveal>
        </ul>
      </div>
      <Anim comp={TotpRing} width={760} height={760} frames={18000} loop active={active} className="absolute left-[1040px] top-[150px]" />
    </>
  ),
};

export const celular: SlideDef = {
  id: 'celular',
  theme: 'dark',
  notes: 'No celular o app vira uma barra com as quatro abas do dia a dia e um menu Mais. Instala como aplicativo no Android e no iPhone, sem loja. As notificações chegam pelo próprio aplicativo instalado.',
  render: () => (
    <>
      <div className="absolute left-[120px] top-[190px] w-[700px]">
        <Reveal i={0}><Eyebrow>No celular</Eyebrow></Reveal>
        <Reveal i={1} className="mt-10"><Title size={104}>Instala como app. <em className="text-flame">Funciona no bolso.</em></Title></Reveal>
        <ul className="mt-14 space-y-7">
          <Reveal i={3}><Bullet>Android e iPhone, sem loja de apps</Bullet></Reveal>
          <Reveal i={4}><Bullet>Mesmas telas, pensadas para o polegar</Bullet></Reveal>
        </ul>
      </div>
      {([
        [mOverview, 'Visão geral no celular', 880, 130, -3, 2],
        [mVr, 'VR no celular', 1215, 250, 0, 3],
        [mPantry, 'Despensa no celular', 1550, 150, 3, 4],
      ] as const).map(([src, alt, left, top, rot, i]) => (
        <Reveal key={alt} pop i={i} className="absolute" style={{ left, top }}>
          <div className="float" style={{ ['--r' as string]: `${rot}deg`, ['--i' as string]: i }}>
            <PhoneFrame src={src} alt={alt} width={310} />
          </div>
        </Reveal>
      ))}
    </>
  ),
};

export const tecnico: SlideDef = {
  id: 'tecnico',
  theme: 'dark',
  notes: 'Por baixo, é um projeto enxuto: cinco fases entregues, onze telas, vinte e cinco tabelas num único arquivo SQLite e quarenta e sete testes automáticos protegendo as regras de dinheiro e de segurança.',
  render: ({ active }) => (
    <>
      <div className="absolute left-[120px] top-[96px] w-[1600px]">
        <Reveal i={0}><Eyebrow>Por baixo do capô</Eyebrow></Reveal>
        <Reveal i={1} className="mt-8"><Title size={96}>Pequeno por fora, <em className="text-flame">sólido por dentro.</em></Title></Reveal>
      </div>
      <Anim comp={StatsCount} width={1630} height={380} frames={150} active={active} className="absolute left-[120px] top-[400px]" />
      <div className="absolute left-[120px] top-[860px] flex flex-wrap gap-4">
        {STACK.map((s, i) => (
          <Reveal key={s} i={5 + i}>
            <span className="rounded-full border border-white/15 bg-white/[0.04] px-7 py-3 font-mono text-[28px] text-white/80">{s}</span>
          </Reveal>
        ))}
      </div>
    </>
  ),
};

export const fim: SlideDef = {
  id: 'fim',
  theme: 'dark',
  bare: true,
  notes: 'Fechamento. Próximos passos práticos: colocar no ar com HTTPS, testar o push num celular de verdade e cadastrar a casa de verdade. Depois, é morar nele.',
  render: ({ active }) => (
    <>
      <Anim comp={HeroLoop} width={1000} height={1000} frames={18000} loop active={active} className="absolute right-0 top-[40px] opacity-90" />
      <div className="absolute left-[120px] top-0 flex h-full w-[900px] flex-col justify-center gap-11">
        <Reveal i={0}><Eyebrow>Próximos passos</Eyebrow></Reveal>
        <Reveal i={1}><Title size={150}>Agora é <em className="text-flame">morar nele.</em></Title></Reveal>
        <ol className="space-y-6">
          {['Colocar no ar com HTTPS', 'Testar o push num celular de verdade', 'Cadastrar a casa de verdade'].map((t, i) => (
            <Reveal key={t} i={3 + i}>
              <li className="flex items-center gap-6 text-[40px] text-white/80">
                <span className="grid size-[56px] place-items-center rounded-full bg-flame font-mono text-[28px] font-bold text-ink">{i + 1}</span>
                {t}
              </li>
            </Reveal>
          ))}
        </ol>
      </div>
    </>
  ),
};
