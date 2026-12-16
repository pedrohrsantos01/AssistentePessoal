# 02 · Calendários e seleção

Status: ready-for-agent
Blocked by: 01-conectar-e-desconectar.md

Origem: REQ-AGD-006, 007; Q138, Q143, Q337.

## Escopo

Migration com `calendars` (spec/00 §13.4) e RLS. Importar a lista de calendários ao conectar e a cada ciclo; só o primário marcado; aniversários, feriados e assinaturas desmarcados. Pull `calendar`; comando `calendar.select` com LWW (spec/06). Em Ajustes, a lista com seleção, offline. Cor de cada calendário da paleta do app, na ordem (Q337).

## Critérios de aceite

- Seleção offline sincroniza e converge entre dois aparelhos; LWW por campo.
- Calendário removido no Google some do app.
- Sem nenhum calendário selecionado, a Agenda fica vazia, sem erro (spec/12 caso 11).
- Isolamento entre contas e checks completos.
