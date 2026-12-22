Status: ready-for-agent
Blocked by: none

# 01 — Contrato do assistente (texto)

Acrescentar ao `contracts/primeiro-marco/build_contract.py` (regenerar `openapi.json`/`examples.json`) e ao spec/13:

- `GET /api/v1/ai/status`: provedor efetivo (id, rótulo, país), consentimento gravado (`aiConsentAt`, `aiConsentProvider`), quota do dia (limite, usado; nulo com chave própria) e se o assistente está disponível.
- `PUT /api/v1/me/consents` (Q185): registro/revogação do consentimento de IA, com o horário e o provedor efetivo gravados pelo servidor. A parte de analytics fica para a fatia Telemetria, mas o formato deve permitir acrescentá-la.
- `POST /api/v1/ai/interpret` com `Idempotency-Key` = id do pedido gerado no cliente (spec/05 §10 item 9).
  - Entrada: id, texto (até 2000), `inputMode` (`text` | `voice`), contexto mínimo (REQ-IA-012: tela ativa, instante, fuso e início do dia, hábitos ativos com id/título/tipo/unidade, até 20 tarefas com id/título/prazo).
  - Saída: lista ordenada de propostas, cada uma com id derivado (id do pedido + índice), tool e argumentos tipados por tool, e se exige confirmação (REQ-IA-003); **ou** `clarify` (G277), com texto, motivo (`ambiguous` | `out_of_scope` | `unsupported`) e candidatos `{label, proposal?}`.
  - Também traz uso e latência.
- Esquemas dos argumentos das 7 tools da v1 (`create_task`, `complete_task`, `update_task`, `log_habit`, `create_habit`, `query_data`, `delete_entity`), espelhando os payloads de sync existentes (G278): prazo só com data, hábito negativo, quantitativo e frequência. `query_data` segue REQ-IA-002c.
- Erros tipados de `/interpret`: `ai_consent_required`, `ai_quota_exceeded`, `ai_unavailable`, `ai_timeout`, `ai_invalid_output`, `rate_limited`.
- Comando de sync `assistantAction.report` (REQ-IA-004a, G275): id da proposta, desfecho (`confirmed` | `executed` | `rejected` | `reverted` | `failed`), entidade afetada, erro curto e `tapToSavedMs`.
- `AccountProfile` ganha `aiConsentAt` e `aiConsentProvider` (spec/00 §12.2).

Aceite: o gerador roda; os paths antigos ficam idênticos; fixtures válidas e inválidas para cada esquema novo.

## Resultado

Concluída: sim (20/12/2026). Contrato em `contracts/primeiro-marco/build_contract.py` (141 esquemas, 21 rotas, 365 exemplos) e descrição em spec/13 §24.

- Rotas: `GET /ai/status` (`AiStatus`), `PUT /me/consents` (`ConsentsRequest` → `ConsentsResponse`, `409 ai_provider_changed` quando o provedor mostrado não é mais o efetivo) e `POST /ai/interpret` (`AiInterpretRequest` → `AiInterpretResponse`, com `Idempotency-Key`).
- Tools: `AiProposal` é uma união discriminada por `tool` com 7 esquemas de argumentos estritos. `create_habit` e `delete_entity` exigem `requiresConfirmation: true`. `create_event` não existe no contrato.
- Id de proposta: o `Idempotency-Key` com os dois últimos dígitos hexadecimais trocados pelo índice (0–14). Os candidatos de `clarify` continuam a numeração depois das propostas.
- `clarify` pode vir junto com as propostas (spec/05 §10, item 6a), mas as duas partes nunca vêm vazias juntas.
- `assistantAction.report` entrou na união `Command`. `AccountProfile` ganhou `aiConsentAt`/`aiConsentProvider` opcionais. `ChangeEnvelope` ganhou a variante de perfil sem recibo para `PUT /me/consents`. `ApiError` ganhou os códigos `ai_*`.
- Paths e esquemas antigos ficaram idênticos, exceto `Command`, `AccountProfile`, `ChangeEnvelope` e `ApiError`. Isso foi conferido por diff em Python.
- App: `AiStatus`, `ConsentsResponse` e `AiInterpretResponse` entraram em `generate-contracts.mjs`. `pnpm typecheck && pnpm lint && pnpm test` passou. API sem mudança em Java. `TasksIsolationTests`, `AccountPrivacyTests` e `TasksRuntimeTests` passaram.
- Para a issue 02: V34 precisa do status `failed` e da coluna do `tapToSavedMs` em `assistant_actions`, com spec/00 atualizado. Também precisa emitir os campos de consentimento no perfil, publicar o envelope de perfil e tratar `assistantAction.report`, que hoje o servidor só valida na forma.
- Para a issue 03: os validadores do app removem `additionalProperties`. Campo extra numa proposta é ignorado no app, e o servidor continua estrito.
