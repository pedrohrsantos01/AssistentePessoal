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

Concluída: não.
