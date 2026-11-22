# Fatia 6 — Tarefas: fechamento (21/11/2026)

Branch `feat/fatia-06-tarefas`, integrada em `main` após aprovação de Pedro. Plano e issues: [.scratch/fatia-06-tarefas](../../.scratch/fatia-06-tarefas/spec.md). Decisões: Q193–Q245 e Q263–Q274 em [lacunas.md](../../.scratch/fase1-fatias/lacunas.md).

## Entregue

- Tarefas ponta a ponta (REQ-TAR-001 a 009, REQ-BRF-005): criar, listar em grupos, concluir com XP, editar, subtarefas, etiquetas, exclusão com desfazer, busca local, expressão, arrastar, reagendar em lote e séries recorrentes (RRULE restrita, Q208) com sucessora, pular, dividir, encerrar e desfazer com sucessora (REQ-TAR-005b).
- API: migrations V7–V9, RLS com policy `account_isolation` nas tabelas novas, teste de vazamento do módulo (`TasksIsolationTests`, mais escrita cruzada e `task.uncomplete` de outra conta).
- Folga de relógio do aparelho (Q263–Q265, Q272, Q273): instantes até 5 min à frente aceitos e gravados como `min(cliente, aceite)`; dia civil pelo instante do aparelho. Tombstone de tarefa leva `seriesId`/`seriesPosition` (Q271).

## Evidências

- Jornada Android visível (issue 09): 13ª rodada `pass 1 / fail 0`; 35 telas e `native-targets.json` (22 alvos ≥ 44 pt) em [evidencias/2026-11-21/tarefas-android](../design/evidencias/2026-11-21/tarefas-android); telas aprovadas por Pedro em 21/11/2026. TalkBack não exercitado nesta fatia.
- Revisão independente (Standards + Spec): nada bloqueante; achados corrigidos na issue 12.
- Testes de operação da API corrigidos para host Linux (`d6edabb`): dono/modo das cópias de fixtures nos contêineres.
- Varredura de dependências (21/11/2026): Spring Boot 4.1.3 (Tomcat 11.0.27, Jackson 3.1.8), Bouncy Castle 1.87, `ajv` 8.18.0 e overrides pnpm; `pnpm audit` de 36 para 2 achados, ambos o risco aceito Q274. `expo export --platform android` gerou o bundle; a jornada visual rodou antes da troca de versões.

## Checks finais

- API `./gradlew check --rerun-tasks` duas vezes seguidas, máquina calma: 178 testes, 0 falhas, 12 ignorados (opt-in nativos).
- App `pnpm typecheck && pnpm lint && pnpm test`: 334/335 domínio (1 opt-in ignorado), 79/79 componentes.

## Pendências conhecidas

- Testes da API sensíveis a carga alta da máquina (retenção do feed, agendamento, receptor) falharam só sob carga de outras sessões; sem reprodução com máquina calma.
- `scripts/verify-android-journey.ps1` exige toolchain Windows; a jornada desta fatia rodou com runner equivalente no WSL (registrado na issue 09).
