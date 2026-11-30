# Casa

App de controle da residência: contas fixas, compras da casa, acerto entre moradores, VR com projeção,
despensa, lista de compras, avisos e notificações. React + Hono + SQLite/libSQL, instalável como app (PWA).
Roda no seu computador (arquivo SQLite) ou 100% grátis na Vercel + Turso.

## Rodar no seu computador

Precisa do Node 24 ou mais novo. Sem configurar nada, o banco é um arquivo SQLite em `data/casa.db`.

```powershell
npm install
npm run create-admin -w server -- vini "Vinicius"   # mostra a senha temporária uma vez
npm run dev                                          # abre em http://localhost:5173
```

No primeiro acesso a pessoa troca a senha. O administrador cria os outros moradores em **Moradores**
(a senha de cada um é gerada na tela; nada vai por e-mail).

Esqueceu a senha do administrador? `npm run reset-password -w server -- <login>`.

## Colocar no ar de graça: Vercel + Turso

O site (`web/`) e a API (`server/`) vão juntos para a Vercel, no mesmo endereço. O banco fica no **Turso**
(SQLite hospedado, plano gratuito), porque a Vercel não tem disco que persista.

**1. Banco no Turso** (turso.tech → criar conta → instalar a CLI `turso`)

```bash
turso auth login
turso db create casa
turso db show casa --url          # libsql://casa-<você>.turso.io   → TURSO_DATABASE_URL
turso db tokens create casa       # eyJ...                          → TURSO_AUTH_TOKEN
```

**2. Segredos.** Gere e guarde num lugar seguro (trocar depois desloga todo mundo e reinscreve os aparelhos):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # APP_SECRET (cifra o 2FA)
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"   # CRON_SECRET
npm run vapid -w server                                                    # VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (push)
```

**3. Criar as tabelas e o administrador no Turso** (do seu computador, apontando para o banco de lá).
Coloque `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` e `APP_SECRET` em `server/.env` e rode:

```powershell
npm run migrate -w server
npm run create-admin -w server -- vini "Vinicius"      # mostra a senha temporária uma vez
```

Depois comente as linhas `TURSO_*` do `server/.env`, para o desenvolvimento voltar a usar o arquivo local.

**4. Vercel** (vercel.com → Add New → Project → importe o repositório do GitHub). Não mexa em Root Directory,
Framework nem comandos: o `vercel.json` já define tudo. Em **Environment Variables** cadastre:

| Variável | Valor |
|---|---|
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | do passo 1 |
| `APP_SECRET`, `CRON_SECRET` | do passo 2 |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | do passo 2 |
| `APP_ORIGIN` | o endereço final, ex.: `https://casa-vini.vercel.app` (sem barra no fim) |
| `TRUST_PROXY` | `1` |

Faça o deploy. Se o endereço que a Vercel der for diferente do `APP_ORIGIN`, corrija a variável e faça
**Redeploy**; sem isso todo login falha com "Origem não permitida".

**Como funciona por baixo**
- O build gera `server/dist/vercel.mjs` (a API inteira em um arquivo) e `api/index.mjs` o expõe; `/api/*` vai para ele.
- Alertas automáticos (conta vencendo, VR acabando, despensa): o plano grátis da Vercel só permite 1 cron por dia
  (`/api/cron/alerts`, 9h UTC). Além dele, **quem abre o app dispara os alertas se já passaram 15 minutos**.
  Quer alertas pontuais mesmo sem ninguém abrir? Agende uma chamada a cada 15 min em cron-job.org:
  `GET https://SEU-APP.vercel.app/api/cron/alerts` com o cabeçalho `Authorization: Bearer <CRON_SECRET>`.
- O limite de tentativas de login fica no banco (cada requisição pode cair em uma instância diferente).
- Cada consulta é uma chamada de rede ao Turso (dezenas de ms): a tela inicial pode levar cerca de 1 s. É normal.
- Backup: `turso db shell casa .dump > casa.sql` (o Turso também guarda pontos de restauração).

## Ler nota de mercado por foto

Na **Despensa**, o botão **Ler nota** recebe até 4 arquivos da nota fiscal (foto, **PDF** ou o **XML** da NF-e, que dá a leitura mais exata), o Gemini (Google) lê item por item e o app mostra uma lista para você **conferir e corrigir** antes de lançar no estoque (e no VR, se for o caso). Nada é salvo sem a sua confirmação, e os arquivos da nota não ficam guardados. Boletos e comprovantes aceitam foto ou PDF (até cerca de 1 MB).

1. Crie uma chave grátis em aistudio.google.com/apikey.
2. Cadastre `GEMINI_API_KEY` (no `server/.env` ou nas variáveis da Vercel) e faça Redeploy. Sem a chave o botão não aparece.
3. O modelo é escolhido sozinho: o app pergunta ao Google qual "flash" estável existe e usa o de maior versão, e troca sozinho se um sair do ar. Só defina `GEMINI_MODEL` se quiser fixar um modelo específico.

