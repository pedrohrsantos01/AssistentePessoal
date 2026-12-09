# 07 · Arquivar e reativar hábitos

Status: ready-for-agent
Blocked by: none

Origem: [REQ-HAB-007](../../../specs/02-habitos.md#req-hab-007--editar-e-arquivar-hábito), Q134, [spec/06](../../../specs/06-sincronizacao.md) (`habit.patchMetadata` com `archivedAt`) e [Q297–Q302](../../fase1-fatias/lacunas.md#rodada-20--arquivamento-de-hábitos-respondida-por-pedro-em-09122026-todas--recomendação). O [histórico do hábito](06-detalhe-e-heatmap.md) já está integrado.

## Escopo

Entregar no Android o arquivamento e a reativação de hábitos, offline e sincronizados, com migration e contrato de `habits.archived_at` e `habits.series_start_day_key`. Hábito negativo e banner de fuso ficam fora.

## Critérios de aceite

- A edição oferece "Arquivar hábito" ao lado de Excluir, sem confirmação. A gestão mostra um aviso com Desfazer (Q300). O hábito some do Briefing e da lista ativa, os lembretes são cancelados e o XP e o histórico ficam preservados.
- A gestão tem a seção Arquivados. Cada arquivado abre o histórico só para leitura e oferece Reativar e Excluir (Q299). A ofensiva fica congelada e não consome proteção enquanto o hábito está arquivado.
- O título único vale só entre ativos (Q134). Reativar com título em uso pede um novo título, com aviso, e só reativa com título livre (Q298).
- Reativar grava `series_start_day_key` com o dia lógico do aceite (Q301). A ofensiva atual recomeça nesse dia, o recorde anterior fica preservado e a janela de retroativo começa nele (Q302). Um registro feito offline antes do arquivamento continua aceito.
- Verificar migration sobre base existente, push, pull, snapshot, dois aparelhos, offline e reinício, isolamento entre contas e o contrato legado da PWA. Registrar os checks integrais e a jornada Android visível na issue.

## Resultado

Concluída: sim, em 09/12/2026.

- API: a V22 cria `habits.archived_at` e `habits.series_start_day_key` e restringe o título único aos ativos. Em `habit.patchMetadata`, `archivedAt` arquiva no instante do cliente. `archivedAt: null` reativa: a reativação recusa `title_unavailable` com título em uso, aceita um novo título no mesmo patch e grava o dia lógico do aceite. `dueSchedule` com o fuso do perfil tira os dias devidos a partir do arquivamento e da lacuna antes da nova série. A série reiniciada usa a chave `habit@S` em atividade, proteções, marcos e recorde (`gamification.Series`), e cada marco continua pago uma vez por hábito. O teto diário não conta arquivados. A PWA legada não recebe o hábito, e a web recusa o patch com `archivedAt`.
- Contrato: `archivedAt` no patch e `archivedAt`/`seriesStartDayKey` opcionais no hábito. 193 exemplos válidos.
- App: a projeção local trata arquivamento e reativação, inclusive o início provisório da série no dia da apresentação. O hábito arquivado sai do Briefing e dos lembretes, e a ofensiva congela no dia anterior ao arquivamento. A edição tem "Arquivar hábito", com Desfazer local de 5 s no padrão da Q98. A gestão tem a seção Arquivados. O histórico do arquivado é só de leitura e oferece Reativar, com título novo quando o atual está em uso, e Excluir. Depois de reativar, o retroativo só alcança dias a partir da nova série. Com apenas arquivados, o Briefing mostra o estado vazio.
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (450 testes de domínio, 108 de componente). `./gradlew check` com 199 testes Java aprovados, nenhuma falha e 20 operacionais. Os testes de base antiga passaram a aplicar a V22.
- Cobertura nova: `app/test/habit-archive.test.ts` (Briefing, lembretes, ofensiva congelada, reativação offline e datada pelo servidor, recorde preservado), o teste de componente de Desfazer, Arquivados, título livre e reativação com novo título, e `RuntimeTests.archivedHabitsFreeTheirTitleAndAReactivationStartsASeriesThatNeverJoinsTheOldOne` (título liberado, recusa e reativação, série que não se junta à anterior mesmo com uma folga de um dia, isolamento entre contas).
- Android: `RuntimeTests.androidProductHabitArchiveJourneyReactivatesWithANewSeries` passou em 09/12/2026 no emulador `Pixel_9`, com `dev.ritmo.journeytest` reinstalado, pelo driver `app/test/integration/android-habit-archive.test.ts`. A jornada cobriu o Desfazer local, o arquivamento offline preservado após reinício, o Briefing vazio, o histórico só de leitura com ofensiva congelada em 3 dias, a convergência com título livre, a reativação com título em uso e a nova série (ofensiva 0, recorde 3). As tentativas anteriores pararam por diálogos de ANR do próprio emulador, pela janela de 5 s vencida no emulador lento e por um passo do driver, e revelaram o texto do Briefing com só arquivados, que foi corrigido. Evidências em [docs/design/evidencias/2026-12-09/arquivamento-android](../../../docs/design/evidencias/2026-12-09/arquivamento-android/).
- Ambiente: o registro `WSLInterop` some com o WSL ligado mesmo com `/etc/binfmt.d/WSLInterop.conf`; a causa não foi identificada.
