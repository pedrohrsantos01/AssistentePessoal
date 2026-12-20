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

## Resultado

Concluída no app (20/12/2026), em três commits: regras puras e validação (`e81a00c`), endpoints e revogação local (`ca802f9`), telas e controlador (`0f5f2e1`). Checks em `/app`: typecheck e lint verdes; 599 testes de domínio (598 passam, 1 já era pulado) e 25 suítes/160 testes de componente, sem aviso novo.

Escolhas feitas aqui, sem decisão anterior:
- Revogação pendente guardada na tabela local `assistant_consent_revocation` (migration 0013, registrada em spec/00).
- O app espera o `/interpret` por 10 s (o servidor desiste em 8 s); passou disso, mostra `ai_timeout`.
- `tapToSavedMs` conta do toque no botão do assistente (ou em "Novo pedido") até a gravação local; `query_data` relata `null`.
- "Semana" em `query_data`: últimos 7 dias para hábitos e XP, próximos 7 para tarefas e agenda.
- Contexto: só tarefas principais abertas; hábitos arquivados ficam fora.
- Resposta de hábito negativo e exclusões (tarefa e hábito) ficam retidas 10 s no aparelho; desfazer cancela sem enviar.
- Desfazer é por item; a tarefa simples criada offline ou à mão também pode ser desfeita.
- Proposta descartada é relatada como `failed` (`invalid_proposal`) só quando o id dela bate com a derivação.
- Hábito criado pelo assistente fica sem ícone e cor (o app usa o padrão); concluir tarefa pelo assistente não conclui subtarefas.

Pendente:
- Ponta a ponta com o servidor Java (issue 02): o app foi testado só com transporte falso; não há teste em `app/test/integration/`, porque exigiria o servidor.
- Prova visível no Android (emulador não aberto nesta tarefa).
- `habit.mark` ainda vai com `source` ausente (`manual`); `assistant_text` depende de ampliar o contrato (spec/00 §13.2).
