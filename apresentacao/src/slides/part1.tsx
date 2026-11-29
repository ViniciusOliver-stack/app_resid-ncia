import overview from '../assets/shots/d-overview.webp';
import { ChaosToOrder } from '../remotion/ChaosToOrder.tsx';
import { CreditFlow } from '../remotion/CreditFlow.tsx';
import { HeroLoop } from '../remotion/HeroLoop.tsx';
import { SplitRent } from '../remotion/SplitRent.tsx';
import type { SlideDef } from '../types.ts';
import { Anim, Bullet, Eyebrow, MacWindow, Reveal, Title } from '../ui.tsx';

export const part1: SlideDef[] = [
  // ── 1. CAPA
  {
    id: 'capa',
    theme: 'dark',
    bare: true,
    notes: 'Abertura. A ideia em uma frase: três pessoas dividem uma casa e o app responde, sem discussão, quem pagou, quanto falta e o que acabou. As bolinhas girando são os módulos que vamos ver.',
    render: ({ active }) => (
      <>
        <Anim comp={HeroLoop} width={1000} height={1000} frames={18000} loop active={active} className="absolute right-0 top-[40px]" />
        <div className="absolute left-[120px] top-0 flex h-full w-[860px] flex-col justify-center gap-11">
          <Reveal i={0}><Eyebrow>Apresentação do projeto</Eyebrow></Reveal>
          <Reveal i={1}><Title size={150}>A casa, <em className="text-flame">organizada.</em></Title></Reveal>
          <Reveal i={3}>
            <p className="max-w-[760px] text-[42px] leading-[1.25] text-white/70">Contas, VR, despensa e avisos de três moradores num só lugar.</p>
          </Reveal>
        </div>
        <Reveal i={5} className="absolute bottom-[64px] left-[120px] font-mono text-[22px] uppercase tracking-[0.24em] text-white/40">novembro de 2026</Reveal>
      </>
    ),
  },

  // ── 2. O PROBLEMA
  {
    id: 'problema',
    theme: 'paper',
    notes: 'O ponto de partida é real: planilha, grupo de WhatsApp, caderninho. Cada coisa guarda um pedaço da resposta. Esperem a animação terminar: tudo isso vira um lugar só.',
    render: ({ active }) => (
      <>
        <Anim comp={ChaosToOrder} width={1100} height={820} frames={300} active={active} className="absolute right-[20px] top-[110px]" />
        <div className="absolute left-[120px] top-[140px] w-[690px]">
          <Reveal i={0}><Eyebrow tone="paper">O problema</Eyebrow></Reveal>
          <Reveal i={1} className="mt-10"><Title size={98}>Quem pagou? Quanto falta? <em className="text-flame">Acabou o quê?</em></Title></Reveal>
          <Reveal i={3} className="mt-12">
            <p className="text-[40px] leading-[1.3] text-ink/70">Planilha, grupo de WhatsApp, caderninho e memória. Cada um sabe um pedaço; ninguém sabe tudo.</p>
          </Reveal>
        </div>
      </>
    ),
  },

  // ── 3. A IDEIA
  {
    id: 'ideia',
    theme: 'dark',
    notes: 'Esta é a tela inicial, com dados de demonstração. Ela junta o que importa para quem abriu o app: o que vence nesta semana, quem deve a quem e até quando o VR dura. Em casa vazia, ela vira um passo a passo para começar.',
    render: () => (
      <>
        <div className="absolute left-[120px] top-[150px] w-[610px]">
          <Reveal i={0}><Eyebrow>A ideia</Eyebrow></Reveal>
          <Reveal i={1} className="mt-10"><Title size={112}>Abriu o app, <em className="text-flame">já sabe.</em></Title></Reveal>
          <ul className="mt-14 space-y-8">
            <Reveal i={3}><Bullet>O que vence esta semana</Bullet></Reveal>
            <Reveal i={4}><Bullet>Quem deve a quem</Bullet></Reveal>
            <Reveal i={5}><Bullet>Até quando o VR dura</Bullet></Reveal>
          </ul>
        </div>
        <Reveal pop i={2} className="absolute left-[780px] top-[170px]">
          <div className="float" style={{ ['--r' as string]: '0deg' }}>
            <MacWindow src={overview} alt="Tela de visão geral do app" width={1060} />
          </div>
        </Reveal>
      </>
    ),
  },

  // ── 4. CONTAS FIXAS
  {
    id: 'contas',
    theme: 'dark',
    notes: 'Contas fixas: a cobrança do mês nasce sozinha. A divisão é igual por padrão, mas dá para dar peso diferente por conta, por exemplo quando alguém usa o quarto maior. Cada conta tem tags, vencimento e data de início.',
    render: ({ active }) => (
      <>
        <div className="absolute left-[120px] top-[150px] w-[720px]">
          <Reveal i={0}><Eyebrow>Contas fixas</Eyebrow></Reveal>
          <Reveal i={1} className="mt-10"><Title size={100}>Dividir por três, <em className="text-flame">sem calculadora.</em></Title></Reveal>
          <ul className="mt-14 space-y-7">
            <Reveal i={3}><Bullet>A cobrança do mês nasce sozinha</Bullet></Reveal>
            <Reveal i={4}><Bullet>Igual por padrão, com peso por conta</Bullet></Reveal>
            <Reveal i={5}><Bullet>Tags, vencimento e data de início</Bullet></Reveal>
          </ul>
        </div>
        <Anim comp={SplitRent} width={1000} height={760} frames={330} active={active} className="absolute right-[90px] top-[170px]" />
      </>
    ),
  },

  // ── 5. PAGAMENTO E CRÉDITO
  {
    id: 'credito',
    theme: 'dark',
    notes: 'Aqui está uma regra que pediram: pagou 500? Você escolhe onde abater. Pode ir nas contas mais antigas, em itens específicos ou virar crédito. O que sobra fica guardado e abate o mês seguinte sozinho.',
    render: ({ active }) => (
      <>
        <div className="absolute left-[120px] top-[96px] w-[1500px]">
          <Reveal i={0}><Eyebrow>Pagamentos</Eyebrow></Reveal>
          <Reveal i={1} className="mt-8"><Title size={92}>Pagou 500? <em className="text-flame">Abata onde quiser.</em></Title></Reveal>
        </div>
        <Anim comp={CreditFlow} width={1200} height={680} frames={330} active={active} className="absolute left-[120px] top-[330px]" />
        <div className="absolute left-[1400px] top-[360px] w-[400px]">
          <ul className="space-y-10">
            <Reveal i={4}><Bullet>Nas contas mais antigas, em itens ou como crédito</Bullet></Reveal>
            <Reveal i={5}><Bullet>O crédito abate o mês seguinte sozinho</Bullet></Reveal>
          </ul>
        </div>
      </>
    ),
  },
];
