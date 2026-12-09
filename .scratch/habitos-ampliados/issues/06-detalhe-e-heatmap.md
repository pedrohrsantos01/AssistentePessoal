# 06 · Detalhe do hábito, heatmap e registro retroativo

Status: ready-for-agent
Blocked by: none

Origem: [REQ-HAB-009 e REQ-HAB-006](../../../specs/02-habitos.md#req-hab-009--histórico-e-estatísticas), Q135, Q136, Q261 e [Q290–Q296](../../fase1-fatias/lacunas.md#rodada-19--detalhe-do-hábito-e-heatmap-respondida-por-pedro-em-09122026-todas--recomendação). Agendas de [dias fixos](03-habitos-em-dias-fixos.md), [intervalo](04-habitos-em-intervalos.md) e [frequência semanal](05-habitos-com-frequencia-semanal.md) já integradas.

## Escopo

Entregar no Android a tela de detalhe do hábito, aberta pela gestão, com heatmap de 12 meses, taxa de cumprimento, ofensiva atual e recorde, e o registro retroativo dos últimos 7 dias, offline e sincronizado. Incluir a migration e o contrato de `habit_streaks` (Q135). Arquivamento, hábito negativo e banner de fuso ficam fora.

## Critérios de aceite

- A gestão abre o detalhe de cada hábito por um botão próprio (Q296). O detalhe mostra título, agenda vigente, ofensiva atual (local, janela de 400 dias), recorde e taxa de cumprimento, com estados de carregando, vazio e erro.
- Heatmap (Q294): grade compacta de 12 meses, só de leitura, que distingue dia cumprido, dia devido não cumprido, dia não devido (folga), registro em folga e dias antes do início ou no futuro. Cada mês tem descrição acessível com o total cumprido. Quantitativo parcial aparece como parcial.
- Faixa dos últimos 7 dias em células de 44 pt (Q294). Em hábito binário, tocar marca ou desfaz o dia, respeitando REQ-HAB-004a, a janela de 7 dias (REQ-HAB-006), o início do hábito e a ausência de futuro. Em quantitativo, abre a folha de quantidade daquele dia com a meta vigente (Q293).
- O retroativo recalcula ofensiva e XP no dia de destino, com teto do `day_key` de destino, folga sem XP (Q278), vagas semanais (Q280/Q284) e convergência entre aparelhos.
- Taxa (Q291/Q292): sobre dias devidos nos 12 meses a partir do início; em `times_per_week`, sobre semanas completas avaliadas que atingiram a cota. O período em aberto entra só se cumprido.
- Recorde (Q135/Q295): `habit_streaks.longest_streak` materializado no servidor, na unidade da agenda vigente, entregue por push, pull e snapshot. O contrato legado da PWA não recebe a entidade.
- Verificar migration sobre base existente, isolamento entre contas, dois clientes, offline e reinício. Registrar os checks integrais e a jornada Android visível na issue.

## Resultado

Concluída: sim, em 09/12/2026.

- API: a V21 cria `habit_streaks` com RLS. `HabitRecords` recalcula o recorde junto da gamificação, em dias (série diária com proteções) ou semanas (cota semanal), conforme a agenda vigente. O recorde segue pelo canal de recompensas no pull, no push e no snapshot, e `Entity.key` passou a conhecer `habitStreak`. O contrato legado da PWA não recebe a entidade.
- Contrato: entidade `HabitStreak` e exemplos de pull, snapshot e recusa. 187 exemplos válidos.
- App: migration SQLite 0008 aceita `habitStreak` no cache canônico. `history.ts` reúne estados do dia, grade de 53 semanas, totais por mês e taxa (Q291/Q292). `AccountStore.habitDetail`/`habitQuantityOn` e `Journey.toggleDay` registram dias passados dentro da janela de 7 dias, inclusive folgas (Q278), e a folha de quantidade aceita um dia (Q293). A tela `HabitDetail` mostra ofensiva, recorde (o maior entre o servidor e a série local), taxa, a faixa de 7 dias em células de 44 pt e a grade só de leitura com descrição por mês (Q294). Na gestão, o botão "Histórico de X" abre o detalhe (Q296).
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (448 testes de domínio, 105+2 de componente). `./gradlew check` com 198 testes Java aprovados, 18 condicionados a aparelho e 20 operacionais. O teste de recuperação operacional fixava 10 revisões no snapshot e passou a esperar 14: os recordes publicados somam quatro mudanças de servidor. Passou duas vezes seguidas.
- Cobertura nova: `app/test/habit-history.test.ts`, `app/test/components/habit-detail.test.tsx` (abertura pela gestão, retroativo binário e quantidade num dia passado), `RuntimeTests.habitRecordsAreMaterializedInTheUnitOfTheRuleInForceAndOnlyForTheirAccount` (dias e semanas, ausência fora do canal de recompensas e isolamento entre contas) e o recorde chegando pela sincronização em `app/test/integration/habit-weekly.test.ts`.
- Android: `RuntimeTests.androidProductHabitHistoryJourneyRecordsRetroactivelyAndConverges` passou em 09/12/2026 no emulador `Pixel_9`, com `dev.ritmo.journeytest` reinstalado, pelo driver `app/test/integration/android-habit-history.test.ts`. A jornada cobriu a abertura pela gestão, o heatmap acessível, um dia fora do período desabilitado, o retroativo offline preservado após reinício, a convergência e o recorde de 3 dias vindo do servidor, a taxa de 100% e a quantidade num dia passado. Célula do dia medida em 45×44 dp. Evidências em [docs/design/evidencias/2026-12-09/historico-android](../../../docs/design/evidencias/2026-12-09/historico-android/).
- Ambiente: a interop do WSL ficou persistente com `/etc/binfmt.d/WSLInterop.conf`, criado por Pedro.
