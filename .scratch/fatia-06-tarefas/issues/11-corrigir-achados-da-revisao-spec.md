# 11 — Corrigir achados da revisão Spec da fatia 6

Status: ready-for-agent
Blocked by: none (critério 1 aguarda Q161 de Pedro)

Origem: revisão em dois eixos (`code-review`, Standards + Spec) de `feat/fatia-06-tarefas` contra `main`, em 20/11/2026. Invariante violada: REQ-TAR-005 ("no máximo uma ocorrência aberta por série") e REQ-TAR-005b; divergência entre projeção offline e servidor (spec/06).

## Critérios de aceite

Cada item nasce com **teste vermelho primeiro** (TDD), no servidor e na projeção, e só depois a correção.

1. **[aguarda Q161]** Concluir uma ocorrência `canceled` cuja sucessora já existe não gera nova sucessora; série continua com uma aberta. Proposta Q161: marca `done` com XP normal sem gerar sucessora.
2. Desfazer a conclusão da anterior depois de "esta e as próximas" (`series.split`) localiza a sucessora movida para a série nova e aplica REQ-TAR-005b (retira se intocada; recusa `successor_in_use` se usada), no servidor (`releaseSuccessor`) e no app (`laterOccurrence`).
3. Projeção offline usa a âncora de 24 h da conclusão que gerou a concessão (Q196), não o `completedAt` de uma reconclusão; mesmo resultado do servidor após desfazer/refazer.
4. Sucessora excluída: projeção e servidor convergem para o mesmo resultado do desfazer da anterior (o servidor hoje recusa `successor_in_use`; alinhar a projeção a essa regra, com teste).
5. Constante única para o limite de notas (5.000) no domínio, usada pela tela de edição (revisão Standards).
6. Reverter a regeneração não pedida de `contracts/pwa-m1` (PWA pausada, Q80), salvo se o build do contrato exigir; nesse caso justificar no commit.

Fora do escopo (registrado, sem refatorar agora — mudança cirúrgica): escrita de `Tasks` em `sync_deleted_ids`, duplicação `Choice`/`Chip`, parâmetros agrupáveis em `Series`, tokens `habit*` nas etiquetas, `Series.successor` longo.

## Verificação

`pnpm typecheck && pnpm lint && pnpm test` em /app; `Task*`, `RecurrenceTests`, `ModularityTests` na API; validação do contrato.

## Resultado

Concluída: parcialmente (critérios 1, 3, 4, 5 e 6; o critério 2 está em BLOQUEIO). 20/11/2026, branch `fatia06-issue11` (base `feat/fatia-06-tarefas`). Commits: `925516a` (critério 6), `df40f7b` (critério 5) e `deb1ac6` (critérios 1, 3 e 4, mais os testes do critério 2).

Vermelho → verde, critério a critério. O vermelho foi observado com o teste novo rodando sobre o código anterior à correção.

