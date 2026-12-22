# Fatia — Assistente de IA (texto primeiro)

Status: em andamento (20/12/2026). Branch `feat/assistente`.

Fonte canônica: `specs/05-assistente-ia.md`, ADR-023 (adapter de provedores), spec/00 §6 e §13.5–13.6, spec/06 §8 (consentimentos) e Rodada 28 de `.scratch/fase1-fatias/lacunas.md` (G275, G277–G280). Ordem aprovada em G1: assistente por texto, depois voz.

## Pedido de Pedro (20/12/2026)

"Use o padrão IA adapter pra eu conseguir trocar de provedor de maneira simples e fácil." Isso já é a decisão do ADR-023. Nesta fatia ela fica concreta assim:
- O domínio do assistente depende só de `AssistantModelPort`.
- Dois adapters de protocolo: `anthropic-messages` (SDK Java oficial da Anthropic) e `openai-compatible` (SDK Java oficial da OpenAI com `baseUrl`).
- Trocar de provedor é mudar a configuração, sem código: `RITMO_AI_PROVIDER` (`anthropic` | `openai` | `deepseek` | `openrouter`), `RITMO_AI_API_KEY` e, se quiser, `RITMO_AI_MODEL` e `RITMO_AI_BASE_URL`.
- Cada provedor tem um preset com protocolo, URL, modelo padrão, rótulo e país de processamento. O README de operação explica a troca em três passos.

## Issues

| # | Tarefa | Depende de |
|---|---|---|
| 01 | Contrato do assistente (texto) | — |
| 02 | Servidor: porta, adapters, presets, `/ai/interpret`, quota, consentimento, auditoria | 01 |
| 03 | App: FAB, consentimento, texto, proposta, confirmação, execução local, desfazer | 01 |
| 04 | `create_event` com escopo de escrita do Google (REQ-AGD-002a) | 02, 03 |
| 05 | Chave própria (BYOK) em Ajustes → Assistente | 02, 03 |
| 06 | Voz (STT nativo, `expo-speech-recognition`) | 03 |
| 07 | Política de privacidade: provedores e países (rascunho para Pedro) | 02 |
| 08 | Provedor reserva quando o principal está fora (REQ-IA-023, pedido de 21/12/2026) | 02, 03 |
| 09 | Descartar um evento que falhou (REQ-AGD-014b, pedido de 22/12/2026) | 04 |

Em 20/12/2026 entraram as issues 01–03; em 21/12/2026, Pedro pediu para seguir com as próximas e deixar um provedor reserva. As issues 04, 05, 06 e 08 foram concluídas e juntadas na branch nesse dia; a 07 é um rascunho que espera a aprovação de Pedro. Nenhum provedor de IA nem o Google reais foram chamados, e a voz ainda precisa de prova em aparelho.
