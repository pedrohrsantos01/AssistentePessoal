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

Concluída: sim, com um BLOQUEIO residual no critério 4 (abaixo). 20/11/2026, branch `fatia06-issue11` (base `feat/fatia-06-tarefas`, integrada por fast-forward até `bbf812c`). Commits: `925516a` (critério 6, revertido pela integração em `bbf812c`), `df40f7b` (critério 5), `deb1ac6` (critérios 1, 3 e 4) e `f88fca5` (critério 2, Q242, e o resíduo do critério 4).

Vermelho → verde, critério a critério. O vermelho foi observado com o teste novo rodando sobre o código anterior à correção.

1. **Q241 (20/11/2026, = Q161).** Servidor: `TaskSeriesTests.completingACanceledOccurrenceKeepsItsSuccessorAndGeneratesNoOther`. Vermelho: `expected: 0 but was: 1`, porque nascia uma segunda sucessora. Projeção: o teste `Q241` de `task-series.test.ts`. Vermelho: a sucessora `third` aparecia na posição 3. Correção: `Tasks.complete` e `projectTasks` não geram sucessora quando a ocorrência estava `canceled`. Verde.
2. **Q242 (20/11/2026).** Servidor: `TaskSeriesTests.undoAfterASplitFindsTheMovedSuccessor`, reativado. Vermelho: `expected "successor_in_use" but was ""`. Projeção: teste Q242 de `task-undo.test.ts`, reativado e ampliado com estado vindo do pull. Vermelho: `'todo' !== 'done'`. Correção sem migration: o split encerra a série antiga e cria a nova no mesmo instante de aceitação. Sem ocorrência posterior, `releaseSuccessor` recusa com `successor_in_use` quando existe outra série da conta com `created_at` igual ao `ended_at` da série. A projeção aplica a mesma regra com `taskSeries`. O contra-exemplo "Não repete", seguido de conclusão, continua com o desfazer comum, coberto nos dois lados. Verde.
3. **Q196.** Servidor: `TasksRuntimeTests` confere `anchorAt` no `xpGrant`. Vermelho: o campo não existia. Projeção: teste do critério 3 em `task-undo.test.ts`. Vermelho: `xpDelta -12`, esperado `0`. Correção: `anchorAt` opcional no contrato, sempre enviado por `Gamification.projections` e lido via `to_jsonb` para o replay em V6 de `TasksMigrationTests`. `canonicalXp` usa esse campo. Verde.
4. **Sucessora excluída.** O servidor já recusava (caso `delete` de `TaskUndoConcurrencyTests.anyTouchOnTheSuccessorRefusesTheUndo`).
   - Com a entidade incorporada: o teste do critério 4 era vermelho (`undoBlocked` vazio). Correção: a posição excluída conta como usada. Verde.
   - Depois de um snapshot completo, só o tombstone chega. O teste "after a snapshot…" era vermelho (`undoBlocked` falso). Correção: numa série não encerrada, a ausência de posterior quando a regra previa sucessora no fechamento da anterior conta como sucessora excluída. Série esgotada e posições vencidas além de UNTIL continuam com o desfazer comum. Verde.
5. **Notas.** Vermelho: `does not provide an export named 'TASK_NOTES_MAX'`. Correção: `TASK_NOTES_MAX` usado pela edição, pela jornada e por `pt.notesCount`. Verde.
6. **pwa-m1.** Revertido em `925516a`. A integração `bbf812c` regenerou o pwa-m1 de novo, porque o `validate.py` exige o contrato de domínio igual, e o `validate.py` passa. Não foi revertido outra vez.

Q240 (20/11/2026) foi citada em spec/03 e spec/06. Q242 foi citada em spec/03 e spec/06.

Checks:

- App: `typecheck` e `lint` limpos. `test:domain`: 329 testes, 328 passam, 0 falham, 1 ignorado (já existia), 0 todo. `test:components`: 79/79.
- API (JDK 21): `Task*`, `RecurrenceTests` e `ModularityTests` rodaram 56 testes, com 0 falhas e 0 ignorados.
- Contrato: `validate.py` de primeiro-marco deu 117/117 em `deb1ac6`, sem mudança depois. O de pwa-m1 passa.

Suposição: a regra Q242 reconhece o split pela igualdade entre `ended_at` da série antiga e `created_at` de outra série. Um `series.end` e a criação de outra série no mesmo instante de aceitação, exato no microssegundo e em comandos distintos, seriam confundidos com um split.

BLOQUEIO: REQ-TAR-005b, critério 4 (série encerrada por "Excluir a série", depois de um snapshot)
Ambiguidade: "Excluir a série" grava `series.end` e `task.delete` da ocorrência aberta. Depois de um snapshot, o aparelho só tem a série encerrada e um tombstone sem série nem posição. O mesmo estado aparece em "Não repete" seguido da conclusão da aberta, em que o desfazer é o comum. O servidor recusa o primeiro caso; a projeção reabre e recebe a rejeição recuperável (REQ-SYN-017).
Opções: (a) incluir `seriesId`/`seriesPosition` no tombstone de tarefa (contrato). (b) Manter a divergência: o servidor decide e o aparelho incorpora a recusa.
Recomendo: (b), porque é um caso raro, sem perda de dado, e já coberto por REQ-SYN-017. (a) muda o contrato.
