# 05 — Lembretes de hábito ponta a ponta (`reminder_times`)

Status: needs-info [L3] [L5] [L7] [L9]
Blocked by: .scratch/fatia-08-notificacoes/issues/04-lembretes-de-tarefa-ponta-a-ponta.md

## Problema e resultado

Pedro configura até 3 horários num hábito (formulário de criação e de edição), em qualquer aparelho, e recebe o lembrete nos dias devidos, exceto se já cumpriu o dia lógico (REQ-HAB-008, Q112). O escopo exato depende de L3.

## Escopo (se L3 = (a))

- Flyway `V10__habit_reminder_times.sql`: `habits.reminder_times text[] NOT NULL DEFAULT '{}'`, `cardinality <= 3`, itens `HH:MM`; Drizzle correspondente; spec/00 §13.2 atualizado no mesmo commit.
- Contrato aditivo: `reminderTimes` em `habit.create` e `habit.patchMetadata` (LWW do campo inteiro) e no kind `habit`; `build_contract.py` → `openapi.json` → `app/src/core/sync/generated/*`; deploy sobe `min_supported_version` (Q206).
- Backend `habits`: Bean Validation, filtro por `user_id`, RLS existente.
- App: campo de até 3 horários `HH:MM` (suposição 7) no formulário; projeção local; planejador recebe os horários; marcar cancela o lembrete do dia; desmarcar reagenda se ainda futuro; excluir cancela.

## Aceite (TDD)

- API: `reminderTimes` aceito, LWW pela ordem de aceitação, mais de 3 ou formato inválido recusado (`validation_failed`), replay idempotente. **Teste de vazamento**: B não lê nem altera `reminderTimes` de A (`resource_inaccessible`, pull/snapshot sem dado de A, RLS devolve zero linhas).
- App: dois clientes contra a API real convergem os horários; edição offline sincroniza ao voltar.
- Planejador/integração: marcado hoje → sem lembrete hoje; fuso conforme L5.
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

Se L3 = (c), esta issue vira `wontfix` aqui e migra para o plano de Hábitos ampliados.
