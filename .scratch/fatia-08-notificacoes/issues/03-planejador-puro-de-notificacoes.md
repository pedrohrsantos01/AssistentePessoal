# 03 — Planejador e reconciliação puros de notificações

Status: ready-for-agent
Blocked by: none

## Problema e resultado

Todo o comportamento de "o que deve estar agendado" (REQ-HAB-008/008a, REQ-TAR-006/010) cabe numa função pura testável, sem I/O. Entregar o módulo profundo que as issues 04–06 só ligam ao sistema.

## Escopo

- `app/src/core/notifications/plan.ts`: `planNotifications(input) → DesiredNotification[]`. Entrada = projeção local (tarefas abertas com prazo e `reminderEnabled`, não subtarefas, não retiradas; hábitos ativos com horários; cumprimentos por dia lógico; perfil com fuso e `day_start_hour`; `now`; ofensiva como entrada opcional, ligada só na fatia 4, Q249).
  - Tarefa: 09:00 da data civil no fuso do perfil (só data) ou o instante `due_at`; só instantes futuros (suposição 2); só a ocorrência aberta (suposição 3).
  - Hábito: cada horário em cada dia devido, no fuso do perfil (Q250); não agenda dia lógico já cumprido.
  - Orçamento: 64 = 40 + 24 com empréstimo da sobra (Q110); hoje e amanhã primeiro; entre hábitos do mesmo dia, horário e `sort_order` (Q249); tarefas por proximidade, desempate por prioridade; hábitos excedentes de cada dia viram uma agrupada no horário do primeiro excedente, tarefas nunca agrupadas (Q251; sem ação, toque → Briefing, Q111).
  - Chaves estáveis por item; canal e conteúdo como dados (chaves de `pt-BR.ts`, sem literal).
- `app/src/core/notifications/reconcile.ts`: `diff(desired, scheduled) → {cancel, schedule}` idempotente.
- Sem `expo-notifications` e sem `core/db`: só tipos e funções.

## Aceite (TDD: testes antes do código)

- Tabela de casos: 0/1/40/41/64/65+ candidatos; empréstimo hábitos→tarefas e tarefas→hábitos; nunca > 64.
- Hoje e amanhã antes dos demais dias; entre hábitos do mesmo dia, horário e depois `sort_order` (Q249); tarefas por proximidade, empate por prioridade (REQ-TAR-010).
- Agrupamento (Q251): excedente de hábitos num dia gera uma agrupada no horário do primeiro excedente; tarefas excedentes não geram agrupada.
- Cumprido no dia lógico não agenda; virada com `day_start_hour = 4` (lembrete 02:00 pertence ao dia lógico anterior).
- Mudança de fuso: só data mantém 09:00 da data civil; com hora mantém o instante (REQ-TAR-006). DST sem hora duplicada nem pulada indevidamente.
- Split "esta e as próximas" (spec/03 edge 11): nenhum item referente à ocorrência antiga.
- Silêncio noturno não se aplica (Q116): lembrete às 23:00 é agendado.
- `diff` aplicado duas vezes não gera operações na segunda.
- `pnpm typecheck && pnpm lint && pnpm test` verdes.

## Arquivos prováveis

`app/src/core/notifications/plan.ts`, `app/src/core/notifications/reconcile.ts`, `app/src/core/notifications/types.ts`, `app/test/notifications-plan.test.ts`, `app/test/notifications-reconcile.test.ts`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test
```

## Comments

Pode correr em paralelo à 01 (só arquivos novos). Hábitos ampliados estenderá a entrada com agendas e tipos novos.

21/11/2026: lacunas resolvidas por Pedro (rodada 16 de `lacunas.md`, G166–G180 = Q246–Q260). Marcadores `[Lx]` substituídos pelas decisões. Passa a `ready-for-agent`.

## Resultado

22/11/2026 — entregue completo. Commits `e3312fe` (planejador e reconciliação) e o commit de Q275 (horizonte e agrupamento), no branch do worktree. O BLOQUEIO do agrupamento foi resolvido por Pedro em Q275 (G195), opção (b) com horizonte de 7 dias.

Interface pública (`app/src/core/notifications/`):

- `planNotifications(input: PlanInput): DesiredNotification[]`, `NOTIFICATION_BUDGET = {total: 64, habits: 40, tasks: 24}` e `HABIT_HORIZON_DAYS = 7` (`plan.ts`).
- `diff(desired, scheduled, accountId: string | null): {cancel: string[]; schedule: DesiredNotification[]}` (`reconcile.ts`).
- Tipos em `types.ts`: `PlanInput` (`profile`, `now`, `habits`, `tasks`, `completions`, `activeStreakHabitIds?`), `PlanHabit` (com `reminderTimes`, que a issue 05 traz ao contrato), `PlanTask` (aceita `ProjectedTask`, subtarefas incluídas para Q258), `DesiredNotification` (união `habit`/`habitGroup`/`task`: `key`, `at` ISO UTC, `channel`, dados do conteúdo, `quickAction`), `ScheduledNotification` (`notificationId`, `accountId`, item agendado).

Comportamento:

- Chaves: `habit:<id>:<dayKey>:<HH:MM>`, `habit-group:<dayKey>` e `task:<id>:<instante ISO>`. Conteúdo é dado (nome, prazo, `count` da agrupada), sem texto de UI; o adapter das issues 04/05 monta os textos de `pt-BR.ts` (Q252). Nenhum arquivo de código existente foi alterado.
- Reuso: `zonedInstant`/`civilPlus` (`features/tasks/domain/deadline.ts`) e `getDayKey` (`features/gamification/domain/day-key.ts`); salto de DST avança (Q270), hora repetida usa a primeira ocorrência.
- Horizonte (Q275): hábitos só nos 7 dias lógicos de hoje + 6 (fuso e `day_start_hour` do perfil). Tarefas sem horizonte.
- Orçamento: vagas de hábito = 40 + sobra de tarefas (24 − tarefas candidatas, se positiva); vagas de tarefa = 24 + sobra de hábito (40 − hábitos usados, contando agrupadas). Total nunca passa de 64.
- Agrupamento (Q251/Q275): se o horizonte tem mais lembretes que vagas, os dias são preenchidos em ordem; cada dia posterior com lembretes reserva uma vaga; o dia que não cabe fica com `disponível − 1` individuais e uma agrupada no instante do primeiro excedente (menor instante entre os excedentes), sem ação rápida. Tarefas excedentes são só cortadas.
- `diff`: compara item completo (não só a chave), cancela duplicatas, entradas de outra conta e tudo com `accountId = null`; agrupada com `count` alterado é substituída.

Leitura a confirmar: Q275 diz "passam de 40 … dentro das 40". Mantive o empréstimo tarefas→hábitos de Q110: sem tarefas, os hábitos podem usar até 64 vagas (individuais + agrupadas). Com 24 ou mais tarefas candidatas, o limite é exatamente 40.

Testes: `app/test/notifications-plan.test.ts` (29) e `app/test/notifications-reconcile.test.ts` (8).
