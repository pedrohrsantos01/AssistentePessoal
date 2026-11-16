# 03 — Criar, listar e concluir tarefa ponta a ponta com XP

Status: ready-for-agent
Blocked by: .scratch/fatia-06-tarefas/issues/01-contrato-migrations-fundacao.md, .scratch/fatia-06-tarefas/issues/02-dominio-puro-de-tarefas.md

## Problema e resultado

Primeira fatia vertical: criar tarefa offline em ≤ 2 toques desde o Briefing, vê-la agrupada, concluir/desfazer com XP do módulo `tasks`, sincronizar e convergir num segundo cliente.

## Escopo

- **API** `Tasks.execute`: `task.create` (tarefa raiz; subtarefa fica para 04), `task.complete`, `task.uncomplete`; recusa `createdAt`/`completedAt` no futuro (Q96); `dayKey` validado como em hábitos (≤ 1 dia à frente, via `LogicalDay`); `sync_deleted_ids` consultado antes de criar. Publica `TaskCompletionChanged`.
- **Gamification** `onTaskCompletionChanged` no mesmo contexto transacional: decisão por origem (`task_completion`, `source_id = task.id`), teto 150 de `tasks`, custo 2× < 10 s, reversão até 24 h, restauração sem novo consumo, `limit_reached` preservado (REQ-GAM-001/002/002a/003/003a/006).
- **Sync**: despacho e projeções `task`; recibo, feed e revisão únicos por comando.
- **App**: `AccountStore` enfileira e projeta (`features/tasks/domain/project.ts`); superfície `tasks` com grupos, aba `tasksDone` (30 dias), troca rápida `todo`↔`done` (Q97), indicador `doing`; card "Tarefas de hoje" no Briefing (spec/08, até 5 itens, concluíveis no card, REQ-BRF-005/005a) com criação rápida; timer da meia-noite civil; estados §2: skeleton de 3 linhas, vazio total ("criar primeira tarefa"), tudo concluído hoje (nenhuma aberta em Atrasadas e Hoje e ≥ 1 concluída hoje na data civil do perfil, Q209 (15/11/2026)), erro. Textos em `pt-BR.ts`.
- XP projetado offline a partir do domínio puro; total válido reconciliado pelo servidor (ADR-015).

## Aceite

- REQ-TAR-001: do Briefing, 1º toque foca o campo, 2º salva; só título obrigatório; sem prazo → "Sem data"; funciona em modo avião e sobrevive a reinício. Card sempre presente com criação rápida, prioridade baixa quando nada vence (Q205 (15/11/2026)).
- REQ-TAR-003: grupos na ordem definida, Atrasadas primeiro sem cor de alarme (token neutro/atenção de spec/11); concluídas saem da lista e aparecem na aba; grupos mudam à meia-noite civil com o app aberto, sem esperar a virada lógica.
- REQ-TAR-004: concluir gera `xp_event task_completion`; desmarcar < 24 h reverte; > 24 h preserva (relógio controlado); refazer após reversão restaura valor/dia sem consumir teto; refazer sem reversão não acrescenta; teto 150 atinge `limit_reached` com aviso discreto; edge case 5 ponta a ponta.
- Replay de lote/operação não duplica tarefa nem XP; dois clientes concluindo a mesma tarefa → uma concessão (REQ-GAM-001).
- Falha obrigatória de XP desfaz tarefa, recibo e feed.
- **Teste de vazamento**: B não lê, conclui nem desfaz tarefa de A (`resource_inaccessible`); pull/snapshot de B sem tarefas de A.
- Medir `Sync.process` com 5.000 tarefas na conta; se o ack degradar, filtrar projeções por revisão sem mudar o contrato.
- Componentes: estados de §2, contador de título, `accessibilityLabel`, alvo ≥ 44 pt.

## Arquivos prováveis

