# 08 — Desfazer conclusão com sucessora existente e concorrência (REQ-TAR-005b)

Status: ready-for-agent
Blocked by: .scratch/fatia-06-tarefas/issues/07-series-recorrentes-ponta-a-ponta.md

## Problema e resultado

Desfazer a conclusão de uma ocorrência recorrente só é aceito se a sucessora continua intocada no servidor; caso contrário, é recusado com explicação, sem apagar trabalho posterior nem reverter XP. A corrida entre aparelhos precisa convergir.

## Escopo

- **API** `task.uncomplete` em ocorrência com sucessora: se `generated_untouched` ainda é `true` no servidor, retira a sucessora (grava `tasks.withdrawn_at`, sem `sync_deleted_ids`; refazer restaura a mesma linha/ID/posição, Q195 (15/11/2026)) e reabre a anterior na mesma transação; XP segue REQ-TAR-004 (< 24 h reverte, > 24 h preserva). Senão, rejeição definitiva recuperável com código novo no contrato (nome fixado aqui) e nenhum efeito.
- Refazer a conclusão após retirada: não duplica a posição; restaura a concessão original quando houve reversão, sem novo consumo (REQ-GAM-003a).
- **App**: projeção offline do desfazer (retira a sucessora local se intocada localmente); pré-verificação local mostra a explicação quando a sucessora já foi usada no aparelho; rejeição tardia do servidor incorporada pela interface de resultados existente (REQ-SYN-017), sem aparentar aceite.

## Aceite

- Edge case 13: sucessora editada, concluída ou com qualquer `task.patch` → desfazer recusado com mensagem; trabalho posterior e XP da anterior preservados.
- Sucessora intocada → retirada, anterior reaberta; a série continua com no máximo uma aberta.
- Geração, sync e reagendamento automático não limpam a marca; ação do usuário limpa (Q102).
- **Teste de concorrência** (API, Postgres real, duas threads/requests): A desfaz a anterior enquanto B edita / conclui a sucessora; as duas ordens de chegada; estado final e XP coerentes em cada ordem; recibos e replay estáveis; nenhuma posição duplicada.
- Integração app (dois repositórios contra a API real): o aparelho cujo desfazer foi recusado mostra a rejeição recuperável e incorpora o estado canônico (tarefa, série e XP).
- Repetir envio do `task.uncomplete` ou do refazer não altera o resultado.

## Arquivos prováveis

`contracts/primeiro-marco/{build_contract.py,openapi.json}`, `app/src/core/sync/{protocol.ts,generated/*}`, `api/src/main/resources/db/migration/V8__task_series_template.sql` (coluna `withdrawn_at`, compartilhada com a 07), `api/src/main/java/dev/ritmo/{tasks/Tasks.java,gamification/Gamification.java}`, `api/src/test/java/dev/ritmo/TaskUndoConcurrencyTests.java`, `app/src/core/db/account-store.ts`, `app/src/features/tasks/domain/project.ts`, `app/src/features/journey/sync-state.tsx` (rótulo da operação), `app/src/i18n/pt-BR.ts`, `app/test/integration/task-undo.test.ts`.

## Verificação

```bash
cd app && pnpm contracts:generate && pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e
cd api && ./gradlew check
```

## Resultado

20/11/2026, branch `fatia06-issue08` (base `feat/fatia-06-tarefas`): commits `9e1f0a2` (contrato, API, spec/00 e spec/06) e `4441447` (app).

O que foi entregue:

- **Contrato.** Código de negócio novo `successor_in_use` (nome fixado nesta issue). Campo opcional `withdrawnAt` em `Task`. Fixtures `pull-task-withdrawn` e a negativa correspondente. `validate.py`: 114 fixtures.
- **API.** `task.uncomplete` de uma ocorrência `done` procura a primeira posição posterior não retirada da série, com `FOR UPDATE`:
  - Se ela está intocada (`generated_untouched`, `todo` e não excluída), a sucessora e as subtarefas dela recebem `withdrawn_at`, sem tombstone. A anterior reabre e o XP segue Q196.
  - Senão, o comando é rejeitado com `successor_in_use` e nada muda.
- **API, efeitos em volta.** Concluir, pular e desfazer também limpam a marca. Qualquer ação sobre uma subtarefa limpa a marca do pai. Uma tarefa retirada responde `resource_inaccessible` a qualquer comando. `Series.successor` restaura a sucessora retirada antes de gerar outra: com o mesmo ID, o recibo é `accepted`; com outro ID, `reconciled`. Sem migration nova: V8 já tem a coluna.
- **App.** `domain/undo.ts` é puro. `projectTasks` retira e restaura a sucessora e expõe `withdrawn` e `undoBlocked`. A `Journey` recusa o desfazer localmente com `pt.undoSuccessorInUse`, sem enfileirar nada, e o refazer reenvia os IDs da sucessora retirada. "Corrigir" fica indisponível para `successor_in_use`.

Verificação:

- API (JDK 21): `TaskUndoConcurrencyTests` 6/6. Cobre as duas ordens de chegada para edição e para conclusão, 3 rodadas paralelas reais, 8 tipos de intervenção, 24 h, replay e vazamento A/B. Também passaram `TaskSeriesTests` 9, `TasksEditingTests` 7, `TasksRuntimeTests` 7, `TasksIsolationTests` 4, `ModularityTests` e `RetentionLifecycleTests` 3. O `./gradlew check` completo não rodou, por restrição da máquina.
- App: `typecheck` e `lint` limpos. `test:domain`: 319 testes, 315 passam, 0 falham, 1 ignorado, 3 todo. `test:components`: 77/77.
- `test/integration/task-undo.test.ts` foi escrito, mas não executado: depende de `RITMO_TEST_API`.

Continuam pendentes, sem mudança: Q142, Q143/Q144, `canceled` em ocorrência recorrente e "Pular esta" com desfazer de 5 s.

Escolhas para o revisor:

- Pular a anterior depois de um desfazer aceito também restaura a sucessora retirada, em vez de gerar outra.
- Sair de `done` por patch (`doing`/`canceled`) não passa pela regra REQ-TAR-005b, porque não é "desfazer". Isso mantém o comportamento das issues 04/07.
- A exclusão da sucessora feita em outro aparelho só é detectada pelo servidor. Localmente, só a exclusão pendente bloqueia o desfazer.
- `tag.delete` e `series.end` não limpam a marca.

## Comments

Sequencial depois da 07: mesmos arquivos de série e conclusão.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Sucessora retirada por `withdrawn_at` (Q195 (15/11/2026)); janela de XP ancorada na concessão (Q196 (15/11/2026)). Passa a `ready-for-agent`.
