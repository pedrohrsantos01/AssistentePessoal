---
status: accepted
date: 2026-11-15
---

# ADR-023 — Adapter de provedores de IA com chave própria opcional

Pedro aprovou Q149–Q165 em 15/11/2026 (rodadas 8 e 9 do [inventário de lacunas da Fase 1](../../.scratch/fase1-fatias/lacunas.md)). O spec canônico é [spec/05](../../specs/05-assistente-ia.md). Esta decisão **substitui** a linha "Spring AI para orquestração de LLM" da stack em `CLAUDE.md` e o antigo REQ-IA-001a do spec/05; a atualização do `CLAUDE.md` fica com o responsável por esse arquivo.

## Contexto

O spec/05 previa Spring AI como camada única de abstração e misturava resquícios da versão Supabase (edge function, prompts em `supabase/functions/`). Na rodada 8, Pedro aceitou a Anthropic como provedor inicial, mas fez um ajuste: **não fechar em um modelo ou provedor**. O assistente precisa trocar de API sem impacto entre Codex/OpenAI, Anthropic, DeepSeek e OpenRouter (principal), e a pessoa deve poder usar a própria chave do OpenRouter para escolher o modelo.

Os provedores falam essencialmente dois protocolos: o Messages da Anthropic e a API compatível com OpenAI, adotada também por DeepSeek e OpenRouter. O assistente depende de tool calling confiável, de validação estrita e de latência dentro da meta de 6 s no p75.

## Decisão

1. **Porta e adapters de protocolo (Q158).** O `ai-orchestrator` depende de `AssistantModelPort`. Duas implementações: `anthropic-messages` (SDK Java da Anthropic) e `openai-compatible` (SDK Java da OpenAI com `baseUrl` configurável, para OpenAI, DeepSeek e OpenRouter). Provedor é configuração: `protocol`, `baseUrl`, `model`, `apiKeyRef` e parâmetros.
2. **Codex (Q159).** Significa modelos da OpenAI escolhidos por configuração. Sem login por assinatura do ChatGPT.
3. **Padrão do servidor (Q150, Q162).** `anthropic / claude-opus-5-5`, esforço `low`, com medição de latência; cascata para modelo menor possível por configuração.
4. **BYOK (Q160, Q161).** Em Ajustes → Assistente: provedor (OpenRouter por padrão), chave e modelo. A chave vai uma vez ao backend, fica cifrada com AES-GCM no padrão do token do Google (Q142) e nunca volta ao app (só os últimos 4 caracteres). Com chave própria não vale o limite de 50/dia; continua o rate limit de abuso por Bucket4j.
5. **Modelos (Q162).** Lista pelo `GET /models` do provedor, filtrada por suporte a tool calling; modelo que falha no teste de tools é recusado.
6. **Contrato normalizado (Q163).** `tool_calls`, erros tipados e uso/latência. O LLM só propõe; Bean Validation no backend e Zod no app; um reparo de JSON; timeout de 8 s.
7. **Privacidade (Q164).** O consentimento mostra o provedor efetivo e é refeito ao trocar. A política lista todos os provedores possíveis. OpenRouter com `data_collection: "deny"` por padrão. DeepSeek com aviso explícito de processamento na China.
8. **Provedor reserva (21/12/2026).** Pedido de Pedro. `ModelRouter` é uma `AssistantModelPort` sobre os provedores configurados, em ordem: numa queda do primeiro, o segundo responde ao mesmo pedido com o tempo que sobrou. O resto do assistente não sabe que há dois. Regras em spec/05 REQ-IA-023.
9. **Testes (Q165).** Contrato com fixtures por protocolo, sem rede no CI; teste de segurança sobre o contrato normalizado; teste ao vivo opcional por provedor, com chave do cofre.

## Alternativas consideradas

- **Spring AI como abstração única.** Recusada como dependência central: acrescenta uma camada genérica sobre os SDKs oficiais, e o controle fino de que o assistente precisa (esforço, `data_collection` do OpenRouter, erros tipados, uso por chamada) passaria a depender do ritmo de suporte do framework para cada provedor. Os dois SDKs oficiais cobrem os protocolos com menos indireção.
- **Um adapter por provedor.** Recusada: OpenAI, DeepSeek e OpenRouter compartilham o protocolo; um adapter cada triplicaria código e testes sem ganho. Diferenças de provedor ficam em configuração.
- **Login por assinatura do ChatGPT para "Codex".** Recusada: não é API de produto para terceiros, não se encaixa em chave guardada no backend e Pedro confirmou que só queria os modelos da OpenAI.
- **Provedor único (só Anthropic).** Era a proposta original da rodada 8; recusada pelo ajuste de Pedro.

## Consequências

- **Subprocessadores.** A política e o spec/07 §5 listam todos os provedores possíveis com país de processamento, e o texto é revisado quando um provedor novo entrar na configuração. Com BYOK, o provedor é contratado pela pessoa e a política de treino é a da conta dela (Q171).
- **Custódia da chave BYOK.** O backend passa a guardar segredo de terceiro: cifragem com key id, exclusão na exclusão de conta, nunca em log, nunca devolvida ao app. Vazamento do banco sem a chave de cifragem não expõe a chave do usuário.
- **Consentimento ligado ao provedor.** Trocar de provedor exige novo consentimento; o registro de qual provedor foi consentido ainda precisa de definição no spec/00.
- **Custo.** Com chave do servidor, quota de 50/dia e teto no console do provedor; com BYOK, o custo é da pessoa, e o Ritmo mantém apenas o rate limit de abuso.
- **Testes.** Cada protocolo precisa de fixtures próprias e atualização quando o provedor mudar o formato; o CI não depende de rede nem de chave.
- **Stack.** Spring AI deixa de ser dependência prevista do `ai-orchestrator`; `CLAUDE.md` §2 deve refletir os SDKs Java da Anthropic e da OpenAI.
