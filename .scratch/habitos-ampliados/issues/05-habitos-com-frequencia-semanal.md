# 05 · Hábitos binários com meta de N vezes por semana

Status: ready-for-agent
Blocked by: 04-habitos-em-intervalos.md

Origem: [REQ-HAB-002 e REQ-HAB-007a](../../../specs/02-habitos.md#req-hab-002--agendas-suportadas), [REQ-GAM-002/003a/009](../../../specs/04-gamificacao.md), Q279–Q281, Q284, Q285 e [Q286–Q289](../../fase1-fatias/lacunas.md#rodada-18--frequência-semanal-respondida-por-pedro-em-08122026-todas--recomendação).

## Escopo

Entregar a agenda semanal para hábitos binários no Android, com regra versionada, projeção local, sincronização, ofensivas, marcos semanais e aplicação das regras de XP. A ordem das issues segue a entrega de uma fatia por vez. O detalhe do hábito e o registro retroativo pelo heatmap seguem em REQ-HAB-009.

## Critérios de aceite

- O formulário e a API aceitam N inteiro de 1 a 6 (Q286).
- O recorte usa a semana lógica de segunda a domingo e preserva a vigência de Q29. O Briefing mostra o hábito diariamente até atingir a cota e depois o recolhe. Registros extras são aceitos sem XP adicional. O item recolhido mostra o progresso da semana e continua tocável para registrar ou desfazer o dia de hoje (Q289). A ofensiva semanal soma a semana corrente ao atingir a cota e não quebra antes do fim da semana (Q288). Os lembretes param após a cota até a próxima segunda-feira lógica (Q287).
- A primeira semana parcial de um hábito recém-criado aceita registros e XP. A avaliação de ofensiva e marcos começa na primeira semana lógica completa.
- Os primeiros N cumprimentos válidos elegíveis para XP seguem a ordem de aceite no servidor. Um retroativo recebido depois mantém as concessões anteriores. A meta semanal fica fora dos pré-requisitos de Dia perfeito.

- Dado um hábito de três vezes por semana com três cumprimentos premiados e um extra, desfazer um premiado reverte apenas sua concessão e preserva sua vaga. O extra segue sem XP. Refazer o cumprimento original restaura o mesmo prêmio sem debitar novamente o teto.
- Contar o hábito semanal no teto diário de XP em todos os dias lógicos em que estiver ativo, inclusive após concluir a meta semanal. Verificar separadamente a exclusão da meta semanal dos pré-requisitos de Dia perfeito.
- Criar e registrar pela interface offline, reabrir e sincronizar. Uma edição que entra, sai ou muda a frequência semanal só vigora na próxima segunda-feira lógica após aceitação. Preservar o histórico e convergir em dois aparelhos, incluindo o reenvio de operações e um retroativo recebido depois de outros cumprimentos.
- Verificar migrations sobre base existente, push, pull, snapshot, isolamento entre contas, lembretes nos termos de REQ-HAB-008 e o contrato legado da PWA. Registrar os checks integrais e a jornada Android visível na issue.

## Resultado

Concluída: sim, em 09/12/2026.

- Decisões: Q286–Q289 respondidas por Pedro em 08/12/2026 e registradas em spec/02, spec/04 e no registro de lacunas.
- API: a V20 acrescenta `habit_rules.times_per_week` (1 a 6). Mudanças que entram, saem ou alteram a cota semanal vigoram na segunda-feira lógica seguinte ao aceite. `HabitChanged` informa a cota e os outros dias da semana, e a Gamification concede XP só às primeiras N decisões `granted`. Uma decisão concedida continua ocupando a vaga depois de desfeita. O cumprimento extra recebe `xpDecision` com `limit_reached`, sem concessão, e não altera o contrato legado da PWA. Os marcos `weeks_4/13/52` pagam 50/200/500 XP, avaliados a partir da primeira semana completa. O hábito semanal fica fora da série diária, da proteção e do Dia perfeito, e continua no teto diário em todos os dias ativos (Q285).
- App: o formulário oferece "Por semana", com escolha de 1× a 6×, e mostra o aviso da regra de segunda-feira na edição. As vagas de XP também são calculadas offline, na ordem local até a decisão do servidor, e `todayXp` passou a vir do XP projetado por dia. O Briefing mostra o progresso da semana e recolhe o item tocável ao cumprir a cota (Q289). O extra aparece como "Feito · sem XP", sem o aviso do teto diário. A ofensiva é contada em semanas (Q288), e os lembretes param após a cota até a segunda-feira (Q287).
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (444 testes de domínio, 105 de componente). `./gradlew check` passou com 214 testes Java sem falhas (17 condicionados a aparelho) e 20 operacionais. Contrato com 183 exemplos válidos.
- Cobertura nova: `app/test/habit-weekly.test.ts`; testes de componente de criação, edição e item recolhido; `RewardPolicyTests` para marcos semanais e Dia perfeito; `RuntimeTests.weeklyQuotaGrantsTheFirstSlotsInAcceptanceOrderAndReservesAnUndoneSlot`, que cobre vagas, extra, retroativo tardio, desfazer e refazer, vigência na segunda e isolamento entre contas; `mobileWeeklyHabitsConvergeThroughTheRealHttpApi` (`app/test/integration/habit-weekly.test.ts`), com dois aparelhos, ordem de aceite entre eles, reinício offline e snapshot. Os testes de base antiga (V4/V6) passaram a aplicar a V20.
- Android: `RuntimeTests.androidProductWeeklyHabitsJourneyWorksOfflineAndConverges` passou em 09/12/2026 no emulador `Pixel_9`, com o pacote `dev.ritmo.journeytest` reinstalado, pelo driver `app/test/integration/android-habit-weekly.test.ts`. A primeira execução mostrou o aviso de teto diário no extra semanal. A correção foi feita e a jornada foi refeita com a checagem de ausência do aviso. Alvos medidos: "Por semana" 102×44 dp e cada escolha 44×44 dp. Evidências em [docs/design/evidencias/2026-12-09/semanal-android](../../../docs/design/evidencias/2026-12-09/semanal-android/).
- Fora deste recorte: a interface não exibe os marcos semanais além do XP concedido, e o detalhe e o heatmap seguem em REQ-HAB-009.