`api/src/main/java/dev/ritmo/{tasks/Tasks.java,tasks/TaskCompletionChanged.java,gamification/Gamification.java,sync/Sync.java}`, `api/src/test/java/dev/ritmo/TasksRuntimeTests.java`, `app/src/core/db/account-store.ts`, `app/src/features/tasks/{domain/project.ts,list.tsx,done.tsx,briefing-card.tsx}`, `app/src/features/briefing/providers.tsx`, `app/src/features/journey/{navigation.ts,screens.tsx}`, `app/src/i18n/pt-BR.ts`, `app/test/tasks-store.test.ts`, `app/test/integration/tasks-sync.test.ts`, `app/test/components/tasks.test.tsx`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e
cd api && ./gradlew check
```

## Comments

Um agente só: toca quase todos os arquivos-gargalo.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Continua `ready-for-agent`.

## Resultado

16/11/2026, branch `fatia06-issue03` (base `feat/fatia-06-tarefas`).

O que foi entregue:

- **API.** `Tasks.execute` aceita `task.create` (só tarefa raiz), `task.complete` e `task.uncomplete`. `createdAt`/`completedAt` no futuro são recusados com `day_invalid` (Q96). O `dayKey` precisa ser o dia lógico de `completedAt` e ficar no máximo 1 dia à frente do dia do perfil. `sync_deleted_ids` e um ID já usado resultam em `id_content_conflict`. O evento síncrono é `TaskCompletionChanged`.
- **Gamificação.** `Gamification.onTaskCompletionChanged` decide no mesmo contexto transacional do comando, usando o `TaskXp` puro pela named interface `tasks.domain`.
- **Migration nova `V7_1__task_xp_anchor.sql`.** Cria a coluna `xp_events.anchor_at`, a âncora de 24 h de Q196. Foi numerada 7.1 para que V8 continue livre para as issues 07/08. spec/00 foi atualizada.
- **Sync.** O ack filtra as projeções de tarefas por revisão, em SQL, e só quando o comando é de tarefa. Com 5.000 tarefas, o ack levou 21 ms.
- **App.** Domínio puro em `project.ts` (projeção + XP offline) e `present.ts` (grupos civis, aba de 30 dias, Q209, card com até 5 itens). O `AccountStore` monta a apresentação de tarefas e liga as dependências por `taskId`. A `Journey` ganhou `createTask`/`toggleTask` e o timer da meia-noite civil. Telas: `features/tasks/{rows,briefing-card,list,done}.tsx`, aba Tarefas, card "Tarefas de hoje" (prioridade 100 quando há tarefa devida, 10 quando não há).

Verificação:

- API: `TasksRuntimeTests` (7), `TasksIsolationTests` (4), `TasksMigrationTests`, `ModularityTests`, `RuntimeTests`, `SyncRetentionTests`, `RetentionLifecycleTests` e `RestoreTests` passaram.
- App: `typecheck` e `lint` limpos. `test:domain`: 268 passam, 0 falham, 1 ignorado, 2 todo. `test:components`: 59/59.
- `test/integration/tasks-sync.test.ts` foi escrito mas **não executado**: depende de uma API rodando, e não foi permitido subir servidor.

BLOQUEIO: REQ-TAR-003 / Q143 — faixa de "Próximos 7 dias"
Ambiguidade: a spec não define o limite nem se existe o grupo "Mais tarde".
Opções: (a) hoje+2…hoje+7, com "Mais tarde" depois; (b) tudo depois de amanhã em "Próximos 7 dias".
Recomendo: (a), porque nenhuma tarefa some e o rótulo continua literal. Valor provisório isolado em `domain/pending-policy.ts`, com teste `todo`.

BLOQUEIO: REQ-TAR-003 / Q144 — tarefas com hora × sem hora na mesma prioridade
Opções: (a) com hora primeiro; (b) sem hora primeiro.
Recomendo: (a). Valor provisório `timedFirst` no mesmo arquivo, com teste `todo`.

Escolhas para o revisor (registradas em spec/06 §8.2.1):

- O fim da janela de 24 h é o `occurredAt` do `task.uncomplete`.
- Concluir de novo preserva o primeiro `completedAt`.
- O código de erro para instante futuro é `day_invalid`.
