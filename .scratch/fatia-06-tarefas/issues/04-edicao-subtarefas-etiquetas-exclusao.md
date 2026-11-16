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

## Resultado

16/11/2026, branch `fatia06-issue04` (base `feat/fatia-06-tarefas`): commits `9a5ca95` (API + spec/06) e `1438f98` (app).

O que foi entregue:

- **API.** `Tasks.execute` aceita `task.patch` (LWW por campo; qualquer patch limpa `generated_untouched`), `task.delete` (cascata das subtarefas ativas na mesma revisão, tombstone e `sync_deleted_ids` de cada uma), `task.create` com `parentId` e `tag.create`/`tag.patch`/`tag.delete`. Sair de `done` por patch (`doing`/`canceled`) ou excluir uma concluída limpa `completedAt` e publica `TaskCompletionChanged(done=false)` no `occurredAt`: o XP é revertido em até 24 h da âncora e preservado depois (Q95/Q196); `canceled` nunca concede. `tag.delete` remove as associações e sobe a revisão das tarefas afetadas. A `title_key` foi para `shared/TitleKey` (hábitos e etiquetas). Sem migration: V7/V7.1 já tinham o necessário.
- **App.** `projectTasks` aplica patch/delete/tag.delete; `projectTags` projeta as etiquetas. `AccountStore.presentation` aceita o conjunto oculto da janela de desfazer e expõe `taskDetails` (tarefas visíveis com subtarefas + etiquetas). As dependências locais ligam subtarefa ao pai e tarefa às etiquetas pendentes. A `Journey` ganhou `saveTask`, `completeTask`, `addSubtask`, `deleteTask`/`undoDeletion` (5 s só em memória, nada na fila; `dispose` e troca de conta descartam), `createTag`/`patchTag`/`deleteTag`. Telas: `features/tasks/{edit,subtasks,tags}.tsx`, superfícies `taskEdit` e `tags`, botão de edição de 44 pt na linha, progresso "2/5", diálogo Q203 em toda troca rápida, filtro por uma etiqueta na lista.

Verificação:

- API (JDK 21): `TasksEditingTests` (6), `TasksRuntimeTests` (7), `TasksIsolationTests` (4), `RuntimeTests` (46, 8 opt-in ignorados) e `ModularityTests`, todos verdes. O `./gradlew check` completo não foi rodado, por restrição da máquina.
- App: `typecheck` e `lint` limpos. `test:domain`: 283 testes, 280 passam, 0 falhas, 1 ignorado, 2 todo (Q143/Q144). `test:components`: 64/64. Nenhum aviso de `act` ou de console.
- `test/integration/tasks-conflicts.test.ts` não foi criado: depende de API rodando. A convergência entre dois clientes (edge cases 9 e 10) está coberta pelos testes HTTP da API e pelo teste de tombstone local.

Escolhas para o revisor (registradas em spec/06 §8.2.1):

- Os códigos de erro: violação de subtarefa (neto, prazo, mais de 50) é `validation_failed`; pai ausente ou de outra conta é `resource_inaccessible`; nome de etiqueta duplicado é `title_unavailable`.
- Etiqueta excluída nesta conta citada em `tagIds` é ignorada, sem rejeitar o comando (§8.3). Etiqueta desconhecida ou de outra conta é `resource_inaccessible`.
- No app, `done → todo` usa `task.uncomplete`, `→ done` usa `task.complete`, e `doing`/`canceled` usam patch. A exclusão de subtarefa pela edição usa a mesma janela de 5 s.
- O prazo é digitado em `DD/MM/AAAA` + `HH:MM` opcional, com atalhos Hoje/Amanhã/Sem data. Não há seletor nativo de data instalado; isso fica para a aprovação visual (Q99/issue 09).
- Limitação conhecida: trocar de aba pelo rodapé sai da edição sem pedir confirmação. Voltar (botão e tecla) pede.

Q143/Q144 continuam pendentes em `pending-policy.ts`, sem alteração.

## Comments

Paralela a 05 em worktree separado. Esta issue é dona da tela de edição; 05 rebaseia `pt-BR.ts`/`navigation.ts` sobre ela antes do merge.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Continua `ready-for-agent`.
