# Fatias 6 e 7 — Tarefas (caminho feliz e recorrência)

Status: planejamento, 15/11/2026. Nenhum código escrito por este documento.

Fontes canônicas: [spec/03](../../specs/03-tarefas.md), [spec/00 §4, §12, §13.1](../../specs/00-modelo-de-dados.md), [spec/06 §8 (REQ-SYN-020)](../../specs/06-sincronizacao.md#8-contrato-aditivo-da-fase-1--15112026), [spec/04 §1](../../specs/04-gamificacao.md) (REQ-GAM-001/002/002a/003/003a/005/006), [spec/13](../../specs/13-contrato-primeiro-marco.md) (§1, §3, §5, §18), [spec/08](../../specs/08-briefing.md) (REQ-BRF-000/005/005a, card "Tarefas de hoje") e [inventário de lacunas](../fase1-fatias/lacunas.md) (G1–G28 = Q81–Q108; G97 = Q177; G98 = Q178; G111 = Q191; G113–G129 = Q193–Q209). Esta especificação organiza a entrega; não cria uma segunda versão dos contratos.

## 1. Objetivo

Pedro cria uma tarefa em até dois toques a partir do Briefing, sem rede, e a vê agrupada por prazo civil. Edita, organiza com subtarefas e etiquetas, busca, conclui e ganha XP no módulo `tasks` com teto próprio, sem duplicação entre aparelhos. Na fatia 7, tarefas recorrentes geram uma ocorrência por vez ao concluir, respeitam COUNT/UNTIL, aceitam "pular esta", "excluir a série" e "esta e as próximas", e o desfazer da conclusão respeita a sucessora intocada (REQ-TAR-005b). Tudo converge entre dois clientes pelo contrato aditivo de sync, com isolamento por conta nas três camadas.

## 2. Mapa de requisitos

| Requisito | Comportamento a entregar | Decisões | Issue |
|---|---|---|---|
| REQ-TAR-001 | Criação rápida (título + salvar, ≤ 2 toques desde o Briefing), sem prazo vai para "Sem data", offline | — | 03 |
| REQ-TAR-002 | Tela de edição dedicada; troca rápida só `todo`↔`done`; `doing` com indicador; sair sem salvar confirma; excluir confirma + desfazer 5 s local; excluir/cancelar concluída segue Q95 | Q95, Q97, Q98, Q178 | 04 |
| REQ-TAR-003 | Grupos Atrasadas/Hoje/Amanhã/Próximos 7 dias/Sem data pela data civil do perfil, virada à meia-noite local; Atrasadas primeiro sem cor de alarme; aba Concluídas (30 dias); ordenação prioridade → horário → `sort_order`; arrastar persiste `sort_order` | R4-Q18 | 02, 03, 05 |
| REQ-TAR-004 | XP `task_completion` (5/8/12) no módulo `tasks` com teto 150; desmarcar em 24 h reverte; refazer restaura sem novo consumo; concluir pai pergunta pelas subtarefas | Q95, Q96 | 02, 03, 04 |
| REQ-TAR-005 / 005a | Série `task_series` + ocorrência por conclusão; no máximo uma aberta; herança Q104; âncora Q105; "só esta"/"esta e as próximas" (split); "pular esta"/"excluir a série"; BYMONTHDAY=31 cai no último dia; vencidas puladas consomem COUNT | Q101, Q103–Q106, Q177 | 06, 07 |
| REQ-TAR-005b | Desfazer conclusão com sucessora: intocada → retira e reabre; usada → recusa explicada; reconciliação REQ-SYN-017; teste de concorrência | Q102 | 08 |
| REQ-TAR-006 | `due_date` XOR `due_at`; data civil preservada ao mudar de fuso; instante preservado no prazo com hora; prazo ≠ dia de XP | Q94 | 01, 02, 03 |
| REQ-TAR-007 | Subtarefa = `tasks.parent_id`, um nível, sem prazo/série/XP; progresso "2/5"; exclusão em cascata | Q108, Q178, Q269 | 04 |
| REQ-TAR-008 | Etiquetas: criar, renomear, cor, filtrar por uma; excluir remove associações, nunca tarefas | Q108 | 04 |
| REQ-TAR-008a | Expressão `=…` avaliada sem `eval`, resultado exibido ao lado, texto preservado | — | 02, 05 |
| REQ-TAR-008b | Comandos `task.*`, `series.*`, `tag.*`; kinds `task`, `taskSeries`, `tag`; `sync_deleted_ids` com `task`/`tag`; idempotência, LWW por campo, exclusão vence | Q107 | 01, 03, 04, 06 |
| REQ-TAR-009 | Busca em título, notas e nome de etiqueta (Q268), normalização de acento, ≤ 200 ms sobre 5.000 tarefas com índice local | — | 02, 05 |
| spec/03 §2 | Carregando (skeleton 3 linhas), vazio total, tudo concluído hoje, > 20 atrasadas com "reagendar todas para hoje" | Q99 | 03, 05 |
| REQ-GAM-005/006 | Subtarefa sem XP; < 10 s entre `created_at` e `completed_at` do cliente conta 2× no teto | Q96 | 02, 03 |
| REQ-BRF-005/005a | Card "Tarefas de hoje" no Briefing, até 5 itens concluíveis no card, grupos pela data civil | R4-Q18 | 03 |

## 3. Fora de escopo

- REQ-TAR-010 inteiro (fatia 8): agendamento, toggle "Lembrete" na tela, orçamento 40/24, pedido de permissão (Q191/G111), ação rápida pela notificação, edge cases 11 e 12. **Fica pronto nesta fatia:** coluna `tasks.reminder_enabled boolean default true`, campo `reminderEnabled` no contrato (`task.create`/`task.patch`/kind `task`), herança pela sucessora e preservação no split. Nenhum código de `expo-notifications`.
- Briefing completo (ordem configurável, manchete, fechamento do dia) e conquistas de 100/500 tarefas (fatia 4).
- Kanban, Gantt, dependências, anexos, comentários, colaboração, linguagem natural de data, filtro avançado (spec/03 §4).
- Aviso de sobreposição hábito × tarefa recorrente (Q100: coexistem sem aviso).
- Qualquer alteração em V1–V6 ou em `0000_account.sql`.

## 4. Arquitetura

### 4.1 Backend — módulo Modulith `tasks`

Espelhar o vertical de hábitos (`api/src/main/java/dev/ritmo/habits`):

- `dev.ritmo.tasks.Tasks` (`@Service`, API pública pequena): `execute(user, operation, revision, profileTimeContext)` para os comandos `task.*`, `tag.*`, `series.*`; `projections(user)` para os kinds `task`, `taskSeries`, `tag` e `tombstone` (`entityKind` `task`/`tag`). Validação de domínio por `BusinessFailure` com os códigos já existentes (`validation_failed`, `resource_inaccessible`, `id_content_conflict`, `day_invalid`) e um código novo para a recusa de REQ-TAR-005b (nome fixado no contrato da issue 08; rejeição definitiva recuperável, REQ-SYN-017).
- Eventos públicos síncronos, como `HabitChanged`/`HabitDeleted`: `TaskCompletionChanged` (userId, taskId, priority, isSubtask, createdAt e completedAt do cliente, dayKey, done, motivo `complete|uncomplete|delete|cancel|withdraw`, revision, operationId, acceptedAt). `tasks` nunca importa `gamification`.
- `gamification.Gamification` ganha `@EventListener onTaskCompletionChanged`, que exige transação ativa (mesmo guard `xp_requires_domain_transaction`) e aplica concessão/reversão/restauração em `xp_events`, `xp_award_decisions`, `xp_transitions` e `xp_daily_budgets(module='tasks')`. Valor e decisão preservados (REQ-GAM-003a). Teto de tarefas fixo em 150; custo dobrado < 10 s (REQ-GAM-006).
- `sync.Sync.process` despacha `task.*`/`tag.*`/`series.*` para `Tasks.execute` e inclui `tasks.projections(user)` em `projections(user)`. Snapshot inclui os novos kinds automaticamente.
- `Habits.logicalDay` é usado pelo cálculo de `dayKey` da conclusão: mover para `shared` (ex.: `shared/LogicalDay.java`) em vez de criar dependência `tasks → habits`. `ModularityTests` deve continuar verde.
- Todas as consultas filtram `user_id` (CLAUDE §5 camada 1); nenhum `findById` sem conta.
- Geração da sucessora, retirada da sucessora, split e cascata de subtarefas acontecem dentro de `Tasks.execute`, na mesma transação/revisão/recibo do comando (spec/13 §5).

**Riscos de engenharia anotados (não são lacunas de produto):**

- `Sync.process` reconstrói todas as projeções da conta para achar as afetadas pela revisão. Com 5.000 tarefas isso cresce a cada operação. A issue 03 mede e, se preciso, faz `Tasks.projections` aceitar filtro por revisão, sem mudar o contrato.
- Limite de 32 entidades por envelope (spec/13 §18): `tag.delete` em muitas tarefas, exclusão de pai com muitas subtarefas e conclusão recorrente com subtarefas podem exceder. Usar o caminho existente (tombstone no ack + `resync_required`), sem aumentar o limite.
- Kinds de XP hoje são chaveados por `habitDayId` (`xpGrant`, `xpDecision`) e `xpBudget` só por `dayKey`. Com `module='tasks'`, `xpBudget` colide. O contrato da issue 01 acrescenta `sourceType`/`sourceId` (aditivo) e muda a chave de `xpBudget` para `dayKey:module`, com migração local que reescreve as chaves existentes.

### 4.2 Banco (Postgres)

- Tabelas `tasks`, `task_series`, `tags`, `task_tags` exatamente como spec/00 §13.1, com `user_id`, PK `(user_id,id)`, FKs compostas, `ENABLE`+`FORCE ROW LEVEL SECURITY`, policy `account_isolation` (`USING` e `WITH CHECK` sobre `app.user_id`), grants somente para `ritmo_domain` (padrão V1/V2).
- CHECKs de §13.1: `num_nonnulls(due_date,due_at) <= 1`; subtarefa sem prazo/série e pai sem `parent_id`; status `todo/doing/done/canceled/skipped`; prioridade `none/low/medium/high`; `UNIQUE (user_id,series_id,series_position)` sem filtro de exclusão; no máximo um entre `until_date` e `count`.
- Índices: `tasks (user_id, status, due_at)` (spec/00 §9) e `(user_id, revision)` para projeção afetada.

### 4.3 App — projeção local e UI

- `app/src/features/tasks/domain/` puro (sem `core/db` nem `app/`): agrupamento civil, ordenação, XP projetado, janela 24 h/10 s, parser de expressão, normalização de busca, motor RRULE, projeção `projectTasks(base, pending, civilToday)` análoga a `features/habits/domain/project.ts`.
- `core/db/account-store.ts` incorpora kinds `task`/`taskSeries`/`tag`, enfileira comandos na mesma transação da projeção (spec/13 §3) e expõe a apresentação de tarefas. O desfazer de 5 s da exclusão (Q98) é estado de UI em memória: o comando só é enfileirado ao fim da janela; fechar o app dentro da janela não enfileira nada (ver edge case 14).
- Drizzle `0001_tasks.sql`: reconstrução das tabelas cujo `CHECK(kind IN …)` precisa aceitar os kinds novos (`canonical_entities`, `projected_views`) e o índice local de busca (Q204 (15/11/2026)).
- UI composta só com `src/ui/primitives.tsx` e tokens Ritmo-App (Q99, spec/11); textos em `src/i18n/pt-BR.ts`; `accessibilityLabel` e alvo ≥ 44 pt. Superfícies novas em `features/journey/navigation.ts`: `tasks`, `taskEdit`, `tasksDone`. Card `tasks` no registro `features/briefing/providers.tsx` (módulo `tasks`).
- Grupos da lista reconstroem à meia-noite civil do perfil com timer da próxima fronteira, independente da virada lógica de hábitos (REQ-BRF-005a, REQ-GAM-008a).

### 4.4 Sync — comandos e kinds

Extensão aditiva de `/api/v1/sync/push` e `/pull` (REQ-SYN-020), validada pelo OpenAPI gerado em `contracts/primeiro-marco/build_contract.py`:

| Comando | Issue | Notas |
|---|---|---|
| `task.create` | 01/03 | `taskId`, `title`, `notes`, `priority`, `dueDate` XOR `dueAt`, `parentId`, `tagIds`, `reminderEnabled`, `sortOrder`, `createdAt`; primeira ocorrência de série leva os dados da série (issue 07) |
| `task.patch` | 01/04 | só campos alterados; `tagIds` conjunto inteiro; limpa `generated_untouched` |
| `task.complete` / `task.uncomplete` | 01/03, 07, 08 | `completedAt`, `dayKey`, `timeContext`; sucessora na mesma transação |
| `task.delete` | 01/04 | após 5 s locais; cascata de subtarefas; `sync_deleted_ids(kind task)` |
| `tag.create` / `tag.patch` / `tag.delete` | 01/04 | `tag.delete` remove dos conjuntos e grava `sync_deleted_ids(kind tag)` |
| `task.skipOccurrence`, `series.split`, `series.end` | 07 | IDs da nova série vêm do cliente |

Kinds de pull: `task`, `tag` (issue 01) e `taskSeries` (issue 07); `tombstone.entityKind` passa a `habit|task|tag`. Dependências locais (`dependsOn`) ligam patch/complete/delete à criação ainda não confirmada, como nos hábitos.

## 5. Plano de migrations

| Versão | Conteúdo | Issue |
|---|---|---|
| Flyway **V7__tasks_foundation.sql** | `task_series`, `tasks`, `tags`, `task_tags` + RLS/FORCE/policy/grants; ampliar CHECKs: `xp_events.source_type IN ('habit_log','task_completion')`, `xp_events.module IN ('habits','tasks')`, `xp_events.amount` (10 para hábitos; 5/8/12 para tarefas, por CHECK condicionado a `source_type`), `xp_events.budget_cost` (= amount ou 2× amount em tarefas), `xp_award_decisions.source_type`, `xp_daily_budgets.module IN ('habits','tasks')`, `sync_deleted_ids.entity_kind IN ('habit','task','tag')`. `module='achievements'` **não** entra (fatia 4) | 01 |
| Flyway **V8__task_series_template.sql** | Campos-modelo da série (Q193 (15/11/2026)) e `tasks.withdrawn_at` da sucessora retirada (Q195 (15/11/2026)) | 07/08 |
| Drizzle **0001_tasks.sql** | Rebuild de `canonical_entities`/`projected_views` com kinds novos; reescrita das chaves `xpBudget`; índice local de busca (Q204 (15/11/2026)) | 01 (busca: 05) |

Cada migration atualiza spec/00 §13.1/§13.7 no mesmo commit (CLAUDE §1 regra 3). Antes de V7: conferir se `AccountInventory`, restauração (`RestoreTests`) e `ritmo_expire_sync` enumeram tabelas de domínio e precisam conhecer as novas (exclusão de conta abrange tudo, CLAUDE §4).

## 6. Estratégia de testes

### 6.1 Domínio puro (TS `node --test` e JUnit, com fixtures compartilhadas)

Fixtures JSON em `contracts/primeiro-marco/` (padrão `domain-fixtures.json`) executadas pelas duas linguagens: agrupamento civil, XP por prioridade, janela 24 h, regra 10 s, expressão e próximas ocorrências RRULE. Divergência Java/TS falha nos dois lados.

| Edge case spec/03 §3 | Teste | Issue |
|---|---|---|
| 1 Prazo no passado → Atrasadas | domínio (agrupamento) + componente | 02, 03 |
| 2 Recorrente concluída antes do prazo → próxima da data prevista | RRULE + API série | 06, 07 |
| 3 Recorrente vencida concluída hoje → skip das vencidas, posições consomem COUNT | RRULE + API série | 06, 07 |
| 4 Subtarefas resetam na sucessora | API + projeção local | 07 |
| 5 Concluir/desfazer repetido → uma concessão, restauração sem novo consumo | domínio XP + API gamificação | 02, 03 |
| 6 500 atrasadas → lista virtualizada + lote | componente + medida de desempenho | 05 |
| 7 Título 2.000 → limite 500 com contador | domínio + componente + contrato (`maxLength` 500) | 02, 03 |
| 8 Acento/emoji na busca | domínio (normalização) + desempenho 5.000 | 02, 05 |
| 9 Edição simultânea em campos distintos | API (dois clientes) + app integração | 04 |
| 10 Excluída num aparelho, editada no outro → exclusão vence | API + app (`resource_inaccessible`) | 04 |
| 11 Split com lembrete | só preservação de `reminderEnabled`; agendamento na fatia 8 | 07 |
| 12 Conclusão pela notificação | fora (fatia 8) | — |
| 13 Desfazer recorrente com sucessora usada | API concorrência + app REQ-SYN-017 | 08 |
| 14 Exclusão desfeita em 5 s → nada enviado | store/componente: fila vazia, outro cliente não vê | 04 |
| 15 "Pular esta" com COUNT | RRULE + API | 06, 07 |
| 16 Hábito e tarefa com mesmo assunto | componente: nenhum aviso | 07 |

RRULE: `FREQ=DAILY|WEEKLY|MONTHLY`, `INTERVAL`, `BYDAY`, `BYMONTHDAY` (31 em fevereiro, abril, ano bissexto), `COUNT` por posição, `UNTIL` inclusivo, âncora sem prazo = hoje, DST (hora do prazo preservada em hora local), entrada inválida/fora do subconjunto rejeitada.

### 6.2 Integração API (Testcontainers Postgres real, padrão `RuntimeTests`)

- Ponta a ponta por HTTP: criar/concluir/desfazer/excluir com XP, replay de lote e de operação, `limit_reached`, custo 2×, 24 h com relógio controlado (`RESET_CLOCK`), `completedAt` futuro recusado.
- **Teste de vazamento** (obrigatório, CLAUDE §5 camada 3): A cria tarefa, subtarefa, série e etiqueta; B tenta `task.patch/complete/delete`, `tag.patch/delete`, `task.create` com `parentId`/`tagIds` de A → `resource_inaccessible`; pull e snapshot de B sem nada de A; consulta direta com `app.user_id` de B devolve zero linhas (RLS); FK composta impede ligar `task_tags` a etiqueta de outra conta.
- Falha obrigatória de XP desfaz tarefa, recibo e feed (padrão `aRequiredXpFailureRollsBack…`).
- **Concorrência REQ-TAR-005b** (issue 08): duas requisições paralelas (A desfaz a anterior; B edita ou conclui a sucessora), nas duas ordens de chegada, com o lock por conta; estado final, XP e recibos coerentes; nenhuma posição duplicada; replay estável.
- `ModularityTests` verde; nenhum acesso de `tasks` a internos de outro módulo.

### 6.3 App

- Store/integração (`test/*.test.ts`, `test/integration/*.test.ts`): intenção + projeção na mesma transação, offline → sync → convergência entre dois repositórios contra a API real (padrão `sync.test.ts`, `deletion.test.ts`), rebase de pendências sobre tombstone.
- Componentes (`test/components/*.test.tsx`, Testing Library): estados carregando/vazio/tudo concluído/>20 atrasadas/erro, criação em ≤ 2 toques, contador 500, confirmação de saída/exclusão, desfazer 5 s, diálogos de série, `accessibilityLabel` em todo controle.
- Desempenho: busca ≤ 200 ms com 5.000 tarefas (padrão `performance-*.test.ts`).

### 6.4 Android visível (issue 09)

`scripts/verify-android-journey.ps1` ampliado com a jornada de tarefas: emulador e acompanhamento visíveis para Pedro, abertos só durante o teste e encerrados ao fim (inclusive em falha), preservando processos preexistentes. Screenshots das telas de Tarefas para aprovação de Pedro antes do merge (Q99/G19). Pedro valida no aparelho ao fim da fatia (G4).

## 7. Definition of Done (CLAUDE §7)

- [ ] Todos os critérios de aceite de spec/03 no escopo da §2 passam
- [ ] Teste unitário da regra de negócio; teste de componente de cada tela; **teste de vazamento entre usuários**
- [ ] Funciona offline e sincroniza ao voltar
- [ ] Estados carregando, vazio e erro implementados — nada de tela branca
- [ ] `accessibilityLabel` em todo controle, alvo de toque ≥ 44 pt
- [ ] Migration Flyway V7 (e V8, se houver) e Drizzle 0001 aplicadas; spec/00 atualizado no mesmo commit
- [ ] `ModularityTests` verde
- [ ] Sem warning novo
- [ ] `pnpm typecheck && pnpm lint && pnpm test` em `/app` e `./gradlew check` em `/api`
- [ ] Jornada Android visível aprovada e screenshots aprovados por Pedro (Q99)
- [ ] Revisão independente (G4) antes do merge em `main`; commits `feat(tasks): … (REQ-TAR-00N)`

## 8. Orquestração de agentes (G4–G7)

Branch única da fatia (ex.: `feat/fatia-06-tarefas`); cada agente em worktree próprio. 3–5 subagentes, nunca dois agentes editando o mesmo arquivo-gargalo ao mesmo tempo.

**Arquivos-gargalo** (um dono por onda): `contracts/primeiro-marco/build_contract.py` + `openapi.json` + `app/src/core/sync/generated/*`; `app/src/core/sync/protocol.ts`; `app/src/core/db/account-store.ts`; `api/.../sync/Sync.java`; `api/.../shared/Entity.java`; `api/.../gamification/Gamification.java`; `api/.../tasks/Tasks.java`; `app/src/i18n/pt-BR.ts`; `app/src/features/journey/navigation.ts`.

| Onda | Agentes em paralelo | Por que não colidem |
|---|---|---|
| A | **01** (dono de contrato/migrations/kinds) ∥ **02** (domínio puro TS+Java) ∥ **06** (motor RRULE puro, Q208 (15/11/2026)) | 02 e 06 só criam arquivos novos em `features/tasks/domain/` e `api/.../tasks/domain/`, mais fixtures JSON próprias |
| B | **03** (um agente: vertical criar/listar/concluir) | toca todos os gargalos; sozinho |
| C | **04** (edição/subtarefas/etiquetas) ∥ **05** (busca/expressão/reordenação/lote) | 04 fica na tela de edição e comandos `task.patch/delete`, `tag.*`; 05 fica na lista (cabeçalho de busca, arrastar, lote). Conflito previsível só em `pt-BR.ts`/`navigation.ts`: 05 rebaseia sobre 04 antes do merge |
| D | **07** → **08** (sequenciais) | mesmos arquivos de série e conclusão |
| E | **09** + agente revisor independente (sem a conclusão do implementador) | revisor só lê |

Lacuna surgida na implementação pausa só a parte afetada e volta a Pedro em formato BLOQUEIO (G7). Desde 15/11/2026 nenhuma issue depende das lacunas abaixo; o rótulo segue o rótulo de [triage-labels](../../docs/agents/triage-labels.md), que não permite `ready-for-agent` com decisão necessária em aberto.

## Lacunas resolvidas (15/11/2026)

As 17 lacunas encontradas no planejamento foram aprovadas por Pedro em 15/11/2026, todas com a recomendação (rodada 13 de [lacunas.md](../fase1-fatias/lacunas.md); G113–G129 = Q193–Q209). As decisões estão em spec/00, spec/03, spec/04, spec/06 e spec/08.

| Lacuna | Q | Decisão |
|---|---|---|
| L1 — origem dos campos herdados pela sucessora | Q193 | `task_series` guarda campos-modelo (título, notas, prioridade, `tagIds`, hora local do prazo, subtarefas-modelo). "Esta e as próximas" atualiza o modelo; "só esta" altera só a ocorrência. Exige V8 e spec/00 §13.1. |
| L2 — identidade da sucessora gerada offline | Q194 | `task.complete` leva `successorTaskId` e os IDs das subtarefas copiadas, gerados no cliente. Se outro aparelho já gerou a posição, o comando é `reconciled`, a sucessora local é trocada pela canônica e operações pendentes no ID local viram rejeição recuperável (REQ-SYN-017). |
| L3 — sucessora retirada e refazer | Q195 | Coluna `tasks.withdrawn_at`; refazer restaura a mesma linha, ID e posição, ainda `generated_untouched`. Sem `sync_deleted_ids`. Exige V8. |
| L4 — âncora da janela de 24 h | Q196 | A janela conta do `completed_at` da conclusão que gerou a concessão; XP preservado após 24 h fica definitivo. |
| L5 — custo dobrado e teto | Q197 | O custo dobrado (< 10 s) precisa caber inteiro no teto; senão `limit_reached`. O consumo nunca excede o teto. |
| L6 — fronteira de "vencida" | Q198 | Vencida = data civil < hoje. Diária às 08:00 de ontem concluída hoje às 10:00 gera a de hoje. |
| L7 — "reagendar todas para hoje" | Q199 | Só data → `dueDate` hoje; com hora → mesmo horário hoje. Em ocorrência recorrente conta como "só esta" e intervenção (limpa `generated_untouched`). |
| L8 — extensão e formato da expressão | Q200 | Do primeiro `=` até o próximo `=` ou o fim; só a primeira expressão; `.` e `,` são decimais (um por número), sem milhar; divisão por zero = inválida; resultado pt-BR, inteiro sem casas, senão 2 casas ("269,70"). |
| L9 — limites de campos | Q201 | Notas ≤ 5.000 pontos de código; etiqueta 1–40, única entre ativas pela normalização `title_key`; cor por `colorToken` (spec/11); ≤ 20 etiquetas por tarefa; ≤ 50 subtarefas por pai. |
| L10 — onde aparece `canceled` | Q202 | Sai da lista principal e aparece em Concluídas com rótulo "Cancelada" por 30 dias. |
| L11 — diálogo do pai com subtarefas abertas | Q203 | "Concluir todas" / "Só a tarefa" / "Cancelar"; desmarcar o pai não reabre subtarefas; concluir todas as subtarefas não conclui o pai. |
| L12 — escopo da busca e índice local | Q204 | Todas as tarefas não excluídas (inclui concluídas de qualquer idade, canceladas, puladas e subtarefas exibidas com o pai); tabela local de texto normalizado, FTS5 se o `expo-sqlite` empacotado suportar, registrada em spec/00 §13.7. |
| L13 — card "Tarefas de hoje" sem itens devidos | Q205 | Card sempre presente com criação rápida; prioridade baixa quando nada vence. |
| L14 — builds antigos e kinds novos | Q206 | Sem protocolo novo: mantém `X-Ritmo-Protocol: m1.1` e o deploy da fatia sobe `app_compatibility.min_supported_version` (426 para builds antigos). |
| L15 — arrastar contra a ordenação fixa | Q207 | Arrastar só entre tarefas do mesmo grupo, prioridade e horário; fora disso recusa com háptico leve. |
| L16 — subconjunto RRULE e editor | Q208 | `BYDAY` só com `WEEKLY` e sem ordinais; `MONTHLY` só por `BYMONTHDAY` (ou dia da âncora); `WKST=MO` fixo; editor Diária / Semanal (dias) / Mensal (dia) + intervalo + fim (nunca, após N, até data). |
| L17 — "Tudo concluído hoje" | Q209 | Nenhuma aberta em Atrasadas e Hoje e ≥ 1 concluída hoje na data civil do perfil. Sem conclusão hoje e sem tarefas vale "Vazio total" ou a lista dos próximos grupos. |
