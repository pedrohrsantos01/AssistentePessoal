# 01 — Contrato aditivo, migrations V7/0001 e módulo `tasks` isolado

Status: ready-for-agent
Blocked by: none

## Problema e resultado

Nenhuma tabela, comando ou kind de tarefas existe. Entregar a fundação que as outras issues usam sem tocar de novo nos arquivos-gargalo de contrato e schema: Flyway V7, Drizzle 0001, OpenAPI ampliado, tipos do app, chaves de entidade e o módulo `tasks` vazio com isolamento provado.

## Escopo

- **V7__tasks_foundation.sql**: `task_series`, `tasks`, `tags`, `task_tags` conforme spec/00 §13.1 (CHECKs Q94/Q101/Q108, `status` com `skipped` Q177, `reminder_enabled default true` Q113, `UNIQUE (user_id,series_id,series_position)` sem filtro). RLS + FORCE + policy `account_isolation` + grants a `ritmo_domain`. Ampliar CHECKs: `xp_events.source_type/module/amount/budget_cost`, `xp_award_decisions.source_type`, `xp_daily_budgets.module` (`habits|tasks`, sem `achievements`), `sync_deleted_ids.entity_kind IN ('habit','task','tag')`. Índices `tasks(user_id,status,due_at)` e `(user_id,revision)`.
- **Contrato** (`contracts/primeiro-marco/build_contract.py` → `openapi.json`, exemplos, `validate.py`): comandos `task.create`, `task.patch`, `task.complete`, `task.uncomplete`, `task.delete`, `tag.create`, `tag.patch`, `tag.delete`; kinds `task`, `tag`; `tombstone.entityKind` `habit|task|tag`; `xpGrant`/`xpDecision` com `sourceType`/`sourceId` aditivos; chave de `xpBudget` passa a `dayKey:module`. Título `maxLength` 500 (edge case 7). Comandos de série ficam para a issue 07.
- **App**: `pnpm contracts:generate`; tipos em `core/sync/protocol.ts` e `entityKey`; Drizzle `0001_tasks.sql` (rebuild de `canonical_entities`/`projected_views` com kinds novos e reescrita das chaves `xpBudget`), `pnpm db:bundle`.
- **API**: `shared/Entity.java` com as chaves novas; `shared/LogicalDay.java` extraído de `Habits.logicalDay` (Habits passa a delegar); pacote `dev.ritmo.tasks` com `Tasks.java` (rejeita todo comando com `validation_failed` até a issue 03) e `projections` vazio; `Sync` despacha `task.*`/`tag.*` para `Tasks`.
- Conferir `AccountInventory`, restauração e `ritmo_expire_sync`: se enumeram tabelas de domínio, incluir as novas.
- Atualizar spec/00 §13.1 (físico aplicado) e spec/06 §8 (nomes finais de campos) no mesmo commit.

## Aceite

- V7 aplica sobre V1–V6 sem alterá-las; `RetentionLifecycleTests`/`RestoreTests` continuam verdes.
- Teste de isolamento de banco: com `app.user_id` de B, `select/insert/update` em `tasks`, `task_series`, `tags`, `task_tags` de A afetam zero linhas ou falham no `WITH CHECK`; runtime não é dono das tabelas (padrão `databaseRolesEnforceReadWriteAndPreAuthenticationIsolation`).
- CHECKs: `due_date` e `due_at` juntos falham (Q94); subtarefa com prazo ou série falha (Q108); subtarefa de subtarefa falha; `entity_kind='task'` aceito.
- `python contracts/primeiro-marco/validate.py` passa com exemplos positivos/negativos de cada comando novo (inclusive `dueDate`+`dueAt` juntos inválido, título 501 inválido, campo desconhecido inválido).
- Migração local 0001 preserva hábitos/XP/fila existentes (teste em `migrations.test.ts`) e aceita os kinds novos.
- Kinds `task`/`tag` desconhecidos por um cliente antigo seguem Q206 (15/11/2026): sem protocolo novo, o deploy da fatia sobe `app_compatibility.min_supported_version` e builds antigos recebem 426 (teste da exigência de atualização).
- `ModularityTests` verde: `tasks` não depende de `habits` nem de `gamification`.

