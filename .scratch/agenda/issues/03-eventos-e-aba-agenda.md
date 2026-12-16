# 03 · Eventos e aba Agenda

Status: done
Blocked by: 02-calendarios-e-selecao.md

Origem: REQ-AGD-003, 004 (polling), 009, 009a, 010, 011, 017, 017a; Q143, Q144, Q333, Q336.

## Escopo

Migration com `calendar_events` (spec/00 §13.4) e RLS. Sincronização incremental no servidor com `syncToken` (carga completa no 410), instâncias de recorrentes, `@Scheduled` a cada 15 minutos, uma vez por conta, reimportando também a lista de calendários (issue 02). Pull `calendarEvent` na janela −30/+90 dias, cache somente leitura no SQLite. Quinta aba "Agenda": lista por dia, 30 dias para trás e até +90, dia inteiro como faixa no topo, `tentative` marcado, cancelado riscado por 24h, evento sem fim estimado em 1 h, horários no fuso do aparelho com o fuso de origem quando diferente. Folha de detalhe só de leitura (Q336). Estado vazio com "Conectar Google Agenda" (Q334). Rótulos das abas legíveis com fonte em 200%.

## Critérios de aceite

- Os casos 1–4, 6, 8, 9, 12 e 13 de spec/12 §8 têm teste.
- Perder o cache do app ou do servidor não perde dado: ressincroniza.
- Isolamento entre contas e checks completos.

## Resultado (16/12/2026)

- **API:** V28 `calendar_events`, com RLS, e `calendars.sync_token`. O ciclo de atualização faz, por conta:
  - renova o token de acesso e recifra o token guardado se ele foi cifrado por chave antiga;
  - reimporta a lista de calendários;
  - lê cada calendário selecionado: carga completa com `timeMin` de −30 dias, depois `syncToken`, com `singleEvents=true` nos dois casos;
  - aplica as mudanças em envelopes de até 32 entidades;
  - publica os eventos que entram na janela de +90 dias.

  Um 410 refaz a carga completa e remove o que sumiu do Google. O Google é lido fora de transação, e a página só é aplicada se o token ainda for o mesmo; há também uma trava por conta no processo. `AgendaPolling` enfileira todas as contas a cada 15 minutos. Conectar e selecionar um calendário pedem uma atualização imediata. Desconectar remove os eventos sem conteúdo, antes dos calendários e da conta.
- **App:** SQLite `0011_calendar_events`, kind no protocolo, `AccountStore.calendarEvents()`. Em `features/agenda/domain/events.ts`, funções puras montam os dias no fuso do aparelho: faixas para dia inteiro e para eventos de 24 h ou mais, cancelado por 24 h, fim estimado e fuso de origem. A quinta aba "Agenda" fica ao lado do Briefing e tem:
  - estado vazio com "Conectar Google Agenda";
  - aviso quando não há calendário selecionado;
  - lista de hoje a +90 dias, com os 30 dias anteriores por botão;
  - folha de detalhe só de leitura.

  Os rótulos das abas ficam numa linha e encolhem para caber.
- **Casos de spec/12 §8 com teste:**
  - 1: instâncias e exceção cancelada;
  - 2: evento movido sem duplicar;
  - 3: cancelado riscado por 24 h;
  - 4: convite `tentative`;
  - 6: 410 com carga completa;
  - 8: faixa atravessando dias;
  - 9: incremental e janela de +90 dias que anda com o tempo;
  - 12: sem fim, estimado em 1 h;
  - 13: offline a partir do cache local.

  Também têm teste: a perda do cache do servidor (refeito pela carga completa) e o isolamento entre contas, pela API e pela RLS.

### Limites

- Convite recusado pelo próprio usuário (`declined`) aparece como confirmado. O spec não define esse caso; a pergunta foi levada a Pedro.
- Token revogado ou falha do Google só pulam o ciclo, com registro no log; o estado `disconnected` e o aviso de reconexão são da issue 05.
- Um evento que está em dois calendários selecionados (por exemplo, compartilhado) aparece duas vezes.
- A carga completa depois de um 410 não traz cancelados, então um cancelamento recente deixa de aparecer riscado.
- Evento movido para um calendário não selecionado aparece cancelado por 24 h.
- O aparelho esconde os eventos fora da janela, mas não os apaga do cache local.
- Não rodou no Android nem com o Google real (issues 06 e 07). A validação visual das abas com fonte em 200% fica para a issue 06.

