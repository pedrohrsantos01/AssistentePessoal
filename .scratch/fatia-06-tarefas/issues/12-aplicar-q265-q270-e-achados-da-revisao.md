# 12 — Aplicar Q265–Q270 e os achados da revisão independente

Status: done (parte successorGone em BLOQUEIO)
Blocked by: none (a parte `successorGone` do critério 1 pode virar BLOQUEIO se exigir campo novo)

Origem: decisões de Pedro em 21/11/2026 (Q265–Q270, registradas como G185–G190 em `.scratch/fase1-fatias/lacunas.md`) e achados menores da revisão independente de `feat/fatia-06-tarefas` (head `4625a0e`).

## Critérios de aceite

Cada comportamento nasce com **teste vermelho primeiro** (TDD) e a correção mínima vai no mesmo commit.

1. **Q265 (G185).** A regra de Q263/Q264 vale também para `task.skipOccurrence`, para o cancelamento de ocorrência por `task.patch` e para `task.uncomplete`:
   - instante do aparelho mais de 5 min à frente do aceite é recusado (`day_invalid`), nos três comandos;
   - a data civil da sucessora sai do instante informado pelo aparelho; o instante gravado (`createdAt` da sucessora, instante da reversão de XP) é `min(cliente, aceite)`;
   - teste: pular e cancelar às 23:58 reais com relógio 3 min adiantado geram a sucessora pela data do aparelho (dia seguinte) e gravam o aceite; `+5 min 01 s` é recusado em pular, cancelar e desfazer;
   - o gatilho da sucessora fica num caminho único no servidor (hoje triplicado em `complete`, `skip` e `patch`);
   - app e servidor decidem igual o `successorGone`/`undoBlocked`; se isso exigir coluna ou campo novo no schema ou no contrato, essa parte vira BLOQUEIO com opções, sem inventar campo.
2. **Q266 (G186).** `task.complete` sobre uma ocorrência `skipped` (outro aparelho offline) é aceito como Q241: marca `done` com XP normal e não gera nova sucessora. Servidor e projeção convergem.
3. **Q267 (G187).** Ordem da busca: abertas em ordem alfabética, depois concluídas, canceladas e puladas num bloco único alfabético. Só documentação (o código já faz).
4. **Q268 (G188).** A busca cobre título, notas e nome de etiqueta. Corrigir spec/03 REQ-TAR-009 (código e spec/00 §13.7 já fazem).
5. **Q269 (G189).** O progresso de subtarefas exclui as canceladas do total: 2 feitas de 5 com 1 cancelada = "2/4". Vale na lista e na tela de edição.
6. **Q270 (G190).** Hora inexistente por salto de horário de verão avança pela duração do salto (02:30 → 03:30, padrão `ZonedDateTime`), no prazo digitado (já faz) e na série (`rrule.ts` `dueAtFor` e `Recurrence.dueAt`). As fixtures compartilhadas de `rrule-fixtures.json` mudam junto.
7. **Enums Java.** Status de tarefa e `end_reason` viram enum Java com mapeamento explícito para o texto do banco (text + check continua igual).
8. **`TaskCompletionChanged.priority`** passa de `String` a `TaskPriority`, sem refatoração ampla do record.
9. **Vazamento.** `task.uncomplete` vindo da conta B sobre tarefa da conta A não altera o dado de A e recebe a mesma recusa dos demais comandos.

## Verificação

- App: `pnpm typecheck && pnpm lint && pnpm test`.
- API (JDK 21): `./gradlew check`. `PrimaryTelemetryTests`, `ProbeTransportTests` e `WalRecoveryTests` falham por ambiente e são tratados em outra frente.

## Resultado

Concluída parcialmente: 21/11/2026, branch `worktree-agent-a47c2e4ef866daaf6` (fast-forward de `feat/fatia-06-tarefas` em `4625a0e`). A parte `successorGone`/`undoBlocked` do critério 1 ficou em BLOQUEIO, descrito abaixo. Commits: `707606b` (docs Q265–Q270), `010abc9` (critérios 7 e 8), `a4dad21` (critério 1, servidor), `f2c4319` (critério 2 e convergência do critério 1 no app), `a7d7f7c` (critério 5), `3958dae` (critério 6) e `9b07165` (critério 9).

