# 08 · Corrigir os achados da revisão de fechamento

Status: done
Blocked by: none

Origem: revisão independente da fatia (eixos Standards e Spec, skill `code-review`) sobre `8bec4c8...feat/habitos-intervalos`, em 09/12/2026. Regras de referência: [REQ-HAB-007](../../../specs/02-habitos.md#req-hab-007--editar-e-arquivar-hábito), Q279, Q299, Q301 e Q302.

## Achados confirmados no código

1. **Servidor aceita registro no período arquivado.** `Habits.java` (`habit.mark`, validação de `day_invalid`) só confere a janela de 7 dias e `start_day_key`. Não confere `archived_at` nem `series_start_day_key`. Um segundo aparelho offline grava um dia do período arquivado, e `quantities.isDue` concede XP a esse dia enquanto a ofensiva o trata como não devido (Q301).
2. **Taxa e heatmap contam o período arquivado como perdido.** `account-store.ts` (`habitDetail`) não passa o arquivamento nem o início da nova série a `history.ts`. `complianceRate` soma os dias arquivados e a lacuna antes da reativação como devidos, e `habitDayState` os mostra como `missed`.
3. **Série semanal do servidor ignora a reativação.** `Sync.java` agrupa `weeklyDays` só pelo ID do hábito e passa a data de início original a `HabitRecords.plan` e aos marcos `weeks_*`. O app (`streak.ts`) usa `seriesStartDayKey` e descarta a semana parcial da reativação (Q279). Arquivar e reativar na mesma semana já cumprida junta a série nova à antiga, contra Q301.
4. **Reativação valida o título só pelo tamanho.** `journey.ts` (`reactivateHabit`) não aplica a checagem de surrogate usada na criação e na edição.

## Critérios de aceite

- O servidor recusa com `day_invalid` o registro cujo instante de ocorrência é posterior ao `archived_at` de um hábito arquivado, e o registro de um dia anterior a `series_start_day_key` feito depois da reativação. O registro feito offline antes do arquivamento continua aceito (Q302, caso de borda 12). Teste Java para os três casos, incluindo isolamento entre contas.
- O dia aceito pelo servidor só concede XP quando também é devido pela regra que trata o arquivamento, de modo que XP e ofensiva concordam.
- A taxa, o heatmap e os últimos 7 dias do detalhe tratam o período arquivado e a lacuna antes da nova série como não devidos (Q301), sem marcá-los como perdidos. Teste de domínio no app.
- No servidor, a série semanal e o recorde em semanas recomeçam em `series_start_day_key`, descartam a semana parcial da reativação como o app (Q279) e nunca atravessam esse início. Teste Java com arquivar e reativar na mesma semana já cumprida.
- A reativação com título novo aplica a mesma validação de título da criação e da edição. Teste de domínio.
- Checks integrais: `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check`.

## Fora do escopo

Os smells de julgamento da revisão (nomes, duplicações e agrupamentos de parâmetros) e o recorde exibido como `max(recorde do servidor, ofensiva atual)` ficam registrados no relatório da fatia para decisão de Pedro.

## Resultado

Concluída: sim, em 09/12/2026.

- Achado 1 (API): em `Habits.execute`, o registro de hábito (`habit.mark`, `habit.unmark` e contribuições) também recusa `day_invalid` quando o instante de ocorrência é posterior ao `archived_at` do hábito arquivado, e quando o dia é anterior a `series_start_day_key` e a ocorrência caiu em dia lógico igual ou posterior ao início da nova série (Q302). O registro offline anterior ao arquivamento continua aceito. A regra de arquivamento e lacuna de `dueSchedule(user,context)` virou `inSeries`, e o XP do dia gravado exige `quantities.isDue` e `inSeries`, de modo que XP e ofensiva concordam (Q301).
- Achado 2 (app): `history.ts` recebe `archivedFrom` e `seriesStartDayKey`, os mesmos `frozenAt`/`seriesStartDayKey` que congelam a ofensiva. Do arquivamento em diante e entre o último cumprimento e a nova série, o dia não é devido: `habitDayState` mostra folga (`rest`/`restDone`), nunca `missed`, e a taxa diária não o conta. Na cota semanal, a semana cortada por esse período conta só se cumprida, como a semana aberta. `AccountStore.habitDetail` passa os dois campos.
- Achado 3 (API): `Sync` agrupa `weeklyDays` pela chave de série (`gamification.Series.of`). `RewardPolicy` e `HabitRecords` avaliam cada série semanal a partir do seu início (`Series.startOf`), descartando a semana parcial da reativação (Q279). O recorde em semanas é o maior entre as séries, e o marco `weeks_*` continua pago uma vez por hábito.
- Achado 4 (app): `validHabitTitle` em `habits/domain/title.ts` é usada na criação, na edição e na reativação, que passa a recusar surrogate isolado.
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (454 testes de domínio, 453 aprovados e 1 ignorado; 108 de componente). `./gradlew check` com 221 testes Java: 202 aprovados, nenhuma falha e 19 condicionados. No WSL, o Gradle usou o JDK 21 provisionado em `~/.gradle/jdks`, porque o sistema só tem o JDK 17.
- Cobertura nova: `RuntimeTests.recordsAfterTheArchivingOrBeforeTheNewSeriesAreRefusedWhileOfflineRecordsFromBeforeTheArchivingAreKept` (os três casos, o dia do arquivamento sem XP e o isolamento com o mesmo ID de hábito em outra conta), `RuntimeTests.aWeeklySeriesReactivatedInAFulfilledWeekRestartsAfterThatWeekAndNeverJoinsTheOldOne` (recorde 3, e não 5, com isolamento), `RewardPolicyTests.aReactivatedWeeklyHabitStartsItsWeeksAfterThePartialWeekOfTheRestartAndNeverJoinsTheOldSeries`, `habit-history.test.ts` ("Q301: the archived period and the gap before a new series are not due…"), `habit-archive.test.ts` ("Q301: the detail treats the archived period…") e `journey.test.ts` ("Q298: reactivating with a new title applies the same title validation…"). Todos falharam antes da correção.
- Limite conhecido: sem coluna com o instante da reativação, a regra de "feito depois da reativação" usa o dia lógico da ocorrência. Um registro offline feito antes do arquivamento, quando arquivar e reativar ocorrem no mesmo dia lógico, é recusado; um registro feito durante o arquivamento que chega depois da reativação é aceito, em regra sem XP por cair na lacuna. Ambos ficam para decisão de Pedro.
