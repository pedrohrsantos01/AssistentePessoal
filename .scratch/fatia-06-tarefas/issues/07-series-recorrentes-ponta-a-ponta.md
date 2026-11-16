# 07 — Séries recorrentes ponta a ponta: geração, pular, excluir série e dividir

Status: ready-for-agent
Blocked by: .scratch/fatia-06-tarefas/issues/04-edicao-subtarefas-etiquetas-exclusao.md, .scratch/fatia-06-tarefas/issues/06-motor-rrule-puro.md

## Problema e resultado

Fatia 7: tarefa recorrente com no máximo uma ocorrência aberta, gerada ao concluir, com herança Q104, "só esta" × "esta e as próximas" (split Q103), "pular esta" e "excluir a série" (Q106), offline e convergente.

## Escopo

- **Contrato** (dono nesta issue): `task.create` com dados da série; `task.skipOccurrence`; `series.split`; `series.end`; kind `taskSeries`; `task.complete` leva `successorTaskId` e os IDs das subtarefas copiadas, gerados no cliente; posição já gerada por outro aparelho = `reconciled`, sucessora local trocada pela canônica, pendências no ID local viram rejeição recuperável REQ-SYN-017 (Q194 (15/11/2026)). Regenerar validadores do app.
- **V8**: campos-modelo na série (título, notas, prioridade, `tagIds`, hora local do prazo, subtarefas-modelo); "esta e as próximas" atualiza o modelo, "só esta" só a ocorrência (Q193 (15/11/2026)); spec/00 §13.1 no mesmo commit.
- **API**: concluir ocorrência gera a sucessora na mesma transação com `generated_untouched = true`, herança Q104 (subtarefas reabertas, etiquetas, hora do prazo, `reminderEnabled`), `series_position` do motor RRULE e `UNIQUE (user_id,series_id,series_position)` impedindo duplicação; série encerrada não gera; qualquer `task.patch` limpa a marca (Q102). `task.skipOccurrence` grava `status='skipped'`, sem XP, e gera a próxima (Q177). `series.end` grava `ended_at` e preserva concluídas. `series.split` encerra a antiga antes da posição atual e cria a nova com a regra editada e COUNT restante, IDs do cliente.
- **App**: editor de recorrência Diária / Semanal (dias) / Mensal (dia) + intervalo + fim nunca/após N/até data (Q208 (15/11/2026)) na edição; âncora editável (Q105); diálogo "só esta" / "esta e as próximas"; exclusão com "Pular esta" / "Excluir a série" e confirmação com o número de concluídas preservadas; projeção offline da sucessora pelo motor da issue 06.

## Aceite

- REQ-TAR-005: no máximo uma ocorrência aberta por série, em qualquer replay ou conclusão concorrente em dois aparelhos (sem posição duplicada).
- Edge case de acúmulo: 10 dias sem concluir uma diária → uma ocorrência atrasada.
- Edge cases 2, 3 e 15 ponta a ponta (API + app); `skipped` fora de "Concluídas" e sem XP (Q177).
- Edge case 4 / Q104: subtarefas reabertas na sucessora; mudança "só esta" não aparece na sucessora.
- Q103: "esta e as próximas" divide a série; a nova série nasce na ocorrência atual com COUNT restante; a antiga fica encerrada antes da posição atual.
- Q106: "excluir a série" informa quantas concluídas serão preservadas e as preserva no histórico.
- Edge case 11 (parcial): split preserva `reminderEnabled`; agendamento fica para a fatia 8.
- Edge case 16: nenhum aviso de sobreposição com hábito de mesmo nome (Q100).
- XP de cada ocorrência é concessão própria (`source_id` = id da ocorrência).
- **Vazamento**: B não pula, divide, encerra nem lê série de A; `taskSeries` de A ausente do pull/snapshot de B.

## Arquivos prováveis

`contracts/primeiro-marco/{build_contract.py,openapi.json,examples.json}`, `app/src/core/sync/{protocol.ts,generated/*}`, `api/src/main/resources/db/migration/V8__task_series_template.sql`, `api/src/main/java/dev/ritmo/{tasks/Tasks.java,shared/Entity.java,sync/Sync.java}`, `api/src/test/java/dev/ritmo/TaskSeriesTests.java`, `app/src/core/db/account-store.ts`, `app/src/features/tasks/{recurrence.tsx,edit.tsx,domain/project.ts}`, `app/src/i18n/pt-BR.ts`, `app/test/integration/task-series.test.ts`, `app/test/components/task-recurrence.test.tsx`, `specs/00-modelo-de-dados.md`, `specs/06-sincronizacao.md`.

## Verificação

```bash
python contracts/primeiro-marco/build_contract.py && python contracts/primeiro-marco/validate.py
cd app && pnpm contracts:generate && pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e
cd api && ./gradlew check
```

## Resultado

16/11/2026, branch `fatia06-issue07` (base `feat/fatia-06-tarefas`): commits `90b8698` (contrato, V8, API, spec/00 e spec/06) e `92e81b8` (app).

O que foi entregue:

