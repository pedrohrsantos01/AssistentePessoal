# 01 · Conectar e desconectar o Google

Status: ready-for-agent
Blocked by: none

Origem: REQ-AGD-001, 001a, 001b, 002, 005a; Q140, Q142, Q181, Q334, Q335.

## Escopo

Migration V26 com as três tabelas da Agenda (spec/00 §13), RLS e teste de vazamento. Conexão OAuth server-side contra o Google simulado: `/api/v1/agenda/google/connect` com `state` assinado e vinculado à sessão, callback que troca o código, cifra o refresh token (AES-256-GCM, `RITMO_CALENDAR_TOKEN_KEY`, prefixo de key id) e volta ao app por `ritmo://agenda/connected`. Pull `calendarAccount` sem segredos. Em Ajustes, "Agenda Google" com conectar, estado (e-mail exibido) e "Desconectar", que revoga o token e apaga calendários e eventos no servidor e no aparelho. Uma conta Google por conta do Ritmo.

## Critérios de aceite

- `state` inválido, expirado ou de outra sessão é recusado sem efeito.
- O refresh token nunca sai do servidor nem aparece em log; a cifragem tem teste de rotação de chave.
- Desconectar remove os dados da Agenda dos dois lados, e reconectar recomeça do zero.
- Isolamento entre contas: A não vê a conexão de B (REST, pull e RLS).
- Checks: `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check`.
