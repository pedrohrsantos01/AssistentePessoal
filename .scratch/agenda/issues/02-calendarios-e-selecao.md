# 02 · Calendários e seleção

Status: done
Blocked by: 01-conectar-e-desconectar.md

Origem: REQ-AGD-006, 007; Q138, Q143, Q337.

## Escopo

Migration com `calendars` (spec/00 §13.4) e RLS. Importar a lista de calendários ao conectar e a cada ciclo; só o primário marcado; aniversários, feriados e assinaturas desmarcados. Pull `calendar`; comando `calendar.select` com LWW (spec/06). Em Ajustes, a lista com seleção, offline. Cor de cada calendário da paleta do app, na ordem (Q337).

## Critérios de aceite

- Seleção offline sincroniza e converge entre dois aparelhos; LWW por campo.
- Calendário removido no Google some do app.
- Sem nenhum calendário selecionado, a Agenda fica vazia, sem erro (spec/12 caso 11).
- Isolamento entre contas e checks completos.

## Resultado (16/12/2026)

- **API:** V27 `calendars` com RLS, `deleted_at` e unicidade parcial da linha viva. A conexão importa a lista do Google (`calendarList`, paginada) e passa a usá-la também para o e-mail exibido (id do calendário principal). Na importação, calendário novo entra selecionado só se for o principal; calendário conhecido mantém a seleção e recebe nome, cor e marca de principal; calendário que sumiu do Google é removido. Mudanças grandes viram várias revisões de até 32 entidades, na mesma transação. Desconectar remove os calendários e depois a conexão. `calendar.select` entra pelo push: LWW pela ordem de aceitação, calendário removido aceita sem efeito, calendário de outra conta é recusado. O envelope da seleção só chega a clientes com `X-Ritmo-Agenda`.
- **App:** SQLite `0010_calendars`, kind e comando no protocolo, `AccountStore.calendarChoices()` com as seleções pendentes do aparelho aplicadas em ordem, `Journey.selectCalendar` pela fila local (funciona offline) e a lista em Ajustes: um interruptor por calendário, "Calendário principal" ou "Outro calendário da conta" e a marca de cor da paleta nos selecionados (principal primeiro, depois por nome; `calendarPalette` nos tokens).
- **Testes:** API `AgendaConnectionTests` com 3 casos novos: importação com só o principal selecionado, seleção LWW e reimportação com renomeado, novo e removido; desconexão de 43 calendários em envelopes de até 32; e outra conta sem seleção, leitura ou RLS. App `agenda-calendars.test.ts` (3: ordem e cores, seleções pendentes, fila offline até o recibo e desconexão) e um caso de componente em `agenda-settings.test.tsx`.

### Limites

- A reimportação periódica da lista (calendário criado, renomeado ou removido no Google aparecer sozinho) chega com o ciclo de 15 minutos da issue 03. Hoje a lista é lida ao conectar e a cada nova conexão.
- Como os eventos ainda não existem, a seleção só muda a lista em Ajustes; o efeito na Agenda e no Briefing vem nas issues 03 e 04.
- Sem calendário selecionado não há erro em lugar nenhum, mas o "Agenda vazia" (spec/12 caso 11) só pode ser visto com a aba da issue 03.
- Não rodou no Android (issue 06).

