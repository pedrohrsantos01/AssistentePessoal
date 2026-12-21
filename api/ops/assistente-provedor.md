# Provedor do assistente

O assistente por texto conversa com um modelo de linguagem só pelo servidor. Qual provedor atende é configuração do ambiente da API, não código: o módulo `aiorchestrator` fala com uma interface única (`AssistantModelPort`) e cada protocolo tem o seu adaptador ([ADR-023](../../docs/adr/0023-adapter-de-provedores-de-ia.md), Q158–Q165). Trocar de provedor é trocar variáveis e reiniciar.

## Trocar de provedor em três passos

1. No Coolify, no serviço da API, mude `RITMO_AI_PROVIDER` para o novo provedor (`anthropic`, `openai`, `deepseek` ou `openrouter`).
2. Troque `RITMO_AI_API_KEY` pela chave desse provedor, pelo canal privado de segredos. Deixe `RITMO_AI_MODEL` e `RITMO_AI_BASE_URL` vazios para usar o padrão da tabela abaixo.
3. Reinicie a API. No log de início aparece `assistant main provider=<id> protocol=<protocolo> model=<modelo> available=true`; a chave nunca aparece.

Depois da troca, o consentimento dado ao provedor anterior deixa de valer (Q184): na próxima vez que o app consultar `/ai/status` ou pedir uma interpretação, o servidor apaga o consentimento antigo e publica o perfil no feed. O app mostra a tela de consentimento de novo, já com o nome e o país do novo provedor.

## Provedor reserva

O reserva responde quando o principal está fora do ar, sem crédito, com a chave recusada ou com um modelo que não existe mais. Para ligar:

1. No Coolify, coloque a chave dele em `RITMO_AI_FALLBACK_API_KEY`. O provedor padrão é a OpenAI; para outro, mude `RITMO_AI_FALLBACK_PROVIDER`.
2. Reinicie a API. No log de início aparecem duas linhas, `assistant main provider=…` e `assistant fallback provider=…`, as duas com `available=true`.

Para desligar, apague a chave e reinicie.

- **Consentimento.** A tela mostra os dois provedores. Ligar um reserva de outra empresa pede o consentimento de novo a todos; desligar ou inverter os dois não pede.
- **Tempo.** O total continua em 8 s. O reserva usa o que sobrou do principal. Se o principal só demora, sem dar erro, o primeiro pedido estoura o tempo; o principal então descansa 30 s e o reserva atende os seguintes com o tempo inteiro.
- **O que não vai para o reserva.** Recusa do modelo e resposta inválida. Também não há reserva para quem usa a própria chave.
- **Outro modelo da mesma empresa.** Funciona: por exemplo, os dois como `anthropic`, com a mesma chave nas duas variáveis e `RITMO_AI_FALLBACK_MODEL=claude-haiku-5-5` (se o modelo escolhido não aceitar esforço, use `RITMO_AI_FALLBACK_EFFORT=off`). Cobre modelo sobrecarregado, não queda da empresa, e não pede consentimento novo.
- **Como saber se está sendo usado.** O log registra `assistant_provider_failure provider=<id> kind=<motivo>` a cada falha, e `assistant_actions.provider` guarda quem respondeu.

## Chave própria da pessoa

Em Ajustes → Assistente, cada pessoa pode usar a própria chave de um dos provedores da tabela abaixo (REQ-IA-019). Para ligar:

1. Gere a chave de cifra com `echo "k1:$(openssl rand -base64 32)"` e coloque o resultado em `RITMO_AI_CREDENTIAL_KEY`, direto no campo do segredo no Coolify. Não use o mesmo valor de `RITMO_CALENDAR_TOKEN_KEY`.
2. Guarde uma cópia no cofre. Sem ela, as chaves gravadas não abrem mais e cada pessoa precisa colar a sua de novo.
3. Reinicie a API. O log de início mostra `assistant own keys available=true`.

Para trocar a chave de cifra, ponha a nova na frente e mantenha a antiga: `k2:<nova>,k1:<antiga>`. Cada chave gravada passa para a nova no próximo uso. Só tire a antiga quando esta consulta der zero; quem ainda depender dela verá o assistente indisponível até colar a chave de novo:

```sql
select count(*) from ai_provider_credentials
where substring(key_ciphertext from 2 for get_byte(key_ciphertext,0)) = 'k1'::bytea;
```

- **Quem atende.** Só o provedor da pessoa, sem reserva e sem a chave do servidor. Chave recusada (`ai_key_rejected`), conta sem saldo ou no limite (`ai_key_quota`) e modelo que não serve (`ai_model_unsupported`) voltam como `422`, e o app manda conferir em Ajustes.
- **Limites.** Não vale a cota diária. O limite de abuso (`RITMO_RATE_ASSISTANT_*`) vale também para listar modelos e para o teste ao salvar.
- **Endereço.** Sempre o do preset. `RITMO_AI_BASE_URL` só muda o provedor do servidor.
- **Consentimento.** Salvar ou remover a chave muda quem recebe os pedidos, então o app pede o consentimento de novo quando entra uma empresa nova.
- **Sem a variável.** A tela avisa que a chave própria não está disponível, e o resto funciona. Quem já tinha chave gravada fica com o assistente indisponível até removê-la.

## Provedores conhecidos

