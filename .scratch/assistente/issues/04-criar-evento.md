Status: done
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

## Resultado

Concluída no contrato, no servidor e no app (21/12/2026). Tudo foi testado contra o Google simulado; nenhuma chamada ao Google real.

- Contrato: tool `create_event`, comandos `event.create` e `event.retry`, `access` em `/agenda/google/connect` e `calendarEvent` em `assistantAction.report`. Prompt `assistant-v2`.
- Servidor: Flyway V37 (só o CHECK de `assistant_actions.entity_type`). A criação no Google acontece no trabalhador da Agenda, fora de transação.
- App: o evento espera 10 s na própria fila (`sync_mutations`), sem migration SQLite. O 0014 não foi usado aqui.

Testes: no servidor, as classes afetadas (134 testes: 130 passam, 4 pulados, entre eles o que chama o modelo de IA real), incluindo Agenda, assistente, privacidade da conta, migrations, sessão web e `ModularityTests`. No app, typecheck e lint verdes; 617 testes de domínio (616 passam, 1 já era pulado) e 168 de componente. O `./gradlew check` completo fica para depois do merge.

Escolhas feitas aqui, sem decisão anterior:

- Comando de nova tentativa: `event.retry`, só com o id do evento. Repetir não tem efeito.
- Evento sem o escopo de escrita nasce `failed` no servidor, sem tentar o Google.
- Enquanto a pessoa responde ao Google, o evento espera até 10 minutos no aparelho; na volta, os 10 s de "Desfazer" recomeçam.
- Recusar a escrita ou usar outra conta Google não muda a conexão. A autorização recusada da mesma conta não é revogada, porque isso derrubaria a leitura.
- "Reconectar" continua pedindo só leitura; depois dele, "Dar acesso" pode voltar a aparecer.
- Desconectar a conta mantém como falho o evento que não foi enviado. Ele pode ir para a próxima conta conectada.
- Com o calendário principal desligado, o evento aparece até ser criado no Google e depois some do app. A confirmação avisa.
- O aviso de falha mostra só eventos que ainda não terminaram.
- 401, 429, cota, rede e 5xx do Google continuam `pending`; os outros 4xx viram `failed`.
- A tarefa criada no lugar do evento tem prazo no início dele e o local nas notas.
- A sessão web recusa os dois comandos novos.

Pendente:

- Aceite com o Google real: Pedro acrescenta o escopo no console (`api/ops/google-agenda.md` §4) e segue os passos 7 a 9 do §7.
- Prova visível no Android (emulador não aberto nesta tarefa).
- Descartar pelo app um evento que falhou: feito na [issue 09](09-descartar-evento.md).
- O modelo recebe a data local no fuso do perfil, e o evento é lido no fuso do aparelho. Em viagem, "amanhã" perto da meia-noite pode cair em outro dia; a confirmação sempre mostra data e hora.
