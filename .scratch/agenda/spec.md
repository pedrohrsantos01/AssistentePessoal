# Agenda — leitura do Google Calendar

Fatia da Fase 1 que entrega a Agenda só de leitura: conectar o Google em Ajustes, escolher calendários, importar eventos no servidor, mostrar a aba Agenda e o card do Briefing. Fonte: [spec/12](../../specs/12-agenda.md), [ADR-013](../../docs/adr/0013-agenda-google-calendar.md), Q138–Q144, Q181 e Q332–Q338 (rodada 25 de [lacunas.md](../fase1-fatias/lacunas.md)).

Fora desta fatia: criação de evento pelo assistente (`event.create`, escopo de escrita, Q192), mediação proativa (Fase 2A) e notificações de evento.

## Decisões técnicas do plano

- Novo módulo Modulith `agenda`, com API pública pequena; o sync lê e grava só por ela.
- O Google fica atrás de uma porta (`GoogleCalendarPort`): OAuth (troca de código, renovação, revogação) e Calendar API (lista de calendários, eventos com `singleEvents=true` e `syncToken`). O adaptador real usa `java.net.http` e Jackson, sem SDK do Google. Os testes e a jornada usam um Google simulado que fala o mesmo HTTP (Q332).
- Migrations a partir da `V26`: `calendar_accounts` na issue 01, `calendars` na 02 e `calendar_events` na 03, conforme spec/00, com RLS e filtro por `user_id`.
- Até haver HTTPS de produção, a atualização é por `@Scheduled` a cada 15 minutos (REQ-AGD-004a). O webhook da issue 08 está pronto e desligado (`RITMO_AGENDA_WEBHOOK_URL` vazio).
- No app, cache SQLite somente leitura recebido por pull (`calendarAccount`, `calendar`, `calendarEvent`), janela −30/+90 dias; "hoje" da agenda no fuso do aparelho (Q144).

## Ordem

1. [01 — Conectar e desconectar o Google](issues/01-conectar-e-desconectar.md) — feita em 16/12/2026
2. [02 — Calendários e seleção](issues/02-calendarios-e-selecao.md) — feita em 16/12/2026
3. [03 — Eventos e aba Agenda](issues/03-eventos-e-aba-agenda.md) — feita em 16/12/2026
4. [04 — Card da Agenda no Briefing](issues/04-card-no-briefing.md) — feita em 16/12/2026
5. [05 — Revogação e reconexão](issues/05-revogacao-e-reconexao.md) — feita em 16/12/2026
6. [06 — Jornada Android com Google simulado](issues/06-jornada-android.md)
7. [07 — Projeto Google Cloud e aceite real](issues/07-aceite-com-google-real.md) (Pedro)
8. [08 — Webhook do Google](issues/08-webhook.md) — feita em 16/12/2026, desligada até o HTTPS de produção
