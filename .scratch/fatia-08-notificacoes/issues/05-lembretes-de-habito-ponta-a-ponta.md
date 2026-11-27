# 05 — Lembretes de hábito ponta a ponta (`reminder_times`)

Status: ready-for-agent
Blocked by: .scratch/fatia-08-notificacoes/issues/04-lembretes-de-tarefa-ponta-a-ponta.md

## Problema e resultado

Pedro configura até 3 horários num hábito (formulário de criação e de edição), em qualquer aparelho, e recebe o lembrete nos dias devidos, exceto se já cumpriu o dia lógico (REQ-HAB-008, Q112). Escopo fixado em Q248: só hábito binário diário.

## Escopo (Q248)

- Flyway `V10__habit_reminder_times.sql`: `habits.reminder_times text[] NOT NULL DEFAULT '{}'`, `cardinality <= 3`, itens `HH:MM`; Drizzle correspondente; spec/00 §13.2 atualizado no mesmo commit.
- Contrato aditivo: `reminderTimes` em `habit.create` e `habit.patchMetadata` (LWW do campo inteiro) e no kind `habit`; `build_contract.py` → `openapi.json` → `app/src/core/sync/generated/*`; deploy sobe `min_supported_version` (Q206 ampliada por Q262: campo novo em kind existente; builds antigos recebem 426 e não regravam o hábito sem `reminderTimes`).
- Backend `habits`: Bean Validation, filtro por `user_id`, RLS existente.
- App: campo de até 3 horários `HH:MM` (suposição 7) no formulário; projeção local; planejador recebe os horários; marcar cancela o lembrete do dia; desmarcar reagenda se ainda futuro; excluir cancela.

## Aceite (TDD)

- API: `reminderTimes` aceito, LWW pela ordem de aceitação, mais de 3 ou formato inválido recusado (`validation_failed`), replay idempotente. **Teste de vazamento**: B não lê nem altera `reminderTimes` de A (`resource_inaccessible`, pull/snapshot sem dado de A, RLS devolve zero linhas).
- App: dois clientes contra a API real convergem os horários; edição offline sincroniza ao voltar.
- Planejador/integração: marcado hoje → sem lembrete hoje; horários no fuso do perfil (Q250).
- Componente: até 3 horários, erro de formato, remover horário, `accessibilityLabel`, alvo ≥ 44 pt; primeiro horário salvo dispara o fluxo de permissão da issue 04.
- `ModularityTests` verde; `./gradlew check` e `pnpm typecheck && pnpm lint && pnpm test` verdes; sem warning novo.

## Arquivos prováveis

`api/src/main/resources/db/migration/V10__habit_reminder_times.sql`, `api/src/main/java/dev/ritmo/habits/*`, `api/src/test/java/dev/ritmo/*` (runtime e vazamento), `contracts/primeiro-marco/build_contract.py`, `contracts/primeiro-marco/openapi.json`, `app/src/core/sync/protocol.ts`, `app/src/core/sync/generated/*`, `app/drizzle/0004_habit_reminders.sql`, `app/src/features/habits/*`, `app/src/features/journey/screens.tsx`, `app/src/i18n/pt-BR.ts`, `specs/00-modelo-de-dados.md`, `specs/06-sincronizacao.md`.

## Verificação

```bash
cd api && ./gradlew check
cd app && pnpm contracts:generate && pnpm typecheck && pnpm lint && pnpm test
```

## Comments

Conteúdo (Q252): título = nome do hábito, corpo curto, visível na tela bloqueada; canal "Hábitos" (Q253); toque abre o Briefing (Q254).

21/11/2026: lacunas resolvidas por Pedro (rodada 16 de `lacunas.md`, G166–G180 = Q246–Q260). Marcadores `[Lx]` substituídos pelas decisões. Passa a `ready-for-agent`.

## Resultado

Concluída: não. A edição, projeção local e sincronização dos horários estão implementadas. V10 persiste os horários no servidor. O cliente usa o envelope e a projeção JSON existentes para o dado de domínio. A entrega nativa e o toque que abre o Briefing seguem no aceite do emulador. [Relatório da fatia](../../../docs/analises/2026-11-26-fatia-08-notificacoes.md).
