# Fatia — Briefing completo

Status: app implementado em 20/12/2026, sobre o contrato e o servidor do commit 1129024. Branch `feat/briefing-completo`. Falta o aceite no Android.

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
4. **Primeiro uso (spec/08 §7 item 1).** Sem nada cadastrado, o card de boas-vindas sugere criar hábito e adicionar tarefa. Pela Q334, o Briefing não convida a conectar a Agenda; a terceira ação, decidida por Pedro em 20/12/2026, cria em um toque o hábito sugerido "Beber água".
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

## Feito no app (20/12/2026)

1. **Ordem e ocultação.** Regra pura em `app/src/features/briefing/domain/layout.ts` (`arrangeCards`, `moveCard`, `setCardHidden`). `BriefingCards` separa os avisos fixos (`pinned`: fuso, "Bom te ver de volta", reconexão da Agenda) dos cards configuráveis. Ajustes ganha a seção "Briefing" com a tela "Organizar cards": subir, descer, interruptor de mostrar por card e "Voltar à ordem automática" (só com ordem salva). Cada mudança grava a lista inteira por `profile.patch` local, como `streakReminderTime`. Ao reescrever a lista, ids desconhecidos ficam onde estavam, e a lista nunca passa de 32 itens.
2. **Fechamento do dia.** `dayClosing` em `domain/day.ts`. O card mostra os hábitos e as tarefas feitos e o `todayXp` da projeção local (XP do dia lógico). A Journey agenda um redesenho para as 21:00.
3. **Folga.** `isDayOff` em `domain/day.ts`. Quando vale, o card de hábitos sai e o `day.off` entra no lugar dele. Se ainda houver tarefa devida ou evento, continua o aviso "nenhum hábito devido".
4. **Primeiro uso.** Três ações: "Criar primeiro hábito", "Começar com “Beber água”" e "Adicionar tarefa" (abre Tarefas com o campo de criação em foco). O convite à Agenda foi retirado na revisão (20/12/2026) porque contrariava a Q334; a sugestão cria o hábito em um toque (Pedro, 20/12/2026).
5. **Limite.** No máximo 7 cards configuráveis na tela. Os outros ficam atrás do link "Ver mais N cards". Os avisos fixos não contam.
6. **Briefing matinal.** Ajustes tem o interruptor e o horário. O planejador (`core/notifications/plan.ts`) cria o tipo `briefing` só para a próxima ocorrência, e a manchete sai de `domain/headline.ts`. O aviso usa o canal `briefing-private` e, ao ser tocado, abre o Briefing. Ele é reagendado pela mesma reconciliação dos outros lembretes.

### Escolhas de implementação

- **Vaga reservada.** O teto passa a 40 hábitos + 23 tarefas + 1 briefing; a vaga do briefing saiu das tarefas. Ela fica com o briefing e só volta às tarefas quando não há briefing a agendar. O lembrete de ofensiva continua usando só vaga livre.
- **Um por dia.** Um briefing entregue guarda a data dele. Se a pessoa muda o horário depois disso, o próximo fica para o dia seguinte (REQ-BRF-007).
- **Manchete.** Vale o próximo evento com horário a partir do momento do aviso. Sem esse evento, vale o primeiro evento de dia inteiro. Evento que já começou não entra. "Tarefas para hoje" conta as abertas com prazo na data e as atrasadas, como o card de tarefas. "Hábitos para hoje" conta os devidos no dia lógico que ainda não foram feitos e cuja meta semanal ainda não foi atingida.
- **Perfil antigo.** Perfil guardado antes da V33, sem o campo, usa 07:00, o padrão que a V33 deu a todas as contas. O nulo continua sendo a escolha de desligar.
- **Fechamento e folga juntos.** O fechamento exige pelo menos um hábito devido ou uma tarefa com prazo no dia. Sem isso, o dia é de folga. Quando o fechamento aparece, a folga não aparece.
- **Prioridades.** `day.closing` 120 e `day.off` 100, ao lado de Agenda, Hábitos e Tarefas (100) e de Tarefas sem nada devido (10).
- **Q334.** O Briefing não convida a conectar a Agenda, nem no primeiro uso. A terceira ação do spec/08 §7 item 1 é a sugestão de hábito em um toque (Pedro, 20/12/2026).
- **Aviso de permissão negada.** Em Ajustes, ele aparece uma vez só, junto do horário que acabou de ser salvo (briefing ou ofensiva).