1. **Q241 (20/11/2026, = Q161).** Servidor: `TaskSeriesTests.completingACanceledOccurrenceKeepsItsSuccessorAndGeneratesNoOther`. Vermelho: `expected: 0 but was: 1`, porque a conclusão em 30/11 gerava outra sucessora. Projeção: o teste `Q241` de `task-series.test.ts`. Vermelho: a sucessora `third` aparecia na posição 3. Correção: `Tasks.complete` e `projectTasks` não geram sucessora quando a ocorrência estava `canceled`. Verde.
2. **BLOQUEIO** (abaixo). Os testes `TaskSeriesTests.undoAfterASplitFindsTheMovedSuccessor` e o teste do critério 2 em `task-undo.test.ts` foram rodados. Vermelho: o servidor dava `expected "successor_in_use" but was ""` (aceitou o desfazer), e a projeção reabria a anterior. Ficam como `@Disabled` e `todo`.
3. **Q196.** Servidor: `TasksRuntimeTests` agora confere `anchorAt` no `xpGrant`, na concessão e na restauração. Vermelho: o campo não existia. Projeção: teste do critério 3 em `task-undo.test.ts`. Vermelho: `xpDelta -12`, esperado `0`. Correção: `anchorAt` opcional no contrato (`XpGrant` de tarefa, mais duas fixtures) e sempre enviado por `Gamification.projections`, lido via `to_jsonb` para o replay em V6 de `TasksMigrationTests` continuar funcionando. `canonicalXp` usa esse campo. spec/00 e spec/06 foram atualizados. Verde.
4. **Sucessora excluída.** O servidor já recusava, coberto pelo caso `delete` de `TaskUndoConcurrencyTests.anyTouchOnTheSuccessorRefusesTheUndo`. Projeção: teste do critério 4 em `task-undo.test.ts`. Vermelho: `undoBlocked` vazio e a anterior reabria. Correção: a posição de uma ocorrência excluída canonicamente (tombstone ou `deletedAt` sobre a entidade incorporada) passa a contar como usada. Limite registrado em spec/06: depois de um snapshot completo a excluída não chega ao aparelho, e o servidor decide (REQ-SYN-017). Verde.
5. **Notas.** Teste em `tasks-domain.test.ts`. Vermelho: `does not provide an export named 'TASK_NOTES_MAX'`. Correção: `TASK_NOTES_MAX` em `domain/title.ts`, usado por `edit.tsx`, por `journey.ts` e por `pt.notesCount(count,limit)`. Verde.
6. **pwa-m1.** Revertido para o estado de `main`. O build do contrato não exige a regeneração. O `validate.py` de pwa-m1 já falhava no branch (`AssertionError: Command`, cópia divergente da base) e continua falhando com a versão de `main`. Realinhar fica para quando a PWA for retomada (Q80).

Q240 (20/11/2026) foi citada em spec/03 e spec/06: `done → canceled` mantém a sucessora. O comportamento já existia.

Checks:

- App: `typecheck` e `lint` limpos. `test:domain`: 328 testes, 326 passam, 0 falham, 1 ignorado (já existia) e 1 todo (critério 2). `test:components`: 79/79.
- API (JDK 21): `Task*`, `RecurrenceTests` e `ModularityTests` rodaram 56 testes, com 0 falhas e 1 ignorado (critério 2).
- Contrato: `build_contract.py` + `validate.py` com 117 fixtures (69 positivas, 48 negativas). `pnpm contracts:generate` regenerou `validate.cjs`.

BLOQUEIO: REQ-TAR-005b, critério 2 (desfazer depois de `series.split`)
Ambiguidade: o modelo não liga a ocorrência movida pelo split à série antiga. `series.split` move a sucessora para a posição 1 da série nova e libera a posição na antiga, e nenhuma coluna guarda de onde ela veio. As inferências possíveis falham em casos reais: `createdAt` da sucessora igual ao `completedAt` da anterior quebra depois de desfazer/refazer e não cobre a anterior `canceled`. "Série encerrada sem posição posterior" confunde o split com "Não repete" seguido de conclusão, e comparar relógios falha offline. Como o split limpa `generated_untouched`, o resultado correto é sempre `successor_in_use`; falta só localizar a sucessora.
Opções: (a) migration V9 com `task_series.split_from_series_id` + `split_from_position`, gravados pelo `series.split` e expostos no `taskSeries` do pull. `releaseSuccessor` e `laterOccurrence` passam a procurar também na série dividida a partir da posição posterior. (b) Recusar o desfazer de qualquer ocorrência `done` de série encerrada sem posição posterior, aceitando recusa indevida depois de "Não repete". (c) Aceitar que, depois do split, cada série tenha a sua aberta (invariante por série) e documentar.
Recomendo: (a), porque é o único caminho exato no servidor e na projeção offline. Mudança de schema exige a aprovação de Pedro (regra 3).
