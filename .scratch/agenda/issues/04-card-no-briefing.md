# 04 · Card da Agenda no Briefing

Status: ready-for-agent
Blocked by: 03-eventos-e-aba-agenda.md

Origem: REQ-AGD-008, 011; spec/08 (prioridade "alta se houver evento hoje"); Q144, Q338.

## Escopo

Card com até 4 eventos de hoje ainda não encerrados (horário, título, local), destaque com contagem regressiva para o próximo em menos de 1 h, linha compacta de dia inteiro no topo fora do limite (Q338). "Hoje" no fuso do aparelho, com virada própria, independente do dia lógico de hábitos. Card some sem conexão, sem calendário selecionado ou sem eventos.

## Critérios de aceite

- Virada da meia-noite do aparelho reconstrói o card sem polling de minuto em minuto.
- Teste de componente e de domínio para limite, destaque e dia inteiro.
- Checks completos.
