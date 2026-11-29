# Documento de Especificação de Requisitos: Assistente Doméstico

## 1. Visão Geral do Projeto
O objetivo é criar um aplicativo web (Desktop-first) de uso interno para auxiliar na gestão de uma casa. O sistema atua como um assistente doméstico para os moradores, permitindo gerenciar contas, lista de mercado e troca de mensagens/avisos.

## 2. Telas e Funcionalidades Core

### 2.1. Compras & Contas (Gestão Financeira)
- **Objetivo:** Cadastrar e visualizar compras feitas para a casa (ex: móveis, eletrodomésticos).
- **Dados de cada item:**
  - Título / Nome do item.
  - Descrição detalhada.
  - Ícone representativo (ex: pacote, geladeira, ferramenta).
  - Valor Total e Valor já pago.
  - Divisão de custos: Quanto cada morador pagou (ex: Vinicius pagou X, Esposa pagou Y).
  - Loja/Onde foi comprado.
  - Forma de pagamento (ex: Pix, Cartão de Crédito).
  - Status (Pago, Pendente).
- **Recursos Visuais:**
  - Barra de progresso mostrando a porcentagem do valor pago em relação ao total.
  - Etiquetas (badges) indicando se o status é "Pago" ou "Pendente".

### 2.2. Feira & Despensa
- **Objetivo:** Gerenciar a lista de compras do mercado e itens da despensa.
- **Estrutura de exibição:**
  - Tabela listando os itens.
  - Status de disponibilidade: "Acabando", "Comprar", "Tem".
  - Responsável pela compra de cada item (atribuído a um morador específico ou sem atribuição).

### 2.3. Central de Avisos (Notificações)
- **Objetivo:** Sistema de comunicação e tarefas entre os moradores da casa.
- **Funcionalidades:**
  - Formulário para criar um novo aviso (input de texto).
  - Seleção do responsável/destinatário do aviso (ex: Vinicius, Esposa, Todos).
  - Botão de enviar.
  - Feed listando as notificações ativas, informando quem deve realizar a tarefa e há quanto tempo o aviso foi criado.
  - Botão de "Concluir" para remover/arquivar a tarefa.

## 3. Comportamento e Estado (State Management)
- O aplicativo deve ser uma *Single Page Application* (SPA).
- A navegação entre "Compras", "Feira" e "Avisos" deve ocorrer através de uma barra lateral (Sidebar) mudando a aba ativa via estado, sem recarregar a página.
- O formulário de avisos deve adicionar novos itens dinamicamente à lista de notificações na tela.