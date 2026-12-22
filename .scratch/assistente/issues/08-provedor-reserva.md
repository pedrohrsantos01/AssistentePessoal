Status: done
Blocked by: .scratch/assistente/issues/02-servidor.md, .scratch/assistente/issues/03-app.md

# 08 — Provedor reserva

Pedido de Pedro em 21/12/2026: "deixe um provider de fallback". Regras em spec/05 REQ-IA-023.

## Resultado

Concluída em 21/12/2026, no contrato, no servidor (V35) e no app.

- `ModelRouter` é uma `AssistantModelPort` sobre os provedores configurados; o `Interpreter` não sabe que há dois.
- Escolhas feitas aqui: OpenAI como reserva padrão (mesmo país do principal, outra empresa), desligada sem chave; descanso de 30 s do provedor que falhou, em memória; recusa e resposta inválida não trocam de provedor.
- O consentimento cobre o conjunto de provedores mostrado. Empresa nova pede de novo; inverter ou tirar não pede.
- Testes: `ModelRouterTests` (regras, com relógio falso), `AssistantFallbackTests` (HTTP, dois provedores simulados), app em `assistant-journey.test.ts` e `components/assistant.test.tsx`.
- `app/test/integration/assistant.test.ts` usava a data civil UTC como dia lógico e falhava entre 0h e 4h UTC; corrigido.

Pendente: chamada a provedor real.
