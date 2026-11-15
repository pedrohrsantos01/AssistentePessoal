# 06 — Motor de recorrência puro (subconjunto RRULE, TS + Java)

Status: ready-for-agent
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
