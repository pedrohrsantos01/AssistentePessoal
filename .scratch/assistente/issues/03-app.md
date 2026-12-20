Status: ready-for-agent
Blocked by: .scratch/assistente/issues/01-contrato.md

# 03 — App do assistente (texto)

- FAB no Briefing e nas telas de uso.
- Consentimento no primeiro toque, com o provedor efetivo e o país (REQ-IA-013). Sem consentimento, o assistente só navega. A revogação fica em Ajustes → Assistente.
- Entrada de texto editável.
- Chamada ao `/interpret`.
- Validação de cada proposta com o validador gerado do contrato. O spec diz Zod; o app já usa os validadores AJV gerados do contrato, e essa escolha deve ser registrada.
- Lista de propostas com uma confirmação só (REQ-IA-002a e 003).
- Execução pela mesma camada local da UI (REQ-IA-002).
- Execução parcial visível, com "tentar de novo" (REQ-IA-002b).
- `clarify` resolvido por botões (G277).
- `query_data` respondido localmente por template (REQ-IA-002c).
- Desfazer por 10 s, pelo comando inverso. As ações sem inverso ficam 10 s na fila local (G279).
- `assistantAction.report` com `tapToSavedMs`.
- Falhas da tabela §6, incluindo offline: tarefa simples por heurística local.
- Teste `assistant.security.test.ts` com títulos maliciosos.
