Status: done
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

## Resultado

Concluída: sim (20/12/2026). Módulo `dev.ritmo.aiorchestrator`, V34 e spec/00 §6/§13.5 atualizados. Troca de provedor em `api/ops/assistente-provedor.md`.

- **Adapter (ADR-023).** `AssistantModelPort` recebe prompt versionado, mensagem com dados delimitados e tools; devolve tool calls normalizadas (nome e JSON cru), uso, latência e erros tipados (`UNAVAILABLE`, `TIMEOUT`, `PROVIDER_QUOTA`, `INVALID_KEY`, `MODEL_UNSUPPORTED`, `INVALID_OUTPUT`, `REFUSED`). Adapters `anthropic-messages` (anthropic-java 3.25.0) e `openai-compatible` (openai-java 5.10.0). Presets `anthropic` (claude-opus-5-5, esforço low, US), `openai` (gpt-5-mini, low, US), `deepseek` (deepseek-chat, CN) e `openrouter` (anthropic/claude-opus-5-5, low, US, `data_collection: deny`). Variáveis `RITMO_AI_PROVIDER`, `RITMO_AI_API_KEY` e opcionais `RITMO_AI_MODEL`, `RITMO_AI_BASE_URL`, `RITMO_AI_EFFORT`, `RITMO_AI_MAX_TOKENS`, `RITMO_AI_TIMEOUT_MS`, `RITMO_AI_DAILY_QUOTA`.
- **Claude Opus 5.5.** Sem parâmetro `thinking`; esforço em `output_config.effort`; `tool_choice: auto` com tools `strict`; sem prefill. Recusa (`refusal`) e `max_tokens` viram erro tipado (`502 ai_invalid_output`). O fallback beta do lado do servidor não foi usado.
- **Interpretação.** 8 s no total com uma única correção; cada proposta validada pelo `Contract`; ids conferidos contra o contexto; tool desconhecida, argumentos inválidos, entidade fora do contexto, tipo de hábito trocado, duas ou mais exclusões e excesso de 10 propostas viram linhas `rejected` (índices 128–255), inclusive as da primeira tentativa quando há correção. `requiresConfirmation` sai das regras de REQ-IA-003, nunca do modelo. Contexto e pedido vão em blocos JSON com `<` e `>` escapados.
- **Rotas.** `GET /ai/status`, `PUT /me/consents` (perfil publicado sozinho no feed, só no pull nativo) e `POST /ai/interpret` (Bucket4j 30/min por conta, idempotência por `Idempotency-Key`, 403/429/502/503/504). Sem chave, `available: false` e `503 ai_unavailable`; a API sobe normalmente.
- **Sync, conta e retenção.** `assistantAction.report` atualiza a linha da própria conta; desconhecida ou alheia é `resource_inaccessible`. Expurgo apaga as três tabelas e a exclusão zera o consentimento. A rotina de retenção anula `transcript`/`tool_args` e apaga respostas guardadas com mais de 90 dias.
- **Testes.** Fixtures gravadas de cada protocolo num servidor HTTP local (`ProviderAdapterTests`), segurança do contrato normalizado (`InterpreterTests`), HTTP de ponta a ponta com vazamento entre contas (`AssistantApiTests`, `AssistantUnavailableTests`), `AccountPrivacyTests` com as tabelas novas e teste ao vivo desligado sem `RITMO_AI_LIVE_KEY`. `./gradlew check`: 336 testes em 36 classes, 311 passaram, 25 ignorados, 0 falhas.

Escolhas feitas nesta issue:

- Tabela nova `ai_interpret_requests` (hash do corpo e resposta) para a idempotência do `/interpret`; também sai após 90 dias.
- Q184: o consentimento dado a outro provedor é apagado na primeira leitura de `/ai/status` ou `/ai/interpret` depois da troca, que publica o perfil. Não há varredura de todas as contas no start.
- Cota: o pedido é reservado antes de chamar o modelo; falha do provedor conta. Uso de tokens somado depois.
- Relatório: `status` e `error` valem do último; entidade e `tapToSavedMs` ficam quando um relatório posterior não os traz.
- Modelo da OpenAI: `gpt-5-mini` com esforço `low`.
- O SDK da Anthropic 3.25 manda a chave como `Authorization: Bearer`; o teste aceita esse cabeçalho ou `X-Api-Key`.