- **Contrato.** `task.create` com `series` opcional (`seriesId`, `rrule`, `anchorDate`); `task.complete` com `successorTaskId`/`successorSubtaskIds` opcionais; `task.skipOccurrence`, `series.split`, `series.end`; kind `taskSeries`. Validadores do app regenerados. Detalhes em spec/06 §8.2.1 (issue 07).
- **V8.** Campos-modelo de `task_series` (Q193) e `tasks.withdrawn_at` (Q195, sem uso até a issue 08). spec/00 §13.1 atualizado.
- **API.** `Series` (interno ao módulo `tasks`). Concluir ou pular gera a sucessora na mesma transação: modelo da série, `generatedUntouched`, subtarefas `todo`, `reminderEnabled` da ocorrência, posição do motor RRULE. Posição já gerada ou ocorrência já concluída/pulada por outro aparelho = recibo `reconciled` (Q194), e pendências no ID local recebem `resource_inaccessible`. `series.split` encerra a antiga e move a ocorrência para a posição 1 da nova. `series.end` grava `ended_at`. `tag.delete` tira a etiqueta dos modelos. `Tasks.execute` agora devolve se o comando foi reconciliado.
- **App.** `domain/series.ts` (forma do editor ↔ RRULE, COUNT restante, sucessora planejada); `projectTasks` projeta `taskSeries`, a sucessora offline com os IDs do cliente, pular, dividir e encerrar. `Journey`: conclusão/pulo levam os IDs da sucessora; `saveTask(…, scope)` gera `task.patch` + `series.split` ou `series.end`; `deleteSeries` usa a janela de 5 s e envia `series.end` + `task.delete`. Telas: `recurrence.tsx` (Diária/Semanal/Mensal, intervalo, fim) e diálogos em `edit.tsx`.

Verificação:

- Contrato: `build_contract.py` + `validate.py` (111 fixtures, 65 positivas, 46 negativas).
- API (JDK 21): `TaskSeriesTests` 9/9 (inclui vazamento A/B e corrida de duas conclusões em paralelo), `Task*` (TasksRuntime 7, TasksEditing 7, TasksIsolation 4, TasksMigration 1, TaskRules 7, TaskFoundationUnit 2), `RecurrenceTests` 7, `RuntimeTests` 46 (8 opt-in ignorados), `SyncRetentionTests` 11, `RestoreTests` 5, `RetentionLifecycleTests` 3 e `ModularityTests`: 0 falhas. `./gradlew check` completo não rodou (restrição da máquina).
- App: `typecheck` e `lint` limpos. `test:domain` 311 testes: 307 passam, 0 falham, 1 ignorado, 3 todo (Q143, Q144, Q142). `test:components` 77/77, sem aviso de `act`/console.
- `test/integration/task-series.test.ts` foi escrito e passa no typecheck, mas **não foi executado**: depende da API descartável (`RITMO_TEST_API`), e subir servidor não foi permitido.

BLOQUEIO: REQ-TAR-005 / Q142 — âncora fora da regra (herdado da issue 06)
Ambiguidade: posição 1 quando a âncora não casa com BYDAY/BYMONTHDAY.
Opções: (a) a âncora é a posição 1; (b) a primeira data ≥ âncora que casa.
Recomendo: (b). Até a decisão, servidor e app recusam (`validation_failed` / mensagem "O início não cai num dia desta repetição"). Costura em `domain/pending-policy.ts` (`anchorOutsideRule`) com teste `todo`.

BLOQUEIO: REQ-TAR-005 / Q202 — cancelar uma ocorrência recorrente
Ambiguidade: o spec não diz se `canceled` numa ocorrência gera a próxima. Hoje o patch `canceled` não gera, e a série fica sem ocorrência aberta.
Opções: (a) cancelar gera a próxima, como "pular esta"; (b) cancelar não gera, e a série só segue por nova edição.
Recomendo: (a), porque a regra "no máximo uma aberta" pressupõe que a série continue. Nada foi implementado além do comportamento atual.

Escolhas para o revisor:

- Tornar recorrente uma tarefa existente usa `series.split` sem série anterior (não há comando próprio em Q107). Sem prazo, o app envia antes um patch com `dueDate` = hoje (Q105).
- A âncora é a data do prazo e é editada pelo campo de prazo (Q105). A primeira ocorrência precisa ter o prazo na âncora, senão `validation_failed`.
- O COUNT restante (Q103) é calculado no cliente: o editor mostra o que falta a partir da posição atual, e o servidor grava a regra recebida.
- O modelo da nova série é a ocorrência como está na hora do split. Subtarefa acrescentada depois só entra no modelo num próximo "esta e as próximas".
- Mudar a regra sempre vale para "esta e as próximas", sem perguntar. Mudar só o status não pergunta. "Não repete" envia `series.end` e mantém a ocorrência como tarefa avulsa.
- "Excluir a série" = `series.end` + `task.delete` da ocorrência aberta, com a mesma janela local de 5 s (Q98). "Pular esta" vai direto para a fila, sem janela.
- "Hoje" (Q198) e o fuso da hora da sucessora vêm do `timeContext` do comando. A hora-modelo é lida no fuso do perfil. `createdAt` da sucessora = `completedAt` (ou o `occurredAt` do pulo).
- `task.delete` avulso de uma ocorrência (fora do diálogo) não gera a próxima.

## Comments

`needs-info` (anterior): faltava a fonte da herança e a identidade da sucessora gerada offline.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Herança pelos campos-modelo (Q193 (15/11/2026)) e identidade da sucessora gerada no cliente (Q194 (15/11/2026)). Passa a `ready-for-agent`.
