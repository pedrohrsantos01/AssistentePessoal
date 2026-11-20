# 10 — Aplicar decisões Q222–Q238 e corrigir série com duas ocorrências abertas

Status: ready-for-agent
Blocked by: 08-desfazer-com-sucessora-e-concorrencia.md

Origem: rodada 15 de [`lacunas.md`](../../fase1-fatias/lacunas.md) (G142–G145, G151–G158 = Q222–Q225, Q231–Q238), respondida por Pedro em 16/11/2026, e revisão da issue 08 em 20/11/2026.

## Critérios de aceite

Decisões (substituem as costuras de `pending-policy.ts` e os testes `todo`):

- Q222: âncora fora da regra → posição 1 é a primeira data ≥ âncora que casa com a regra; prazo da ocorrência aberta passa a ser essa data (TS, Java e fixtures compartilhadas; servidor e projeção offline).
- Q223: grupos Atrasadas, Hoje, Amanhã, Próximos 7 dias (hoje+2 … hoje+7), Mais tarde (> hoje+7), Sem data.
- Q224: mesma prioridade → com hora primeiro por instante; sem hora depois por `sort_order`.
- Q225: resultado da expressão sem separador de milhar (teste).
- Q231: busca com abertas primeiro, depois concluídas/canceladas/puladas; alfabética em cada bloco.
- Q232: resultado fora da lista e da aba de 30 dias abre só para leitura.
- Q233: filtro por etiqueta oculto enquanto há texto na busca.
- Q234: arrastar desligado com filtro ativo.
- Q235: reagendar em lote respeita o filtro ("reagendar estas N"); sem filtro, todas as atrasadas.
- Q236: tarefa na janela de desfazer de 5 s fora da busca, do arrastar e do lote.
- Q237: cancelar a ocorrência aberta de uma série gera a próxima (servidor e offline).
- Q238: "Pular esta" com desfazer de 5 s, janela local antes do enfileiramento (padrão Q98).

Correção (invariante do spec, não decisão nova):

- Sair de `done` por `task.patch` de status (`doing`/`canceled`) numa ocorrência com sucessora gerada segue a mesma regra do `task.uncomplete`: retira a sucessora intocada ou recusa com `successor_in_use`. Uma série nunca fica com duas ocorrências abertas (REQ-TAR-005, REQ-TAR-005b). Teste no servidor e na projeção.

Specs: spec/03 (e spec/06 se o contrato mudar) citando os Q.

## Verificação

`pnpm typecheck && pnpm lint && pnpm test` em /app; testes `Task*`, `RecurrenceTests` e `ModularityTests` na API. Check completo da API na integração da fatia.

## Resultado

20/11/2026, branch `fatia06-decisoes` (base `feat/fatia-06-tarefas`). Concluída, com um BLOQUEIO de interpretação abaixo.

Como cada critério foi verificado:

- Q222: o motor TS e o Java não têm mais `anchor_mismatch`. Seis casos novos em `rrule-fixtures.json` (âncora fora do BYDAY, BYMONTHDAY, fevereiro, INTERVAL=2, COUNT e UNTIL sem posição 1) mais um `next` rodam nos dois motores. Servidor: `TaskSeriesTests.anAnchorOutsideTheRuleMovesTheOpenOccurrenceToTheFirstMatchingDate` cobre a data e a hora local, via `task.create` e `series.split`. Offline: `task-series.test.ts` cobre a projeção, `task-series-journey.test.ts` a jornada e `task-recurrence.test.tsx` a tela.
- Q223 e Q224: `TASK_LIST_POLICY` em `present.ts` substitui `pending-policy.ts`. Os testes `todo` viraram os testes reais `Q223` e `Q224` em `tasks-present.test.ts`.
- Q225: três fixtures novas em `task-fixtures.json` (`12500`, `1234567,89`, `-666666,67`), executadas em TS e em Java.
- Q231: teste `Q231` em `tasks-search.test.ts`. O comportamento já existia desde a issue 05.
- Q232: teste de busca em `tasks-list.test.tsx`, onde o resultado antigo fica desabilitado. Já existia; só foi renomeado.
- Q233 e Q234: teste do filtro em `tasks-list.test.tsx`. O comportamento já existia; o teste foi renomeado.
- Q235: `rescheduleOverdue(taskIds?)` recebe o rótulo "Reagendar estas N para hoje". Coberto por um teste de componente novo.
- Q236: teste de componente novo em que uma tarefa na janela de exclusão fica fora da busca, do arrastar e do lote. "Pular esta" usa a mesma janela.
- Q237: o `task.patch` ganhou `timeContext`, `successorTaskId` e `successorSubtaskIds` opcionais (contrato e exemplo regenerados). Cobertura: `TaskSeriesTests.cancelingTheOpenOccurrence…` no servidor, o teste `Q237` de `task-series.test.ts` na projeção e o de `task-series-journey.test.ts` na jornada.
- Q238: a janela local de 5 s em `Journey.skipOccurrence` é coberta por `task-series-journey.test.ts`: desfazer não enfileira nada, e o fim da janela enfileira um único `task.skipOccurrence`.
- Correção (duas abertas): a regra `releaseSuccessor` vale tanto para `uncomplete` quanto para reabrir por patch, e a projeção aplica a mesma regra. Testes: `TaskSeriesTests.leavingDoneByPatchFollowsTheSuccessorRule` e o teste "leaving done by patch" da projeção. Para provar o vermelho, a correção foi desativada temporariamente: os dois testes de servidor e os dois da projeção falharam; com a correção, passaram.

Checks: app `typecheck` e `lint` limpos. `test:domain` deu 322 aprovados, 0 falhas, 1 ignorado (já existia) e 0 todo. `test:components` deu 79/79. API `Task*`, `RecurrenceTests` e `ModularityTests`: 54 testes, BUILD SUCCESSFUL. `validate.py` não rodou porque as ferramentas de `.scratch/contract-tools` são de outra plataforma. Os 115 exemplos foram validados com `jsonschema`, e `validation-result.json` foi atualizado à mão (115/68/47).

BLOQUEIO: correção, `done → canceled`
Ambiguidade: o critério manda `done → canceled` seguir a regra do `uncomplete` (retirar a sucessora ou recusar). Só que a ocorrência continua fechada, e Q237 diz que cancelar gera a próxima. Retirar a sucessora deixaria a série sem nenhuma ocorrência aberta. Recusar com `successor_in_use` impediria cancelar uma conclusão sem que houvesse risco de duas abertas.
Opções: (a) `done → canceled` mantém a sucessora (implementado); a regra vale só para reabrir (`done`/`canceled` → `todo`/`doing`). (b) aplicar a regra literal também a `done → canceled`.
Recomendo: (a), porque preserva o invariante e Q237. Mudar para (b) é trocar uma condição em `Tasks.patch` e em `projectTasks`.

Suposições explícitas: reabrir uma ocorrência `canceled` também segue a regra, já que Q237 gera a sucessora. Sem `timeContext`, o servidor usa o fuso do perfil. Uma regra sem posição 1 continua `validation_failed`.
