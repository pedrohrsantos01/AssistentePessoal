# 11 — Corrigir achados da revisão Spec da fatia 6

Status: ready-for-agent
Blocked by: none (critério 1 aguarda Q161 de Pedro)

Origem: revisão em dois eixos (`code-review`, Standards + Spec) de `feat/fatia-06-tarefas` contra `main`, em 20/11/2026. Invariante violada: REQ-TAR-005 ("no máximo uma ocorrência aberta por série") e REQ-TAR-005b; divergência entre projeção offline e servidor (spec/06).

## Critérios de aceite

Cada item nasce com **teste vermelho primeiro** (TDD), no servidor e na projeção, e só depois a correção.

1. **[aguarda Q161]** Concluir uma ocorrência `canceled` cuja sucessora já existe não gera nova sucessora; série continua com uma aberta. Proposta Q161: marca `done` com XP normal sem gerar sucessora.
2. Desfazer a conclusão da anterior depois de "esta e as próximas" (`series.split`) localiza a sucessora movida para a série nova e aplica REQ-TAR-005b (retira se intocada; recusa `successor_in_use` se usada), no servidor (`releaseSuccessor`) e no app (`laterOccurrence`).
3. Projeção offline usa a âncora de 24 h da conclusão que gerou a concessão (Q196), não o `completedAt` de uma reconclusão; mesmo resultado do servidor após desfazer/refazer.
4. Sucessora excluída: projeção e servidor convergem para o mesmo resultado do desfazer da anterior (o servidor hoje recusa `successor_in_use`; alinhar a projeção a essa regra, com teste).
5. Constante única para o limite de notas (5.000) no domínio, usada pela tela de edição (revisão Standards).
6. Reverter a regeneração não pedida de `contracts/pwa-m1` (PWA pausada, Q80), salvo se o build do contrato exigir; nesse caso justificar no commit.

Fora do escopo (registrado, sem refatorar agora — mudança cirúrgica): escrita de `Tasks` em `sync_deleted_ids`, duplicação `Choice`/`Chip`, parâmetros agrupáveis em `Series`, tokens `habit*` nas etiquetas, `Series.successor` longo.

## Verificação

`pnpm typecheck && pnpm lint && pnpm test` em /app; `Task*`, `RecurrenceTests`, `ModularityTests` na API; validação do contrato.

## Resultado

Concluída: não.
