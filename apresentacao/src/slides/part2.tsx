import activity from '../assets/shots/d-activity.webp';
import list from '../assets/shots/d-list.webp';
import mList from '../assets/shots/m-list.webp';
import pantry from '../assets/shots/d-pantry.webp';
import settle from '../assets/shots/d-settle.webp';
import { PantryPrediction } from '../remotion/PantryPrediction.tsx';
import { PushNotifications } from '../remotion/PushNotifications.tsx';
import { VrProjection } from '../remotion/VrProjection.tsx';
import type { SlideDef } from '../types.ts';
import { Anim, Bullet, Eyebrow, MacWindow, PhoneFrame, Reveal, Title } from '../ui.tsx';

export const part2: SlideDef[] = [
  // ── 6. ACERTO
  {
    id: 'acerto',
    theme: 'dark',
    notes: 'Quando alguém paga a parte de outro morador, o app registra e a dívida aparece em Acerto. O repasse baixa a dívida e nunca passa do que está devendo. Todo mundo vê o histórico.',
    render: () => (
      <>
        <div className="absolute left-[120px] top-[170px] w-[640px]">
          <Reveal i={0}><Eyebrow>Acerto</Eyebrow></Reveal>
          <Reveal i={1} className="mt-10"><Title size={118}>Quem deve a <em className="text-flame">quem.</em></Title></Reveal>
          <Reveal i={3} className="mt-12">
            <p className="text-[40px] leading-[1.3] text-white/70">Pagou a parte de outro morador? O app lembra. Repasse registrado, dívida baixa.</p>
          </Reveal>
        </div>
        <Reveal pop i={2} className="absolute left-[800px] top-[190px]">
          <div className="float" style={{ ['--r' as string]: '0deg' }}>
            <MacWindow src={settle} alt="Tela de acerto entre moradores" width={1000} />
          </div>
        </Reveal>
      </>
    ),
  },

  // ── 7. VR
  {
    id: 'vr',
    theme: 'dark',
    notes: 'A funcionalidade que mais pesou: o VR. Cada morador tem o seu cartão, com dia e valor de recarga diferentes. O app mede o gasto médio e responde: nesse ritmo, o dinheiro vai até quando. A faixa laranja mostra os dias sem VR antes da próxima recarga.',
    render: ({ active }) => (
      <>
        <div className="absolute left-[120px] top-[96px] w-[1680px]">
          <Reveal i={0}><Eyebrow>VR</Eyebrow></Reveal>
          <Reveal i={1} className="mt-8"><Title size={96}>Nesse ritmo, o dinheiro vai até <em className="text-flame">01/12.</em></Title></Reveal>
          <Reveal i={2} className="mt-6">
            <p className="text-[38px] text-white/60">Um cartão por morador, cada um com a sua data de recarga.</p>
          </Reveal>
        </div>
        <Anim comp={VrProjection} width={1360} height={600} frames={300} active={active} className="absolute left-[280px] top-[410px]" />
      </>
    ),
  },

  // ── 8. DESPENSA
  {
    id: 'despensa',
    theme: 'dark',
    notes: 'A despensa aprende. Cada compra que acaba registra quanto durou. Com a média das últimas três, o app diz quando a atual deve acabar, e avisa antes.',
    render: ({ active }) => (
      <>
        <div className="absolute left-[120px] top-[96px] w-[1500px]">
          <Reveal i={0}><Eyebrow>Despensa</Eyebrow></Reveal>
          <Reveal i={1} className="mt-8"><Title size={92}>O app aprende <em className="text-flame">quanto dura o arroz.</em></Title></Reveal>
          <Reveal i={2} className="mt-5">
            <p className="text-[38px] text-white/60">Cada compra que acaba ensina a próxima previsão.</p>
          </Reveal>
        </div>
        <Anim comp={PantryPrediction} width={900} height={700} frames={300} active={active} className="absolute left-[120px] top-[360px]" />
        <Reveal pop i={3} className="absolute left-[1020px] top-[420px]">
          <div className="float" style={{ ['--r' as string]: '0deg' }}>
            <MacWindow src={pantry} alt="Tela da despensa" width={800} />
          </div>
        </Reveal>
      </>
    ),
  },

  // ── 9. LISTA DE COMPRAS
  {
    id: 'lista',
    theme: 'dark',
    notes: 'A lista fecha o ciclo. Marcou o que comprou, informa o preço e se foi no VR: cada item vira estoque na despensa e, se foi no VR, sai do cartão. Quando algo está acabando na despensa, entra na lista sozinho.',
    render: () => (
      <>
        <div className="absolute left-[120px] top-[130px] w-[640px]">
          <Reveal i={0}><Eyebrow>Lista de compras</Eyebrow></Reveal>
          <Reveal i={1} className="mt-9"><Title size={90}>Finalizou a compra? <em className="text-flame">Tudo se atualiza.</em></Title></Reveal>
          <ul className="mt-12 space-y-7">
            <Reveal i={3}><Bullet>Itens atribuídos a cada morador</Bullet></Reveal>
            <Reveal i={4}><Bullet>Acabando na despensa? Entra na lista</Bullet></Reveal>
            <Reveal i={5}><Bullet>Pagou com VR? Sai do cartão</Bullet></Reveal>
          </ul>
        </div>
        <Reveal pop i={2} className="absolute left-[820px] top-[170px]">
          <MacWindow src={list} alt="Tela da lista de compras" width={980} />
        </Reveal>
        <Reveal pop i={4} className="absolute left-[1490px]" style={{ top: 270 }}>
          <div className="float" style={{ ['--r' as string]: '3deg' }}>
            <PhoneFrame src={mList} alt="Lista de compras no celular" width={300} />
          </div>
        </Reveal>
      </>
    ),
  },

  // ── 10. AVISOS E PUSH
  {
    id: 'avisos',
    theme: 'dark',
    notes: 'O app avisa antes de virar problema: conta vencendo ou vencida, VR acabando antes da recarga, item da despensa por acabar e recados entre moradores. Chega como notificação do sistema, mesmo com o app fechado, quando instalado no celular.',
    render: ({ active }) => (
      <>
        <div className="absolute left-[120px] top-[170px] w-[800px]">
          <Reveal i={0}><Eyebrow>Avisos e notificações</Eyebrow></Reveal>
          <Reveal i={1} className="mt-10"><Title size={104}>O app avisa <em className="text-flame">antes</em> de virar problema.</Title></Reveal>
          <ul className="mt-14 space-y-6">
            <Reveal i={3}><Bullet>Conta vencendo ou vencida</Bullet></Reveal>
            <Reveal i={4}><Bullet>VR acabando antes da recarga</Bullet></Reveal>
            <Reveal i={5}><Bullet>Item da despensa por acabar</Bullet></Reveal>
            <Reveal i={6}><Bullet>Recado de um morador para outro</Bullet></Reveal>
          </ul>
        </div>
        <Anim comp={PushNotifications} width={760} height={980} frames={400} active={active} className="absolute left-[1040px] top-[40px]" />
      </>
    ),
  },
];

// ── 12 fica em part3 (precisa de imagens e de composições diferentes). A atividade usa o mesmo molde das janelas acima.
export const activitySlide: SlideDef = {
  id: 'atividade',
  theme: 'dark',
  notes: 'Transparência entre os moradores: a aba Atividade mostra quem fez o quê, com horário e valor. O administrador ainda vê acessos e mudanças de cadastro.',
  render: () => (
    <>
      <div className="absolute left-[120px] top-[170px] w-[640px]">
        <Reveal i={0}><Eyebrow>Atividade</Eyebrow></Reveal>
        <Reveal i={1} className="mt-10"><Title size={104}>Tudo o que cada um fez, <em className="text-flame">à vista.</em></Title></Reveal>
        <Reveal i={3} className="mt-12">
          <p className="text-[40px] leading-[1.3] text-white/70">Uma linha do tempo com quem fez, quando e quanto.</p>
        </Reveal>
      </div>
      <Reveal pop i={2} className="absolute left-[800px] top-[190px]">
        <div className="float" style={{ ['--r' as string]: '0deg' }}>
          <MacWindow src={activity} alt="Tela de atividade dos moradores" width={1000} />
        </div>
      </Reveal>
    </>
  ),
};
