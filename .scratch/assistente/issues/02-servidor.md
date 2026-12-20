Status: ready-for-agent
Blocked by: .scratch/assistente/issues/01-contrato.md

# 02 — Servidor do assistente

Módulo Modulith `aiorchestrator` (ADR-023, spec/05):
- `AssistantModelPort` com contrato normalizado: tool calls, erros tipados, uso e latência.
- Adapters `anthropic-messages` e `openai-compatible`.
- Presets de provedor configuráveis por variáveis de ambiente.
- Timeout de 8 s; uma tentativa de reparo de JSON; validação de cada argumento pelo contrato.
- Tool desconhecida é descartada e fica `rejected`.
- Prompt versionado em `resources/prompts/`; dados do usuário delimitados (REQ-IA-014).
- V34:
  - `assistant_actions` e `ai_usage_quota` (dia lógico do perfil, Q182);
  - `users.ai_consent_at` e `users.ai_consent_provider`;
  - RLS e grants;
  - `ai_provider_credentials` fica para a issue 05.
- Quota de 50 por dia e Bucket4j de 30 por minuto.
- `assistantAction.report` no sync.
- Retenção: apagar `transcript` e `tool_args` depois de 90 dias (G280).
- Exclusão de conta: apagar tudo do assistente.
- Testes:
  - fixtures por protocolo num servidor HTTP local, sem rede (REQ-IA-022);
  - teste de segurança sobre o contrato normalizado;
  - vazamento entre usuários;
  - teste ao vivo opcional, fora do CI.
