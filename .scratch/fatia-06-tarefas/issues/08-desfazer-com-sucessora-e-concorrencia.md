# 08 — Desfazer conclusão com sucessora existente e concorrência (REQ-TAR-005b)

Status: ready-for-agent
Blocked by: .scratch/fatia-06-tarefas/issues/07-series-recorrentes-ponta-a-ponta.md

## Problema e resultado

Desfazer a conclusão de uma ocorrência recorrente só é aceito se a sucessora continua intocada no servidor; caso contrário, é recusado com explicação, sem apagar trabalho posterior nem reverter XP. A corrida entre aparelhos precisa convergir.

## Escopo

- **API** `task.uncomplete` em ocorrência com sucessora: se `generated_untouched` ainda é `true` no servidor, retira a sucessora (grava `tasks.withdrawn_at`, sem `sync_deleted_ids`; refazer restaura a mesma linha/ID/posição, Q195 (15/11/2026)) e reabre a anterior na mesma transação; XP segue REQ-TAR-004 (< 24 h reverte, > 24 h preserva). Senão, rejeição definitiva recuperável com código novo no contrato (nome fixado aqui) e nenhum efeito.
- Refazer a conclusão após retirada: não duplica a posição; restaura a concessão original quando houve reversão, sem novo consumo (REQ-GAM-003a).
- **App**: projeção offline do desfazer (retira a sucessora local se intocada localmente); pré-verificação local mostra a explicação quando a sucessora já foi usada no aparelho; rejeição tardia do servidor incorporada pela interface de resultados existente (REQ-SYN-017), sem aparentar aceite.

## Aceite

- Edge case 13: sucessora editada, concluída ou com qualquer `task.patch` → desfazer recusado com mensagem; trabalho posterior e XP da anterior preservados.
- Sucessora intocada → retirada, anterior reaberta; a série continua com no máximo uma aberta.
- Geração, sync e reagendamento automático não limpam a marca; ação do usuário limpa (Q102).
- **Teste de concorrência** (API, Postgres real, duas threads/requests): A desfaz a anterior enquanto B edita / conclui a sucessora; as duas ordens de chegada; estado final e XP coerentes em cada ordem; recibos e replay estáveis; nenhuma posição duplicada.
- Integração app (dois repositórios contra a API real): o aparelho cujo desfazer foi recusado mostra a rejeição recuperável e incorpora o estado canônico (tarefa, série e XP).
- Repetir envio do `task.uncomplete` ou do refazer não altera o resultado.

## Arquivos prováveis

`contracts/primeiro-marco/{build_contract.py,openapi.json}`, `app/src/core/sync/{protocol.ts,generated/*}`, `api/src/main/resources/db/migration/V8__task_series_template.sql` (coluna `withdrawn_at`, compartilhada com a 07), `api/src/main/java/dev/ritmo/{tasks/Tasks.java,gamification/Gamification.java}`, `api/src/test/java/dev/ritmo/TaskUndoConcurrencyTests.java`, `app/src/core/db/account-store.ts`, `app/src/features/tasks/domain/project.ts`, `app/src/features/journey/sync-state.tsx` (rótulo da operação), `app/src/i18n/pt-BR.ts`, `app/test/integration/task-undo.test.ts`.

## Verificação

```bash
cd app && pnpm contracts:generate && pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e
cd api && ./gradlew check
```

## Comments

Sequencial depois da 07: mesmos arquivos de série e conclusão.

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Sucessora retirada por `withdrawn_at` (Q195 (15/11/2026)); janela de XP ancorada na concessão (Q196 (15/11/2026)). Passa a `ready-for-agent`.