1. **Q265.**
   - Servidor: três testes novos em `TaskSeriesTests`.
     - `skipAndCancelNearMidnightWithAFastClockUseTheDeviceDateAndStoreTheAcceptance`. Vermelho: `expected "2026-11-17"`; o servidor usava a data do instante limitado.
     - `skipCancelAndUndoMoreThanFiveMinutesAheadAreRefused`. Vermelho: `expected "day_invalid"`; a tolerância do envelope era de 24 h.
     - `anUndoWithAFastClockRevertsXpAtTheAcceptanceInstant`. Vermelho: `expected: 0`; o XP era preservado com o instante do aparelho.
   - Correção: um caminho único, `Tasks.successor`, para concluir, pular e cancelar. A data sai do instante informado pelo aparelho, e o `createdAt` é `min(cliente, aceite)`. Os três comandos recusam o instante além da tolerância antes de qualquer escrita. O desfazer publica o instante limitado.
   - App: o teste Q265 de `task-series.test.ts` passou desde o início. A projeção já usava o instante do aparelho (`project.ts:147`); quem mudou foi o servidor.
2. **Q266.** Servidor: `completingASkippedOccurrenceMarksItDoneWithXpAndGeneratesNoOtherSuccessor`. Vermelho: `expected "accepted"`. A asserção antiga de `validation_failed` saiu de `skippingConsumesThePositionWithoutXpAndGeneratesTheNext`. Projeção: o teste Q266. Vermelho: `'skipped' !== 'done'`. Correção: `skipped` segue o caminho de `canceled` (Q241) no servidor e na projeção.
3. **Q267** e 4. **Q268**: só documentação, em spec/03 REQ-TAR-009 e na tabela do spec da fatia.
5. **Q269.** Teste em `tasks-present.test.ts`. Vermelho: `{done:2,total:5}`. Correção: `subtaskProgress` exclui as canceladas, e a seção de subtarefas da edição usa a mesma função. A API não calcula progresso.
6. **Q270.** Três fixtures de salto mudaram em `rrule-fixtures.json`. Vermelho nos dois motores: `expected 2026-03-08T07:30:00Z but was 07:00:00Z`. Correção: `Recurrence.dueAt` usa `ZonedDateTime.of`, e `dueAtFor` lê a hora com o offset anterior à transição.
7. e 8. Novos `TaskStatus` e `SeriesEndReason` em `tasks.domain`, com `wire()`/`fromWire`. `TaskCompletionChanged.priority` passou a `TaskPriority`. Não há mudança de comportamento: os testes existentes continuaram verdes.
9. Teste de vazamento em `TaskSeriesTests.anotherAccountCannotTouchOrReadTheSeries`: B tenta desfazer a ocorrência concluída de A. Resultado: `resource_inaccessible`, e o estado, a sucessora e o XP de A ficam intactos. O teste passou desde o início.

**BLOQUEIO (critério 1, `successorGone`).** Para decidir igual ao servidor, o app precisa de um dado que hoje não recebe. O servidor recusa o desfazer quando existe uma linha posterior na série que já não está livre, mesmo excluída, ou quando houve split. Depois de um snapshot, o app recebe da sucessora excluída só o tombstone, sem `seriesId` nem posição. Por isso a projeção estima com `plannedSuccessor`, a partir do `completedAt` canônico, que é o instante limitado. Exemplo de divergência: ocorrência vencida de uma série diária com `UNTIL` no dia D, concluída às 23:58 reais de D com o relógio do aparelho 3 min adiantado. O servidor não gera sucessora e aceita o desfazer. O app calcula com o dia D, prevê uma sucessora e, sem linha, conclui que ela foi excluída: bloqueia o desfazer. A `canceled` usa `updatedAt`, que é o instante de aceite, e tem a mesma imprecisão.

Opções:
- (a) O tombstone de tarefa leva `seriesId` e `seriesPosition` opcionais. É um campo novo só no contrato: a linha em `tasks` já os guarda. Com isso a projeção aplica a regra exata do servidor e a estimativa sai.
- (b) Uma coluna nova em `tasks` com a data civil usada para gerar a sucessora, exposta no `Task`.
- (c) Aceitar a divergência como transitória, como Q244: o servidor decide e REQ-SYN-017 reconcilia.

Recomendo (a): não muda o schema e elimina a heurística.

Checks:

- App: `typecheck` e `lint` limpos. `test:domain`: 333 testes, 332 passam, 0 falham, 1 ignorado (já existia). `test:components`: 79/79.
- API (JDK 21), `./gradlew check --continue`: 175 testes, 3 falham, 12 ignorados. As 3 falhas são as de ambiente tratadas em outra frente: `PrimaryTelemetryTests`, `ProbeTransportTests` e `WalRecoveryTests`. Nenhuma outra tarefa falhou.
- Contrato: `validate.py` não rodou porque o ambiente não tem `openapi_spec_validator`. O contrato não referencia `rrule-fixtures.json`; as fixtures rodam pelos dois motores.
