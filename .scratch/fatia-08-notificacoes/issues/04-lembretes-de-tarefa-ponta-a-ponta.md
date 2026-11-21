# 04 — Lembretes de tarefa ponta a ponta (permissão, canais, toggle, Ajustes)

Status: needs-info [L7] [L8] [L9] [L10] [L11]
Blocked by: .scratch/fatia-08-notificacoes/issues/01-spike-acao-rapida-android.md, .scratch/fatia-08-notificacoes/issues/03-planejador-puro-de-notificacoes.md

## Problema e resultado

Primeira fatia vertical real: Pedro salva uma tarefa com prazo, vê o sheet explicativo, concede a permissão e recebe o lembrete no horário; concluir, excluir ou desligar o toggle cancela. Sem ação rápida ainda (issue 06).

## Escopo

- `app/src/core/notifications/expo-scheduler.ts`: adapter fino (canais conforme L8, agendar/cancelar, estado/pedido de permissão, listener de toque). Dependência já fixada pela 01.
- Drizzle `0003_notifications.sql`: mapa local de agendamentos por conta (spec/00 §13.7) e flag de aviso por instalação; §13.7 atualizado no mesmo commit.
- Orquestração: planejador (03) + `diff` + adapter nos gatilhos — abertura, `AppState` ativo, commit local, pull aplicado, mudança de fuso; logout/troca de conta conforme L11.
- Toggle "Lembrete" em `features/tasks/edit.tsx` (suposição 6), `reminderEnabled` pelo `task.patch` existente.
- Permissão: sheet explicativo antes do diálogo do sistema no primeiro lembrete (Q115/Q191, suposição 10); negar não bloqueia salvar; aviso de negação conforme L10, uma vez por instalação; item permanente em Ajustes com estado e caminho para conceder (spec/01:80).
- Conteúdo conforme L7; toque → destino conforme L9, por deep link `ritmo://`.

## Aceite (TDD)

- Componente: toggle visível só com prazo e fora de subtarefa; sheet antes do diálogo; negar salva a tarefa; aviso uma vez por instalação; item de Ajustes; `accessibilityLabel` e alvo ≥ 44 pt; textos só de `pt-BR.ts`; nenhum valor visual literal.
- Integração (adapter falso): criar, editar, concluir, excluir, desfazer em 5 s e split mantêm o conjunto agendado igual ao planejado; mapa perdido é reconstruído sem duplicata; logout conforme L11.
- Offline: tudo funciona sem rede; tarefa vinda do pull de outro aparelho é agendada após o pull.
- Emulador visível: lembrete de prazo com hora chega dentro da tolerância medida na 01; toque abre o destino de L9.
- `pnpm typecheck && pnpm lint && pnpm test` verdes; sem warning novo.

## Arquivos prováveis

`app/src/core/notifications/expo-scheduler.ts`, `app/src/core/notifications/runtime.ts`, `app/drizzle/0003_notifications.sql`, `app/src/core/db/account-store.ts`, `app/src/features/tasks/edit.tsx`, Ajustes em `app/src/features/journey/screens.tsx`, `app/src/i18n/pt-BR.ts`, `app/src/app/+native-intent.tsx`, `specs/00-modelo-de-dados.md`, testes em `app/test/` e `app/test/components/`.

## Verificação

```bash
cd app && pnpm db:bundle && pnpm typecheck && pnpm lint && pnpm test
```

## Comments

Backend sem mudança: `reminder_enabled` já existe (V7) e trafega no contrato. Teste de vazamento da fatia 6 cobre o campo.
