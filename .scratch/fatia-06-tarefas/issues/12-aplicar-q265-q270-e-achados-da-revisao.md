# 12 — Aplicar Q265–Q270 e os achados da revisão independente

Status: ready-for-agent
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
