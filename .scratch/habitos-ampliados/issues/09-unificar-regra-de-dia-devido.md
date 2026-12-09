# 09 · Unificar a regra de dia devido

Status: ready-for-agent
Blocked by: none

Origem: Q306 (rodada 21 de [lacunas.md](../../fase1-fatias/lacunas.md)); achados de julgamento da revisão no [relatório de fechamento](../../../docs/analises/2026-12-09-habitos-ampliados.md).

## Escopo

Refatoração sem mudança de comportamento. A revisão encontrou a regra "qual regra está em vigor no dia e se o dia é devido" repetida em três lugares no servidor: `Habits.dueSchedule`/`Habits.weeklyQuota` (lambdas iguais), o SQL `DUE_AT` em `Quantities` e `Quantities.weeklyQuota`/`weeklyRuleInvolved`. O nome `isDue` tem sentidos diferentes: `Habits.Schedule.isDue` devolve `false` para `times_per_week`, enquanto `Quantities.DUE_AT` e `schedule.ts` `dueOnHabitDay` devolvem `true`. O TS chama o primeiro sentido de `dueInDailySeries`.

## Critérios de aceite

- Uma única fonte no servidor responde "regra em vigor no dia" e "dia devido", usada por `Habits`, `Quantities` e pela gamificação. Se o SQL precisar continuar existindo por desempenho, ele deve ser derivado de uma única definição e coberto por teste de equivalência com a versão Java.
- O sentido de "devido na série diária" tem o mesmo nome em Java e TS (`dueInDailySeries`), distinto de "devido no dia do hábito".
- Nenhuma mudança de comportamento: todos os testes existentes passam sem alteração de expectativa. Teste novo só para a equivalência, se houver.
- Fora do escopo: os outros smells da revisão (Q306).
- Checks integrais: `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check`.

## Resultado
