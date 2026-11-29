# Guia de Interface, Design e UI/UX (Design System)

## 1. Estética Geral e Inspiração
- **Tema:** Dark Mode obrigatório (tons escuros e profundos).
- **Estilo:** Inspirado no macOS (Apple). O aplicativo não deve ocupar a tela inteira, mas sim parecer uma "janela flutuante" centralizada no navegador, com bordas arredondadas e sombras profundas (shadow-2xl).
- **Formatos:** Elementos internos (botões, badges, inputs) devem ter o estilo "pill-shaped" (totalmente arredondados, `rounded-full`) ou `rounded-3xl` para os cards principais.

## 2. Paleta de Cores (Referência Tailwind)
- **Fundo do App (Background do navegador):** Muito escuro, como `bg-[#0a0a0a]`.
- **Fundo da Janela Principal:** Cinza muito escuro, `bg-[#121212]`.
- **Sidebar:** Leve gradiente para criar profundidade, ex: `from-[#1c1c1c] to-[#151515]`.
- **Cards e Elementos Internos:** `bg-[#252525]` com hover e bordas sutis (`border-[#333]`).
- **Textos:** Títulos em branco (`text-white`), textos secundários em tons de cinza (`text-zinc-500` ou `text-zinc-400`).
- **Gradientes e Destaques (Accent Colors):**
  - Azul/Indigo: `from-blue-600 to-indigo-600` (usado em botões principais e barra de progresso).
  - Verde, Laranja e Vermelho (Status): Usados em badges e botões de ação secundários, sempre com opacidade reduzida no fundo (ex: `bg-green-500/10 text-green-400`).

## 3. Elementos Específicos da Interface
- **Controles de Janela (macOS):** No topo da Sidebar, incluir três pequenos círculos coloridos simulando os botões de fechar, minimizar e maximizar da Apple (Vermelho `#ff5f56`, Amarelo `#ffbd2e`, Verde `#27c93f`).
- **Avatares:** Pequenos círculos coloridos com as iniciais dos moradores (ex: 'V' em azul, 'E' em roxo) para identificar quem pagou ou de quem é a tarefa.
- **Ícones:** Utilizar a biblioteca **Lucide React** (strokeWidth sutil, ícones modernos e limpos).

## 4. Estrutura do Layout (Grid / Flexbox)
- **Container Principal:** `flex h-[85vh] max-w-6xl rounded-3xl overflow-hidden`.
- **Sidebar (Esquerda):** Largura fixa (ex: `w-64`), contendo navegação e perfil da casa.
- **Área de Conteúdo (Direita):** Ocupa o restante do espaço (`flex-1`), com scroll interno (`overflow-y-auto`).
- **Cards de Compras:** Usar um Grid (`grid-cols-1 lg:grid-cols-2`) para distribuir as compras lado a lado em telas maiores.