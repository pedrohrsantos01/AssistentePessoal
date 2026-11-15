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

## Comments

`needs-info` (anterior): faltava a fonte da herança e a identidade da sucessora gerada offline.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Herança pelos campos-modelo (Q193 (15/11/2026)) e identidade da sucessora gerada no cliente (Q194 (15/11/2026)). Passa a `ready-for-agent`.
