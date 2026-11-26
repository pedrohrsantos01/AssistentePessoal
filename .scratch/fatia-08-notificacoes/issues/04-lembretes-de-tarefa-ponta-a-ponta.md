# 04 — Lembretes de tarefa ponta a ponta (permissão, canais, toggle, Ajustes)

Status: ready-for-agent
Blocked by: .scratch/fatia-08-notificacoes/issues/01-spike-acao-rapida-android.md, .scratch/fatia-08-notificacoes/issues/03-planejador-puro-de-notificacoes.md

## Problema e resultado

Primeira fatia vertical real: Pedro salva uma tarefa com prazo, vê o sheet explicativo, concede a permissão e recebe o lembrete no horário; concluir, excluir ou desligar o toggle cancela. Sem ação rápida ainda (issue 06).

## Escopo

- `app/src/core/notifications/expo-scheduler.ts`: adapter fino (canais "Hábitos" e "Tarefas", Q253, agendar/cancelar, estado/pedido de permissão, listener de toque). Dependência já fixada pela 01.
- Drizzle `0003_notifications.sql`: mapa local de agendamentos por conta (spec/00 §13.7) e flag de aviso por instalação; §13.7 atualizado no mesmo commit.
- Orquestração: planejador (03) + `diff` + adapter nos gatilhos — abertura, `AppState` ativo, commit local, pull aplicado, mudança de fuso; logout e troca de conta cancelam todas as notificações da conta e ações antigas de outra conta são ignoradas (Q256).
- Toggle "Lembrete" em `features/tasks/edit.tsx` (suposição 6), `reminderEnabled` pelo `task.patch` existente.
- Permissão: sheet explicativo antes do diálogo do sistema no primeiro lembrete (Q115/Q191, suposição 10); negar não bloqueia salvar; aviso de negação inline no formulário com "Abrir ajustes", uma vez por instalação, sem novo pedido automático (Q255); item permanente em Ajustes com estado e caminho para conceder (spec/01:80).
- Conteúdo (Q252): título = nome da tarefa, corpo = prazo, visível na tela bloqueada; strings redigidas pelo agente e aprovadas por Pedro no screenshot. Toque abre a edição da tarefa (Q254), por deep link `ritmo://`.

## Aceite (TDD)

- Componente: toggle visível só com prazo e fora de subtarefa; sheet antes do diálogo; negar salva a tarefa; aviso uma vez por instalação; item de Ajustes; `accessibilityLabel` e alvo ≥ 44 pt; textos só de `pt-BR.ts`; nenhum valor visual literal.
- Integração (adapter falso): criar, editar, concluir, excluir, desfazer em 5 s e split mantêm o conjunto agendado igual ao planejado; mapa perdido é reconstruído sem duplicata; logout/troca de conta cancelam tudo da conta e resposta de outra conta é ignorada (Q256).
- Offline: tudo funciona sem rede; tarefa vinda do pull de outro aparelho é agendada após o pull.
- Emulador visível: lembrete de prazo com hora chega dentro da tolerância medida na 01; toque abre a edição da tarefa (Q254).
- `pnpm typecheck && pnpm lint && pnpm test` verdes; sem warning novo.

## Arquivos prováveis

`app/src/core/notifications/expo-scheduler.ts`, `app/src/core/notifications/runtime.ts`, `app/drizzle/0003_notifications.sql`, `app/src/core/db/account-store.ts`, `app/src/features/tasks/edit.tsx`, Ajustes em `app/src/features/journey/screens.tsx`, `app/src/i18n/pt-BR.ts`, `app/src/app/+native-intent.tsx`, `specs/00-modelo-de-dados.md`, testes em `app/test/` e `app/test/components/`.

## Verificação

```bash
cd app && pnpm db:bundle && pnpm typecheck && pnpm lint && pnpm test
```

## Comments

Backend sem mudança: `reminder_enabled` já existe (V7) e trafega no contrato. Teste de vazamento da fatia 6 cobre o campo.

21/11/2026: lacunas resolvidas por Pedro (rodada 16 de `lacunas.md`, G166–G180 = Q246–Q260). Marcadores `[Lx]` substituídos pelas decisões. Passa a `ready-for-agent`.

## Resultado

Concluída: não. Implementação ponta a ponta disponível na branch da fatia. A jornada no emulador ainda precisa comprovar a entrega do lembrete e a abertura da edição pelo toque. [Relatório da fatia](../../../docs/analises/2026-11-26-fatia-08-notificacoes.md).
