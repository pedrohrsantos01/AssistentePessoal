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
