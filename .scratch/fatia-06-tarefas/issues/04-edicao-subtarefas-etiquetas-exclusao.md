# 04 — Edição dedicada, exclusão com desfazer, subtarefas e etiquetas

Status: ready-for-agent
Blocked by: .scratch/fatia-06-tarefas/issues/03-criar-listar-concluir-ponta-a-ponta.md

## Problema e resultado

Completar a gestão de uma tarefa não recorrente: editar todos os campos da fatia 6, excluir com confirmação e desfazer local de 5 s, organizar com subtarefas de um nível e etiquetas, com LWW por campo e exclusão vencendo.

## Escopo

- **API**: `task.patch` (título, notas, status `todo/doing/done/canceled`, prioridade, `dueDate`/`dueAt` com validação conjunta, `tagIds`, `reminderEnabled`, `sortOrder`), `task.create` com `parentId`, `task.delete` com cascata de subtarefas (Q178) e reversão de XP até 24 h de `completedAt` (Q95), `tag.create/patch/delete` (remove dos conjuntos na mesma transação). Tombstones `task`/`tag` em `sync_deleted_ids`; recurso excluído → `resource_inaccessible`; recriar ID excluído → `id_content_conflict` (spec/13 §18). `canceled` de tarefa concluída reverte XP até 24 h e nunca concede.
- **App**: tela `taskEdit` com campos título (contador 500), notas, status, prioridade, prazo (data + hora opcional), etiquetas, subtarefas; **sem** toggle de lembrete (fatia 8; `reminderEnabled` preservado). Confirmação ao sair com alterações; exclusão com confirmação ("e N subtarefas", Q178) e desfazer 5 s **sem enfileirar** (Q98); gestão de etiquetas (criar, renomear, cor, excluir) e filtro por uma etiqueta na lista; progresso "2/5" no pai.
- Diálogo de conclusão do pai com subtarefas abertas (REQ-TAR-004). Opções "Concluir todas" / "Só a tarefa" / "Cancelar"; desmarcar o pai não reabre subtarefas; concluir todas as subtarefas não conclui o pai (Q203 (15/11/2026)).
- Limites aplicados na V7 (Q201 (15/11/2026)): notas ≤ 5.000; etiqueta 1–40, única entre ativas por `title_key`, cor por `colorToken`; ≤ 20 etiquetas por tarefa; ≤ 50 subtarefas por pai. `canceled` sai da lista principal e aparece em Concluídas com rótulo "Cancelada" por 30 dias (Q202 (15/11/2026)).

## Aceite

- REQ-TAR-002: `doing`/`canceled` só na edição; troca rápida continua só `todo`↔`done` (Q97).
- Edge case 14 / Q98: excluir e desfazer em 5 s não cria linha em `sync_mutations`; fechar o app dentro da janela não envia nada; após 5 s, uma operação `task.delete`.
- Q178: excluir pai exclui subtarefas na mesma revisão; desfazer local restaura todas.
- Q95: excluir/cancelar concluída < 24 h reverte XP; > 24 h preserva (relógio controlado).
- REQ-TAR-007 / REQ-GAM-005: subtarefa sem prazo, sem XP, um nível (API e contrato rejeitam neto e prazo).
- REQ-TAR-008: excluir etiqueta nunca exclui tarefas; etiqueta excluída sai do conjunto mesmo com patch concorrente que a acrescente (spec/06 §8.3).
- Edge case 9: título no aparelho A e prazo no B convergem com os dois; mesmo campo → última aceita pelo servidor; retry não é nova edição.
- Edge case 10: exclusão em A e edição em B → exclusão vence em qualquer ordem; pendência de B vira rejeição recuperável visível.
- **Vazamento**: B não edita, exclui, cria subtarefa sob pai de A, nem usa etiqueta de A em `tagIds` (FK composta + `resource_inaccessible`).
- Componentes: confirmação de saída, de exclusão, desfazer, diálogo do pai, gestão de etiquetas, estados de erro; `accessibilityLabel` em todo controle.

## Arquivos prováveis

`api/src/main/java/dev/ritmo/{tasks/Tasks.java,gamification/Gamification.java}`, `api/src/test/java/dev/ritmo/TasksEditingTests.java`, `app/src/core/db/account-store.ts`, `app/src/features/tasks/{edit.tsx,tags.tsx,subtasks.tsx,domain/project.ts}`, `app/src/features/journey/navigation.ts`, `app/src/i18n/pt-BR.ts`, `app/test/components/task-edit.test.tsx`, `app/test/integration/tasks-conflicts.test.ts`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e
cd api && ./gradlew check
```

## Comments

Paralela a 05 em worktree separado. Esta issue é dona da tela de edição; 05 rebaseia `pt-BR.ts`/`navigation.ts` sobre ela antes do merge.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Continua `ready-for-agent`.