## Arquivos prováveis

`api/src/main/resources/db/migration/V7__tasks_foundation.sql`, `api/src/main/java/dev/ritmo/{tasks/Tasks.java,shared/Entity.java,shared/LogicalDay.java,habits/Habits.java,sync/Sync.java}`, `contracts/primeiro-marco/{build_contract.py,openapi.json,examples.json,validation-result.json}`, `app/src/core/sync/{protocol.ts,generated/*}`, `app/drizzle/{0001_tasks.sql,meta/_journal.json,migrations.ts}`, `app/test/migrations.test.ts`, `api/src/test/java/dev/ritmo/TasksIsolationTests.java`, `specs/00-modelo-de-dados.md`, `specs/06-sincronizacao.md`.

## Verificação

```bash
python contracts/primeiro-marco/build_contract.py && python contracts/primeiro-marco/validate.py
cd app && pnpm contracts:generate && pnpm db:bundle && pnpm typecheck && pnpm lint && pnpm test
cd api && ./gradlew check
```

## Comments

15/11/2026 (planejamento): `needs-info` porque limites de campo entravam em CHECKs imutáveis da V7 e o comportamento de builds antigos estava aberto.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Limites de campo da V7 seguem Q201 (15/11/2026) (notas ≤ 5.000; etiqueta 1–40 única entre ativas por `title_key`; `colorToken`; ≤ 20 etiquetas por tarefa; ≤ 50 subtarefas por pai); builds antigos seguem Q206 (15/11/2026). Passa a `ready-for-agent`.

## Resultado

16/11/2026, branch `fatia06-issue01-fundacao`: commits `21dc748` (contrato), `6b9118a` (app/Drizzle 0001), `1d28cfd` (V7/API/specs).

Concluída: não. Todo o escopo está implementado e os testes do escopo passam. Falta a confirmação de dois critérios, que dependem do `./gradlew check` completo e serializado (o coordenador roda depois do merge, por causa da carga da máquina): `RetentionLifecycleTests`/`RestoreTests` verdes sobre V7.

Evidência:
- `validate.py` do primeiro-marco: 71 schemas, 96 fixtures (57 positivas, 39 negativas), incluindo `dueDate`+`dueAt`, título 501, campo desconhecido e os negativos de cada comando novo. O `pwa-m1` foi regenerado e o `validate.py` dele passa. Ambiente: jsonschema 4.26.0, openapi-spec-validator 0.7.2, pglast 7.23 (a 7.10 não estava disponível no índice), Unicode 15.0.0.
- App: `pnpm typecheck` e `pnpm lint` com exit 0. `test:domain`: 218 testes, 217 passam, 0 falhas, 1 ignorado (já existia). `test:components`: 51 testes, 50 passam; o único que falhou (`journey.test.tsx` "discard confirms only…") estourou o timeout de 5 s com load ~90 e passou isolado em 1,6 s.
- API (JDK 21, só as classes do escopo): `TaskFoundationUnitTests` (2), `TasksIsolationTests` (4: RLS/dono/FK composta, CHECKs/triggers/XP/`sync_deleted_ids`, contrato + `validation_failed`, 426 de Q206), `TasksMigrationTests` (1: V6 para V7 com replay de recibo antigo) e `ModularityTests`, todos verdes em 2 min 14 s. O `./gradlew check` completo não foi rodado, a pedido do coordenador.

Decisões de forma tomadas nesta issue, registradas em spec/00 §13.1 e spec/06 §8.2.1:
- `tags.name_key`: coluna com índice único parcial, no padrão de `habits.title_key`, para Q201.
- O prazo do patch é atômico: `dueDate` e `dueAt` vêm sempre juntos.
- `status` no patch aceita só `todo`, `doing` e `canceled`.
- A chave de `xpDecision` passa a ser `sourceId` nas decisões de tarefa.
- `taskSeries` já entra no CHECK local.
- `notes` é nula ou tem 1–5.000 pontos de código.

Pendência operacional (Q206): o deploy da fatia precisa subir `app_compatibility.min_supported_version` e a versão do app.
