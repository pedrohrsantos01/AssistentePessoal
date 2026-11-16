# 06 — Motor de recorrência puro (subconjunto RRULE, TS + Java)

Status: ready-for-human
Blocked by: none

## Problema e resultado

Cliente (offline) e servidor (canônico) precisam calcular a mesma próxima ocorrência e a mesma posição na série. Entregar o cálculo como função pura nas duas linguagens com fixtures compartilhadas.

## Escopo

- `app/src/features/tasks/domain/rrule.ts` e `api/src/main/java/dev/ritmo/tasks/domain/Recurrence.java`: parse/validação do subconjunto `FREQ=DAILY|WEEKLY|MONTHLY`, `INTERVAL`, `BYDAY`, `BYMONTHDAY`, `COUNT`, `UNTIL` (REQ-TAR-005); serialização canônica; `positionOf(date)`, `dateOf(position)`, `next(anchor, rule, scheduledPosition, civilToday)` com skip de vencidas.
- `contracts/primeiro-marco/rrule-fixtures.json` compartilhado.

## Aceite

- Edge case 2: concluir antes do prazo → próxima calculada da data prevista, não da conclusão.
- Edge case 3 / REQ-TAR-005a: vencida concluída hoje pula posições vencidas; as posições puladas consomem COUNT; cinco previstas seg–sex com a primeira concluída na quinta continuam limitadas a cinco posições. Vencida = data civil < hoje: diária às 08:00 de ontem concluída hoje às 10:00 gera a de hoje (Q198 (15/11/2026)).
- Edge case 15: "pular esta" consome a posição sem gerar conclusão.
- `BYMONTHDAY=31` em fevereiro (comum e bissexto), abril e junho cai no último dia, nunca pula o mês.
- `UNTIL` inclusivo; série encerrada devolve "sem próxima" (zero aberta).
- Q105: âncora = hoje (só data) quando a tarefa não tinha prazo.
- Hora do prazo preservada como hora local do perfil através de DST.
- Regra fora do subconjunto (ex.: `FREQ=YEARLY`, `BYSETPOS`) rejeitada nas duas linguagens com o mesmo resultado. Subconjunto (Q208 (15/11/2026)): `BYDAY` só com `WEEKLY` e sem ordinais; `MONTHLY` só por `BYMONTHDAY`; `WKST=MO` fixo; `BYDAY` com `MONTHLY` ou ordinais (`2TU`, `-1FR`) rejeitado.
- Fixtures idênticas passam em `node --test` e JUnit.

## Arquivos prováveis

`app/src/features/tasks/domain/rrule.ts`, `app/test/rrule.test.ts`, `api/src/main/java/dev/ritmo/tasks/domain/Recurrence.java`, `api/src/test/java/dev/ritmo/RecurrenceTests.java`, `contracts/primeiro-marco/rrule-fixtures.json`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test
cd api && ./gradlew check
```

## Comments

Pode correr na onda A, em paralelo a 01/02, só cria arquivos novos.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Subconjunto RRULE em Q208 (15/11/2026) e fronteira de vencida em Q198 (15/11/2026). Passa a `ready-for-agent`.

## Resultado

15/11/2026, branch `feat/tarefas-06-motor-rrule` (commits `c45983a` TS + fixtures, `58ef568` Java).

- `app/src/features/tasks/domain/rrule.ts` e `api/src/main/java/dev/ritmo/tasks/domain/Recurrence.java`: `parse`/`format` canônico (ordem FREQ, INTERVAL≠1, BYDAY MO..SU, BYMONTHDAY crescente, COUNT|UNTIL; WKST omitido), `dateOf`, `positionOf`, `next(anchor, rule, scheduledPosition, civilToday)`, `anchorFor` (Q105) e `dueAt` (hora local do prazo; hora repetida = primeira ocorrência, hora inexistente = primeiro instante válido, convenção de spec/04). Sem biblioteca RRULE.
- `contracts/primeiro-marco/rrule-fixtures.json` gerado por oráculo independente (filtro dia a dia, não o algoritmo por período): 12 regras válidas, 56 inválidas, 19 séries, 17 casos de `next`, 12 instantes DST/meio-offset.
- Erros: `validation_failed` (fora do subconjunto, data/hora/fuso inválidos, posição inexistente, UNTIL antes da âncora) e `anchor_mismatch` (provisório, ver bloqueio).
- Verificação: `pnpm typecheck` e `pnpm lint` limpos; `pnpm test` 220 pass / 0 fail no node --test (7 novos) e 51/51 no Jest; `RecurrenceTests` 7/7 e `ModularityTests` verdes (JDK 21 de `~/.gradle/jdks` via `-Porg.gradle.java.installations.paths`). `./gradlew check` completo não fechou: máquina com load 60–110 por builds paralelos; `operationsTest` 13/13 ok, `ContainerPackagingTests` (fixture Docker expirou) e `PrimaryTelemetryTests` (timeout 420 s) falharam por ambiente e o processo foi encerrado (exit 144). Reexecutar o check com a máquina livre.
- Decisões conservadoras não ditadas pelo spec (rejeição): `UNTIL` só data (`YYYYMMDD`), `BYMONTHDAY` só 1..31 (sem negativos) e só com MONTHLY, tokens só em maiúsculas, sem prefixo `RRULE:`, partes duplicadas rejeitadas, COUNT/INTERVAL ≤ 2147483647.

BLOQUEIO: REQ-TAR-005 / Q105 — âncora fora da regra
Ambiguidade: o spec não define a posição 1 quando a âncora não casa com BYDAY/BYMONTHDAY explícitos (ex.: sem prazo num domingo, Q105, com `BYDAY=MO`; ou `BYMONTHDAY=31` ancorado em 15/11).
Opções: (a) a âncora é sempre a posição 1, mesmo fora da regra (DTSTART da RFC 5545); (b) a posição 1 é a primeira data ≥ âncora que casa com a regra, e a primeira tarefa recebe essa data.
Recomendo: (b), porque a série nunca gera uma data fora da regra que o usuário escolheu e a issue 07 só precisa ajustar o prazo da primeira ocorrência. Até a decisão, o motor recusa com `anchor_mismatch` nas duas linguagens.