| `RITMO_AI_PROVIDER` | Protocolo | Endereço padrão | Modelo padrão | Esforço padrão | País |
|---|---|---|---|---|---|
| `anthropic` | `anthropic-messages` (SDK `com.anthropic:anthropic-java`) | `https://api.anthropic.com` | `claude-opus-5-5` | `low` (Q150) | US |
| `openai` | `openai-compatible` (SDK `com.openai:openai-java`) | `https://api.openai.com/v1` | `gpt-5-mini` | `low` | US |
| `deepseek` | `openai-compatible` | `https://api.deepseek.com` | `deepseek-chat` | nenhum | CN |
| `openrouter` | `openai-compatible` | `https://openrouter.ai/api/v1` | `anthropic/claude-opus-5-5` | `low` | US |

- **DeepSeek como provedor do servidor: não use por enquanto, nem como reserva.** Em 21/12/2026, os termos da API não diziam que o conteúdo fica fora do treinamento, e o REQ-NFR-001 exige isso. Só mude depois de uma confirmação por escrito deles. Com a chave da própria pessoa, vale a conta dela, e o app avisa.
- **DeepSeek** processa os dados na China. O app avisa disso antes do consentimento (REQ-IA-021), a partir do país que `/ai/status` informa.
- **OpenRouter** recebe sempre `provider: {"data_collection": "deny"}`, para só rotear a provedores que não guardam os dados para treino.
- Com o Claude Opus 5.5 o raciocínio fica sempre ligado; o servidor nunca manda `thinking` e controla a profundidade só pelo esforço. A escolha de ferramenta é `auto`, porque a escolha forçada é recusada por esse modelo.
- Uma recusa do modelo (`stop_reason: refusal` na Anthropic; `refusal` ou `content_filter` nos compatíveis com OpenAI) vira `502 ai_invalid_output`. Não vai para o provedor reserva.

Um id fora dessa lista impede o start da API, com a lista válida na mensagem. Para outro serviço compatível com a API da OpenAI, use um desses ids com `RITMO_AI_BASE_URL` e `RITMO_AI_MODEL` próprios; o país mostrado continua sendo o do preset, então prefira acrescentar um preset em `ProviderPreset.java`.

## Variáveis

| Variável | Padrão | Para que serve |
|---|---|---|
| `RITMO_AI_PROVIDER` | `anthropic` | Provedor efetivo. |
| `RITMO_AI_API_KEY` | vazio | Chave do provedor. Vazia: `/ai/status` responde `available: false`, `/ai/interpret` responde `503 ai_unavailable`, e o resto da API funciona normalmente. |
| `RITMO_AI_MODEL` | do preset | Outro modelo do mesmo provedor. |
| `RITMO_AI_BASE_URL` | do preset | Outro endereço; precisa ser `https://` (só os testes usam `http://127.0.0.1`). |
| `RITMO_AI_EFFORT` | do preset | `none`, `minimal`, `low`, `medium`, `high`, `xhigh` ou `max`; `off` não manda esforço. |
| `RITMO_AI_FALLBACK_PROVIDER` | `openai` | Provedor reserva. |
| `RITMO_AI_FALLBACK_API_KEY` | vazio | Chave do reserva. Vazia: sem reserva. Se só ela existir, o reserva vira o provedor efetivo. |
| `RITMO_AI_FALLBACK_MODEL` / `_BASE_URL` / `_EFFORT` | do preset | Como as do principal. |
| `RITMO_AI_CREDENTIAL_KEY` | vazio | Cifra das chaves próprias, no formato `id:base64(32 bytes)`, com as antigas depois de vírgula. Vazia: chave própria indisponível. Valor inválido impede o start. |
| `RITMO_AI_MAX_TOKENS` | 4096 | Limite de saída por chamada (256 a 32.000). |
| `RITMO_AI_TIMEOUT_MS` | 8000 | Tempo total de um pedido, já com a única correção de JSON (Q163); 1000 a 8000. Estourou: `504 ai_timeout`. |
| `RITMO_AI_DAILY_QUOTA` | 50 | Pedidos por dia lógico do perfil, por conta (Q182). Passou: `429 ai_quota_exceeded`. |
| `RITMO_RATE_ASSISTANT_CAPACITY` / `_PERIOD_SECONDS` | 30 / 60 | Limite de abuso por conta, antes da cota diária ([rate-limits](rate-limits.md)). |

## O que o servidor guarda

- `assistant_actions`: uma linha por proposta (e por chamada descartada, com `status = rejected` e o motivo em `error`), com provedor, versão do prompt e modelo (`assistant-v1:<modelo>`), tokens e latência. O texto pedido e os argumentos saem depois de 90 dias (G280), pela mesma rotina diária da [retenção do feed](sync-retention.md); tempo, custo e resultado ficam.
- `ai_usage_quota`: pedidos e tokens por conta e dia lógico.
- `ai_interpret_requests`: a resposta guardada por `Idempotency-Key`, para repetir o mesmo pedido sem chamar o modelo nem gastar cota. Também sai depois de 90 dias.
- `ai_provider_credentials`: a chave própria da pessoa, cifrada, com provedor, modelo e os 4 últimos caracteres. Nunca volta ao app nem entra em log, exportação ou sincronização. Sai quando a pessoa a remove e na hora em que a conta é excluída.
- A chave do provedor do servidor só existe na variável de ambiente. O log registra o id do provedor e o tipo de erro, nunca a chave nem o texto do provedor.

## Testes

Os testes não usam rede (REQ-IA-022): respostas gravadas de cada protocolo, em `src/test/resources/fixtures/assistant/`, são servidas por um servidor HTTP local para o qual o adaptador aponta. Existe um teste contra o provedor real, desligado por padrão: `RITMO_AI_LIVE_KEY=<chave> ./gradlew test --tests '*AssistantLiveTests'` (opcionais `RITMO_AI_LIVE_PROVIDER` e `RITMO_AI_LIVE_MODEL`). Ele gasta alguns centavos de crédito; não rode no CI.
