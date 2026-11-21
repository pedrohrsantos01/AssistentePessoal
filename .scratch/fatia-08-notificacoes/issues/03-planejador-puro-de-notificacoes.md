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
