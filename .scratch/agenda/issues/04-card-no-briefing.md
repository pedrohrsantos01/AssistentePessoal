# 04 · Card da Agenda no Briefing

Status: done
Blocked by: 03-eventos-e-aba-agenda.md

Origem: REQ-AGD-008, 011; spec/08 (prioridade "alta se houver evento hoje"); Q144, Q338.

## Escopo

Card com até 4 eventos de hoje ainda não encerrados (horário, título, local), destaque com contagem regressiva para o próximo em menos de 1 h, linha compacta de dia inteiro no topo fora do limite (Q338). "Hoje" no fuso do aparelho, com virada própria, independente do dia lógico de hábitos. Card some sem conexão, sem calendário selecionado ou sem eventos.

## Critérios de aceite

- Virada da meia-noite do aparelho reconstrói o card sem polling de minuto em minuto.
- Teste de componente e de domínio para limite, destaque e dia inteiro.
- Checks completos.

## Resultado (16/12/2026)

- **Domínio:** `features/agenda/domain/briefing.ts`. A função `agendaCard` monta o card no fuso do aparelho:
  - até 4 eventos com horário ainda não encerrados, por início;
  - destaque para o próximo que começa em até 1 h, com os minutos que faltam;
  - linha de dia inteiro, que inclui eventos de 24 h ou mais e fica fora do limite;
  - cancelados fora;
  - `null` quando não há nada hoje.

  `agendaCardChange` diz quando o card muda: um evento entra na hora anterior, começa ou termina, ou a contagem perde um minuto.
- **Jornada:** `state.agenda.card`. O relógio da jornada agenda o próximo redesenho para o menor entre a meia-noite do aparelho e `agendaCardChange`. Não há polling de minuto em minuto fora da contagem.
- **Briefing:** o provider `agenda.today` (módulo `agenda`, prioridade 100, oculto quando não há card) vem antes de hábitos e tarefas. "Ver agenda" abre a aba.
- **Testes:**
  - domínio: limite, dia inteiro, destaque, ausência do card e instantes de mudança;
  - componente: card oculto sem conexão ou sem evento hoje; quatro eventos com destaque e marca "A confirmar"; contagem redesenhada no minuto; nada agendado a cada minuto fora da contagem; virada da meia-noite do aparelho reconstruindo o card com o novo dia; e o link para a aba.

### Limites

- A API não mudou nesta issue, então `./gradlew check` não foi rodado de novo; o último, da issue 03, passou.
- Não rodou no Android (issue 06).

