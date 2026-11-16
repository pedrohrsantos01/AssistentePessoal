# 05 — Busca, expressão no título, reordenação e reagendamento em lote

Status: ready-for-agent
Blocked by: .scratch/fatia-06-tarefas/issues/03-criar-listar-concluir-ponta-a-ponta.md

## Problema e resultado

A lista precisa escalar para milhares de tarefas: busca local rápida com acento, resultado da expressão ao lado do título, reordenação por arrastar e a ação "reagendar todas para hoje" com muitas atrasadas.

## Escopo

- Índice local de busca (Q204 (15/11/2026)): todas as tarefas não excluídas, inclusive concluídas, canceladas, puladas e subtarefas exibidas com o pai; tabela local de texto normalizado (FTS5 se suportado) registrada em spec/00 §13.7, com migração Drizzle própria. Campo de busca no topo da lista.
- Exibição do resultado de `expression.ts` ao lado do título na lista, no card e na edição; texto original intacto (REQ-TAR-008a), com extensão e formato de Q200 (15/11/2026).
- Arrastar para reordenar com Gesture Handler/Reanimated, persistindo `sort_order` por `task.patch`. Arrastar só entre tarefas do mesmo grupo, prioridade e horário; fora disso recusa com háptico leve (Q207 (15/11/2026)).
- Lista virtualizada (`FlatList`/`SectionList`) e estado "Muitas atrasadas (> 20)" com "reagendar todas para hoje" em um único `enqueueBatch` (uma transação local, N operações `task.patch`). Destino (Q199 (15/11/2026)): só data → hoje; com hora → mesmo horário hoje; em ocorrência recorrente = "só esta" + intervenção (limpa `generated_untouched`).

## Aceite

- REQ-TAR-009: busca em título e notas ≤ 200 ms com 5.000 tarefas no SQLite local (teste de desempenho no padrão `performance-*.test.ts`); edge case 8 ("reuniao" → "reunião").
- REQ-TAR-008a: `comprar tinta =3*89,90` mostra 269,70; expressão inválida mostra só o texto, sem erro; nenhum `eval`/`Function` no bundle (lint/grep no teste).
- REQ-TAR-003: arrastar persiste `sort_order`, sobrevive a reinício e converge no segundo cliente.
- Edge case 6: 500 atrasadas renderizam virtualizadas sem travar; lote reagenda todas offline numa transação e sincroniza; falha de armazenamento não mostra sucesso (spec/13 §3).
- Componentes com `accessibilityLabel` no campo de busca, alça de arrasto (alternativa acessível sem gesto: mover acima/abaixo) e ação em lote.

## Arquivos prováveis

`app/src/features/tasks/{list.tsx,search.ts,reorder.tsx,batch.tsx}`, `app/src/core/db/account-store.ts` (consulta de busca e lote), `app/drizzle/0002_task_search.sql`, `app/src/i18n/pt-BR.ts`, `app/test/tasks-search-performance.test.ts`, `app/test/components/tasks-list.test.tsx`, `specs/00-modelo-de-dados.md` §13.7.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test
cd api && ./gradlew check
```

## Comments

Sem mudança de API prevista (usa `task.patch` da 04). Se a 04 ainda não tiver mergeado `task.patch` no servidor, testar o lote só no app e completar a convergência após o rebase.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Continua `ready-for-agent`.

## Resultado

16/11/2026, branch `fatia06-issue05` (base `feat/fatia-06-tarefas`), commits `929149d` (núcleo local + domínio) e `9baf357` (telas).

Entregue:

- **Índice de busca (Q204).** Migration Drizzle `0002_task_search.sql`: `task_search_documents` + tabela FTS5 `task_search` com tokenizer `trigram`, de conteúdo externo, mantida por gatilhos. O `expo-sqlite` 57 compila com `SQLITE_ENABLE_FTS5`. O `AccountStore` atualiza o índice na mesma transação da projeção e só renormaliza tarefas cujo conteúdo mudou. A busca cobre título, notas e nomes de etiquetas de toda tarefa não excluída. Subtarefas aparecem sob o pai. Consultas com menos de 3 pontos de código usam `LIKE` sobre o mesmo texto normalizado. spec/00 §13.7 foi atualizado.
- **Expressão (REQ-TAR-008a).** `TaskTitle` mostra `= 269,70` ao lado do título intacto, na lista, no card e no rótulo acessível. A issue 04 pode reutilizá-lo na edição. O ESLint passou a recusar `no-eval`, `no-implied-eval` e `no-new-func`, e um teste varre `src/`.
- **Ordem manual (Q207).** `domain/reorder.ts` recusa movimentos fora do slot de mesma prioridade e mesmo instante (ou ambos sem hora). Q144 não afeta quais tarefas compartilham um slot. A alça usa Gesture Handler e Reanimated e tem ações acessíveis "Mover para cima/baixo". A recusa vibra por 12 ms com o `Vibration` do RN: não foi adicionada nenhuma dependência de haptics. As posições são persistidas por `task.patch {sortOrder}` num `enqueueBatch`.
- **Lote (Q199).** `domain/reschedule.ts`: data → hoje; hora → mesmo horário local hoje, inclusive em DST. Gera um `enqueueBatch` com N `task.patch`. O `enqueueBatch` agora reconstrói a projeção uma única vez. `applyTaskPatch` local limpa `generated_untouched`.
- **Lista.** `SectionList` virtualizada.

Verificação: `typecheck` e `lint` limpos. `test:domain`: 284 testes, 281 passam, 0 falham, 1 ignorado e 2 todo. `test:components`: 66/66. Desempenho com 5.000 tarefas: a pior consulta levou 54 ms (limite de 200 ms) e a atualização incremental, 180 ms. Lote de 500 atrasadas: cerca de 0,7 s. A API não mudou, então o gradle não foi rodado.

Pendente / para o revisor:

- A convergência do `sort_order` e do lote no segundo cliente depende do `task.patch` no servidor (issue 04). O teste foi feito só no app.
- A ordem dos resultados de busca é uma escolha de apresentação: abertas primeiro, depois por título. Tocar num resultado só alterna `todo`↔`done` se a tarefa estiver na lista ou na aba de 30 dias. Nos outros casos, o resultado fica somente leitura.
- O arrasto não foi verificado no emulador (fica para a issue 09).