Limites: 12 leituras por hora por pessoa (para não esgotar a cota gratuita). **Privacidade:** no plano gratuito o Google pode usar as imagens para melhorar seus modelos; por isso o app avisa para não fotografar CPF nem cartão.

### Boletos e comprovantes por foto

Com a mesma chave `GEMINI_API_KEY`, três lugares ganham um botão de foto:
- **Compras da casa → Novo item → "Preencher com a foto do boleto"**: lê nome, valor e vencimento.
- **Contas do mês, em conta de valor variável (luz, água) → "Ler boleto"**: preenche o valor do mês.
- **Registrar pagamento → "Preencher com a foto do comprovante"**: lê valor, data e forma (Pix, transferência…), e escolhe sozinho o item em aberto que tiver exatamente esse valor.

No boleto, se a linha digitável (47 ou 48 dígitos) for legível, **valor e vencimento saem do cálculo do código**, não da IA, e só valem se os dígitos verificadores baterem. Mesmo assim, tudo é conferido por você antes de salvar.

**A foto do boleto e do comprovante fica guardada** (no próprio banco, reduzida para cerca de 300 a 700 KB) e **todos os moradores logados conseguem abrir** ("Ver boleto", "Ver comprovante"): serve de prova entre vocês. Fotos lidas mas nunca usadas são apagadas depois de 2 dias. Notas de mercado não são guardadas. Cada pessoa pode fazer 20 leituras por hora, somando notas, boletos e comprovantes.

## Colocar no ar em um servidor próprio

O banco é um arquivo SQLite, então o servidor precisa de **disco que não se apaga** (um computador da casa,
VPS, ou Fly.io/Railway com volume).

```powershell
npm run build                  # compila o front em web/dist
copy server\.env.example server\.env   # e preencha (veja abaixo)
npm start                      # o próprio servidor entrega o app e a API
```

Variáveis em `server/.env`:

| Variável | O que é |
|---|---|
| `NODE_ENV=production` | Liga cookie `Secure` e exige `APP_SECRET` |
| `APP_ORIGIN` | Endereço público exato, ex.: `https://casa.exemplo.com` (sem barra no fim) |
| `APP_SECRET` | 64 caracteres hex que cifram o segredo do 2FA. Gere com `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `DB_PATH` | Onde fica o arquivo do banco |
| `TRUST_PROXY=1` | Só se houver proxy na frente (Caddy, nginx) |
| `APP_TIMEZONE` | Fuso da casa (padrão `America/Sao_Paulo`): define "hoje" e a virada do mês |
| `HOST`, `PORT` | Onde o servidor escuta (padrão `127.0.0.1:3000`) |

### HTTPS é obrigatório para o celular

Notificações push e a instalação do app exigem HTTPS (só `localhost` dispensa). O jeito mais simples é um
proxy que cuida do certificado. Exemplo com Caddy:

```
casa.exemplo.com {
  reverse_proxy 127.0.0.1:3000
}
```

Com o proxy, use `TRUST_PROXY=1`. O servidor deve escutar só em `127.0.0.1`.

### Instalar no celular

- **Android (Chrome):** menu ⋮ → *Instalar app*.
- **iPhone (Safari):** Compartilhar → *Adicionar à Tela de Início*. O push só funciona com o app instalado assim.

Depois, em **Avisos → Notificações → Ativar notificações**.

## Backup

```powershell
npm run backup -w server        # copia o banco (com o app rodando) + app.key + vapid.json
```

Cada backup vai para `data/backups/casa-<data>/`; ficam os 14 mais recentes. Agende no Agendador de Tarefas
do Windows (ou `cron`) e **guarde uma cópia fora do computador**.

Para restaurar: pare o app, copie `casa.db` de volta para o `DB_PATH`, e junto `app.key` e `vapid.json` para
a mesma pasta. Sem o `app.key` ninguém consegue entrar com 2FA; sem o `vapid.json` cada aparelho precisa
ativar as notificações de novo.

## Segurança em uma página

- Senhas com scrypt; mínimo de 12 caracteres e nota 3/4 num estimador (inclui palavras em português).
- 2FA por app autenticador (TOTP) + 8 códigos de recuperação de uso único; segredo cifrado no banco.
- Sessão em cookie `HttpOnly`, `SameSite=Strict`; token guardado só como hash; bloqueio de 15 min após 5 erros.
- Toda rota confere a sessão e o papel (a proteção que o SQLite não tem por linha, como o RLS do Postgres).
- Proteção contra CSRF (origem + JSON), cabeçalhos de segurança e CSP restritiva.
- Tudo o que cada pessoa faz fica registrado na aba **Atividade**.

## Desenvolvimento

```powershell
npm test            # 76 testes do servidor (regras de dinheiro, segurança, alertas)
npm run typecheck   # servidor e front
npm run build       # compila o front
node scripts/make-icons.mjs   # regera os ícones do app
```

Valores em dinheiro são sempre inteiros em centavos. Migrações ficam em `server/src/migrations` e rodam
sozinhas ao subir o servidor; **nunca edite uma migração que já foi aplicada**, crie uma nova.
