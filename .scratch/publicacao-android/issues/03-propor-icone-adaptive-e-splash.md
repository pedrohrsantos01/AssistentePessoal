# 03 — Propor ícone, adaptive icon e splash

Status: ready-for-human
Blocked by: none

Origem: Q91; tokens de [spec/11](../../../specs/11-design-system.md) e `docs/design/tokens-prototipo-app.json`.

## Escopo

- Proposta base: Holograma escuro (base `#04090F`, destaque `#63F5D8`), marca tipográfica Chakra Petch já licenciada (SIL OFL) ou símbolo geométrico; nenhuma cor/fonte fora dos tokens.
- Artefatos: ícone 1024², adaptive foreground/background (zona segura 66%), monochrome (ícone temático Android 13+), splash com fundo do token e versão clara/escura.
- Prancha de aprovação PNG com: launcher em máscaras círculo/squircle, tema claro/escuro, splash, ícone da Play 512².
- Até 2 variações. Se Pedro fornecer arte, aplicar a arte dele.
- Após aprovação: ligar em `app.config.ts` (`icon`, `android.adaptiveIcon`, splash via plugin compatível com SDK 57) só no produto.

## Critérios de aceite

- Pedro aprova por escrito em `## Comments` antes de ligar no config.
- Contraste destaque/base ≥ 3:1 para elementos gráficos.
- Build de produção mostra ícone/splash no emulador (screenshot na evidência); harnesses intactos.
- `pnpm typecheck && pnpm lint && pnpm test` verdes; jornada Android visível verde.

## Arquivos

`app/assets/brand/*` (novo), `docs/design/evidencias/<data>/icone-proposta.png`, `app/app.config.ts`, possivelmente `app/package.json` (plugin de splash).

## Resultado

Concluída: proposta entregue, aguardando aprovação de Pedro (16/11/2026, commit a8e6212)

- `app/assets/brand/proposta/prancha-aprovacao.svg`: duas variações (A Pulso, B Colchetes) com launcher em círculo/squircle sobre papel de parede claro/escuro, monocromático em tema claro/escuro, ícone 1024², Play 512², splash claro/escuro e guia da zona segura de 66 dp.
- Por variação: `*-icon-1024.svg`, `*-adaptive-foreground.svg`, `*-adaptive-background.svg`, `*-monochrome.svg`, `*-splash-claro.svg`, `*-splash-escuro.svg`. Gerador: `app/assets/brand/gerar-proposta.py`.
- Só cores dos tokens Holograma; contraste destaque/base 14,8:1 (escuro) e 4,7:1 (claro), acima de 3:1. Símbolo geométrico, sem fonte embutida.
- Nada ligado ao `app.config.ts`.

Pendente: aprovação escrita de Pedro em Comments. Depois: rasterizar os PNG (prancha em `docs/design/evidencias/<data>/icone-proposta.png`, não gerada agora por falta de rasterizador local e com gradle/docker suspensos), ligar `icon`/`adaptiveIcon`/splash só no produto e tirar screenshot no emulador.

## Comments
