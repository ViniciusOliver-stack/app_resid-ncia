# Apresentação do projeto Casa

Deck de 15 slides, feito no molde do [frontend-slides](https://github.com/zarazhangrui/frontend-slides)
(palco fixo 16:9 de 1920×1080, escalado inteiro para a janela) com animações em Remotion e estilo em Tailwind.

## Usar

```powershell
npm install
npm run build    # gera dist/index.html — UM arquivo, com tudo embutido, que abre offline com duplo clique
npm run pdf      # gera dist/Casa-apresentacao.pdf (precisa do Chrome ou Edge instalado)
npm run dev      # edição ao vivo em http://localhost:5180
```

**Teclas:** `→` `espaço` avançam · `←` voltam · `Home`/`End` · `N` notas de fala · `F` tela cheia.
No celular, deslize para o lado. O link `…/index.html#7` abre direto no slide 7.

## Como está organizado

| Pasta | O que tem |
|---|---|
| `src/slides/` | Os 15 slides (`part1`–`part3`), na ordem em `index.ts`. Cada um traz texto, tema e notas de fala |
| `src/remotion/` | 10 animações. Cada uma é um componente React que lê o quadro atual com `useCurrentFrame` |
| `src/assets/shots/` | Capturas reais do app (desktop e celular) em WebP |
| `src/viewport-base.css` | CSS obrigatório do frontend-slides, copiado sem alterações |
| `src/Deck.tsx` | Palco, navegação, notas, toque, tela cheia |

As animações só rodam enquanto o slide está ativo, então recomeçam do zero toda vez que o slide aparece.
Elas rodam dentro do `<Player>` do Remotion, no navegador, sem renderizar vídeo.

## Trocar as cores e fontes

Tudo em `src/index.css`, no bloco `@theme` (cores) e nos `@font-face` (fontes, já embutidas no arquivo final).
As animações do Remotion usam a mesma paleta em `src/remotion/helpers.ts`.

## Atualizar as capturas do app

As imagens são capturas de uma instalação de demonstração do app. Para trocar, substitua os arquivos
`src/assets/shots/d-*.webp` (janela do desktop, 1392×852) e `m-*.webp` (celular, 390×844).

## Licença do Remotion

O Remotion é gratuito para uso individual e para empresas de até 3 pessoas; acima disso exige licença paga
([remotion.pro](https://www.remotion.pro/license)). Este deck usa só o `<Player>`, com `acknowledgeRemotionLicense`.
