# Fatia — Briefing completo

Status: em andamento (20/12/2026). Branch `feat/briefing-completo`.

Fonte: `specs/08-briefing.md` (REQ-BRF-004, 005b, 006, 007 e edge cases §7) e Rodada 28 de `.scratch/fase1-fatias/lacunas.md` (Q361–Q364 / G281–G284). Pedro aprovou as opções recomendadas em 19/12/2026 e mandou seguir em 20/12/2026.

## Já existe

Registro de providers com error boundary por card (`app/src/features/briefing/providers.tsx`), saudação com ofensiva global e nível, hábitos e tarefas marcáveis no card, Agenda de hoje com aviso de reconexão, "Bom te ver de volta", banner de fuso e lembrete de ofensiva.

## O que esta fatia entrega

1. **Ordem e ocultação dos cards (REQ-BRF-004, Q146, G281).**
   - `users.briefing_layout` (V33): lista ordenada `{card, hidden}`, sincronizada pelo `profile.patch` como um campo só (LWW). `null` = ordem automática.
   - Sem ajuste, a ordem é a automática, por prioridade. Depois que a pessoa reordena, a ordem dela fica fixa e a prioridade só decide se o card aparece (`null` = não aparece agora).
   - "Voltar à ordem automática" grava `null`.
   - Configuráveis: `agenda.today`, `habits.today`, `tasks.today`, `day.closing` e `day.off`. A saudação e os avisos ficam sempre no topo e fora da configuração: banner de fuso, reconexão da Agenda, "Bom te ver de volta", aviso de proteção de ofensiva, desfazer recaída e aviso de notificação negada.
   - Um card que não está na lista (de um módulo que chega depois) entra no fim da parte visível. O primeiro registro de um card repetido vale.
   - O app ignora, sem erro, um id que não conhece.
2. **Fechamento do dia (REQ-BRF-005b, Q147, G282).**
   - Aparece a partir das 21:00 civis do perfil, no dia civil do dia lógico corrente, e some na virada do dia lógico.
   - Só aparece se tudo o que era devido foi feito:
     - hábitos pela regra do Dia perfeito: `times_per_week` fica de fora; negativo devido só conta com `resisted` explícito; quantitativo precisa da meta atingida; folgas de `weekdays`/`interval` não contam;
     - tarefas com prazo nesse dia concluídas.
   - Tarefas atrasadas de dias anteriores não bloqueiam.
   - Conteúdo: resumo do dia (hábitos e tarefas feitos) e o XP ganho no dia lógico.
3. **Card de folga (spec/08 §7 item 3, G282).**
   - Aparece quando nada é devido: nenhum hábito devido no dia lógico, nenhuma tarefa aberta com prazo hoje ou atrasada e nenhum evento hoje.
   - O tom é neutro, sem sugerir improdutividade.
   - Ocupa o lugar do estado "nenhum hábito devido" do card de hábitos.
   - Uma conta sem nenhum hábito ativo continua com o card de primeiro uso.
4. **Primeiro uso (spec/08 §7 item 1).** Sem nada cadastrado, o card de boas-vindas traz três ações: criar hábito, adicionar tarefa e conectar a Agenda (esta só quando a Agenda ainda não está conectada).
5. **Limite de cards (spec/08 §7 item 6).** Mais de 7 cards configuráveis elegíveis: mostra 7 e o botão "Ver mais".
6. **Briefing matinal (REQ-BRF-006/007, Q148, G283, G284).**
   - `users.briefing_time` (V33): padrão 07:00; `null` = desligado. Ajustes tem um interruptor e a escolha do horário, como o lembrete de ofensiva.
   - Uma notificação local, só para a próxima ocorrência do horário, em uma vaga reservada do teto de 64.
   - Reagendada a cada abertura, sync e mudança local.
   - Canal privado (padrão G264). O toque abre o Briefing.
   - O texto é a manchete do card de maior prioridade naquele dia: evento > tarefas > hábitos.
   - Dia sem evento, tarefa ou hábito devido não gera notificação (G284). Sem permissão de notificação, nada é agendado.
   - O silêncio noturno não se aplica (Q116).

## Contrato e servidor

- `contracts/primeiro-marco`: `BriefingCardId` (`modulo.nome`, até 64), `BriefingLayoutItem`, `BriefingLayout` (1–32 itens); `briefingLayout` e `briefingTime` no `PatchProfileCommand` e no `AccountProfile`.
- V33: as duas colunas, com checks e grants para `ritmo_domain`. A web (PWA pausada) não recebe os campos novos.
- A exclusão de conta zera os dois campos.

## Fora desta fatia

Card de consentimento de analytics (fatia Telemetria), cards da Fase 2 e pull-to-refresh de cards de rede.
