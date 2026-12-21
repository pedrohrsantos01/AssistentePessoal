Status: ready-for-agent
Blocked by: .scratch/assistente/issues/02-servidor.md, .scratch/assistente/issues/03-app.md

# 04 — Criar evento na Agenda pelo assistente

Specs: spec/12 §5 (REQ-AGD-012 a 014a) e REQ-AGD-002a, spec/05 §2, spec/06 §8.1, spec/00 §13.4, G279 (10 s retido no aparelho). Quase toda a tabela já existe na V28 (`origin`, `sync_status`).

## Regras fechadas

- **Tool `create_event`**: `title`, `date`, `startTime`, `endTime?`, `location?`. Data e hora locais no fuso do aparelho (Q144); o app converte para instantes. `endTime` igual ou menor que `startTime` cai no dia seguinte. Sem `endTime`, 1 hora. Sem hora na frase, o modelo usa `clarify` (`ambiguous`), nunca inventa. Sempre `requiresConfirmation: true`, no contrato, no servidor e no app.
- Sem Google conectado, a proposta falha no app com mensagem clara e a opção de criar tarefa. Nada é gravado.
- O evento vai para o calendário primário da conta conectada.
- Depois de confirmado, fica 10 s retido na fila local; "Desfazer" cancela sem enviar. Aparece logo na aba Agenda e no card, com marca de pendente.
- **Sync `event.create`**: id do evento gerado no cliente (UUID v7), idempotente. O servidor grava `origin=local`, `sync_status=pending` na transação do push e cria no Google fora dela, no trabalhador da Agenda. O id do evento no Google é derivado do UUID (hex minúsculo, sem hífens): repetir devolve 409 e conta como criado. Criado, a linha vira `origin=google`, `sync_status` nulo, com o `external_id`, e a sincronização incremental não a duplica.
- **Escopo**: `https://www.googleapis.com/auth/calendar.events.owned`, pedido de forma incremental só na primeira confirmação de um evento. A conexão normal continua só com leitura, e recusar a escrita não a derruba. Os escopos chegam ao app pelo kind `calendarAccount`.
- **Falha**: sem escopo ou recusado pelo Google vira `failed`, com "Dar acesso" ou "Tentar de novo". Google fora do ar continua `pending` e é tentado de novo no ciclo normal. Dado o acesso, os que falharam por falta dele vão sozinhos. Defina o comando de nova tentativa e registre no spec/06.
- Evento não gera XP.

Migration reservada: V37 (servidor) e 0014 (SQLite), se precisar.

Atualize: contrato e exemplos, prompt (nova versão), specs 00/05/06/12/13, `api/ops/google-agenda.md` (Pedro precisa acrescentar o escopo na tela de consentimento do Google).
