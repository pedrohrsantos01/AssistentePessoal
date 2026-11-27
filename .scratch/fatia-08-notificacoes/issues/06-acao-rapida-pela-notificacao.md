# 06 — Ação rápida pela notificação (hábito e tarefa) na rota escolhida pela spike

Status: needs-info
Blocked by: .scratch/fatia-08-notificacoes/issues/02-executar-spike-no-aparelho-fisico.md, .scratch/fatia-08-notificacoes/issues/04-lembretes-de-tarefa-ponta-a-ponta.md, .scratch/fatia-08-notificacoes/issues/05-lembretes-de-habito-ponta-a-ponta.md

## Problema e resultado

O lembrete individual de hábito binário traz "marcar como feito" e o de tarefa traz "concluir" (REQ-HAB-008, REQ-TAR-010). Rota definida pela issue 02: em segundo plano, sem abrir o app; ou fallback de Q109 — a ação abre o app e aplica o registro na abertura, sem perguntar.

## Escopo

- `app/src/core/notifications/response.ts` definitivo (a partir do protótipo da 01): ação → comando de domínio pela API do repositório local (`habit.mark` com `day_key` = dia lógico lembrado, dos dados da notificação, se dentro da janela retroativa de 7 dias; fora dela, nada (Q257); `task.complete` com sucessora se for ocorrência de série), na mesma transação da projeção; sem rede (suposição 8); no-op para entidade ausente, excluída ou já cumprida (suposição 9); remove a notificação; replaneja.
- Tarefa com subtarefas abertas não tem ação rápida; o toque abre a edição (Q258). Agrupada e quantitativo nunca têm ação (Q111, Q117).
- Origem `notification` (Q259): migration nova com `habit_binary_facts.source` (text + check `manual`/`notification`, default `manual`), campo opcional `source` em `habit.mark`, contrato aditivo, deploy sobe `min_supported_version` (Q262); spec/00 §13.2 já documenta.
- O texto da ação só promete "sem abrir o app" se a rota for segundo plano.

## Aceite (TDD)

- Integração: ação grava intenção + projeção + XP local; repetir a mesma resposta não duplica; sincroniza contra a API real com um cumprimento/uma conclusão e uma concessão de XP; ação obsoleta é no-op.
- `day_key` conforme Q257, incluindo lembrete de ontem ainda na bandeja e virada às 04:00.
- Tarefa recorrente concluída pela ação gera a sucessora e agenda o lembrete dela.
- Teste de API da origem (Q259); teste de vazamento continua verde.
- Emulador visível na rota escolhida; Pedro confirma no aparelho na issue 07.
- `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check` verdes; sem warning novo.

## Arquivos prováveis

`app/src/core/notifications/response.ts`, `app/src/core/notifications/expo-scheduler.ts`, `app/src/core/db/account-store.ts`, `app/src/i18n/pt-BR.ts`, `app/test/integration/notification-action.test.ts`; `api/src/main/resources/db/migration/V11__habit_mark_source.sql`, `api/src/main/java/dev/ritmo/habits/*`, contrato gerado, `specs/00-modelo-de-dados.md`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test
cd api && ./gradlew check
```

## Comments

21/11/2026: lacunas resolvidas por Pedro (rodada 16 de `lacunas.md`, G166–G180 = Q246–Q260). Marcadores `[Lx]` substituídos pelas decisões. Passa a `ready-for-agent`.

## Resultado

Concluída: não. Em 26/11/2026 Pedro manteve Q109 e deixou a ação rápida para depois da prova no aparelho físico. O registro comum na camada local e a origem do fato binário (V11) estão preparados. Os lembretes desta entrega abrem a tela pelo toque padrão.
