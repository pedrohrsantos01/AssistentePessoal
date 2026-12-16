# 03 · Eventos e aba Agenda

Status: ready-for-agent
Blocked by: 02-calendarios-e-selecao.md

Origem: REQ-AGD-003, 004 (polling), 009, 009a, 010, 011, 017, 017a; Q143, Q144, Q333, Q336.

## Escopo

Migration com `calendar_events` (spec/00 §13.4) e RLS. Sincronização incremental no servidor com `syncToken` (carga completa no 410), instâncias de recorrentes, `@Scheduled` a cada 15 minutos, uma vez por conta, reimportando também a lista de calendários (issue 02). Pull `calendarEvent` na janela −30/+90 dias, cache somente leitura no SQLite. Quinta aba "Agenda": lista por dia, 30 dias para trás e até +90, dia inteiro como faixa no topo, `tentative` marcado, cancelado riscado por 24h, evento sem fim estimado em 1 h, horários no fuso do aparelho com o fuso de origem quando diferente. Folha de detalhe só de leitura (Q336). Estado vazio com "Conectar Google Agenda" (Q334). Rótulos das abas legíveis com fonte em 200%.

## Critérios de aceite

- Os casos 1–4, 6, 8, 9, 12 e 13 de spec/12 §8 têm teste.
- Perder o cache do app ou do servidor não perde dado: ressincroniza.
- Isolamento entre contas e checks completos.
