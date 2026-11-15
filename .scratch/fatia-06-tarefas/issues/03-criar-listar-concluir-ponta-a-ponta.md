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
