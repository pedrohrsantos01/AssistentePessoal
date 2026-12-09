# Hábitos ampliados: fechamento (09/12/2026)

Branches `feat/habitos-ampliados` (recortes 01 a 03, já integrados em `main` por `6db5939`) e `feat/habitos-intervalos` (recortes 04 a 08), integrada em `main` com este relatório. Plano e issues: [.scratch/habitos-ampliados](../../.scratch/habitos-ampliados/spec.md). Decisões: rodadas 17 a 20 de [lacunas.md](../../.scratch/fase1-fatias/lacunas.md) (Q277–Q302).

## Entregue

- **Quantitativo diário e meta com vigência** (REQ-HAB-005, REQ-HAB-007a/b, REQ-HAB-010; issues 01 e 02). Lançamento incremental e reversão, offline e sincronizados. A meta editada vale a partir do dia lógico seguinte ao aceite do servidor. Migrations V16 e V17.
- **Agendas binárias** (REQ-HAB-002, REQ-HAB-007a; issues 03 a 05): dias fixos (V18), a cada N dias (V19; âncora na vigência da regra, Q277; folga sem XP, Q278) e N vezes por semana (V20; vagas de XP na ordem de aceite, primeira semana parcial, Dia perfeito e teto, Q279–Q289). As agendas controlam o Briefing, os lembretes e a ofensiva.
- **Detalhe e heatmap** (REQ-HAB-009, REQ-HAB-006; issue 06): grade de 12 meses, taxa, totais por mês e recorde materializado pelo servidor em `habit_streaks` (V21, com RLS), na unidade da agenda vigente (Q290–Q296). Retroativo de 7 dias, inclusive quantidade num dia passado.
- **Arquivamento** (REQ-HAB-007; issue 07): `archived_at` e `series_start_day_key` (V22). Desfazer local, seção Arquivados com histórico só de leitura, título único só entre ativos, e reativação com nova série e recorde preservado (Q297–Q302).
- **Correções da revisão** (issue 08, `0377f21`). O servidor recusa registros feitos depois do arquivamento ou antes da nova série e só dá XP a dia devido na série. O histórico não marca o período arquivado como perdido. A série semanal do servidor recomeça na reativação (Q279, Q301 e Q302). A reativação valida o título como a criação.

Cada migration nova atualizou `specs/00-modelo-de-dados.md` no mesmo commit. Os testes de vazamento entre contas cobrem cada recorte, e o contrato legado da PWA continua sem as entidades novas.

## Evidências Android

Jornadas visíveis no emulador `Pixel_9`, com a API descartável no WSL. As evidências estão em [2026-12-08](../design/evidencias/2026-12-08/) e [2026-12-09](../design/evidencias/2026-12-09/).

- `androidProductWeekdayHabitsJourneyWorksOfflineAndConverges` e `androidProductWeekdayHabitRemindersRingOnlyOnChosenDays` (issue 03).
- `androidProductIntervalHabitsJourneyWorksOfflineAndConverges` (issue 04).
- `androidProductWeeklyHabitsJourneyWorksOfflineAndConverges` (issue 05).
- `androidProductHabitHistoryJourneyRecordsRetroactivelyAndConverges` (issue 06, inclui a quantidade num dia passado).
- `androidProductHabitArchiveJourneyReactivatesWithANewSeries` (issue 07).

## Revisão independente

A skill `code-review` revisou `8bec4c8...feat/habitos-intervalos` em dois eixos.

- **Spec**: três desvios confirmados no código, todos corrigidos na issue 08. Um item de escopo segue em aberto (ver Pendências).
- **Standards**: nenhuma violação de regra documentada. As migrations e o spec/00 estão no mesmo commit. `habit_streaks` tem RLS, toda query filtra `user_id`, não há string de UI fora do i18n, os alvos têm 44 pt e a regra de módulo Modulith é respeitada. Os achados de julgamento ficam abaixo para decisão.

## Checks finais (após `0377f21`)

- App: `pnpm typecheck`, `pnpm lint` e `pnpm test`, com 454 testes de domínio (453 aprovados, 1 ignorado, nenhuma falha) e 108 de componente.
- API: `./gradlew check` com 221 testes Java (202 aprovados, nenhuma falha, 19 condicionados a aparelho ou ambiente). No WSL, o Gradle precisa do JDK 21 de `~/.gradle/jdks`, porque o sistema só tem o JDK 17.

## Pendências para Pedro

1. **Validação no aparelho** ao fim da fatia (G4).
2. **Sem jornada Android própria para as issues 01 e 02.** A criação de hábito quantitativo, a reversão e a edição de meta pela interface têm testes de componente e HTTP. No emulador, só a quantidade num dia passado foi exercitada, pela jornada do histórico.
3. **Limites da regra de reativação** (issue 08). Sem o instante da reativação gravado, "feito depois da reativação" usa o dia lógico da ocorrência.
   - Quando arquivar e reativar acontecem no mesmo dia lógico, um registro offline anterior ao arquivamento é recusado.
   - Um registro feito durante o arquivamento que chega depois da reativação é aceito, em regra sem XP.
   - Decidir se esses casos ficam assim ou se pedem uma coluna com o instante da reativação.
4. **Recorde exibido** como `max(recorde do servidor, ofensiva atual)` em `detail.tsx`. Evita mostrar recorde menor que a ofensiva antes da sincronização, mas não tem decisão registrada (Q135/Q295 falam só do recorde materializado).
5. **Smells de julgamento da revisão**, sem efeito em comportamento:
   - `Schedule.isDue` (Java) e `dueOnHabitDay` (TS) usam o mesmo nome em sentidos diferentes.
   - A busca da "regra em vigor no dia" se repete no Java e no SQL. `mondayOf` e `weekStart` duplicam a semana lógica.
   - Os parâmetros de `Rewards.plan` e `HabitRecords.plan` viajam juntos.
   - Os laços de lote em `Sync` estão duplicados, e `RewardPolicy` tem uma sobrecarga usada só em teste.
   - O raio do heatmap usa o token `heatmapGap`.
6. **Fora desta fatia** (G217): hábito negativo, banner de troca de fuso e ação rápida de notificação para quantitativo não têm issue.
