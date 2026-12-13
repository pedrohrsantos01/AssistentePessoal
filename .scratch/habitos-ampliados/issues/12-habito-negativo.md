# 12 · Hábito negativo

Status: done
Blocked by: 09-unificar-regra-de-dia-devido.md; 10-instante-da-reativacao.md

Origem: [REQ-HAB-012](../../../specs/02-habitos.md#req-hab-012--hábito-negativo), Q133, Q282, R5-Q21, Q310–Q316 e Q319 (rodada 21 de [lacunas.md](../../fase1-fatias/lacunas.md)); [spec/04](../../../specs/04-gamificacao.md) (XP `resisted`, REQ-GAM-010/011, Dia perfeito); [spec/00](../../../specs/00-modelo-de-dados.md) §12 (representação de `resisted`/`relapse`).

## Escopo

Entregar no Android o tipo `negative`, offline e sincronizado, com migration, contrato, domínio no app e no servidor, telas e jornada visível. Hoje nenhum código trata esse tipo.

## Critérios de aceite

- Criação com tipo negativo e só agenda diária; o formulário esconde as outras agendas (Q310). Tipo fixo após o primeiro registro (Q130).
- Registro do dia: `resisted` (10 XP, teto respeitado) ou `relapse`, exclusivos, vale a última ação; recaída depois de `resisted` mantém o XP (Q133). A ausência de registro não dá XP nem conta para a global (R5-Q21).
- Ofensiva do hábito avança na virada sem recaída; o dia da criação conta, dias anteriores não (Q314). Recaída zera e não é coberta por proteção (REQ-GAM-011). Recaída retroativa quebra a série naquele dia, com o recorde preservado se maior (Q316). Mesma regra no app e no servidor.
- Dia perfeito exige `resisted` explícito para negativo devido (Q282).
- Briefing: "Resisti hoje" e "Tive uma recaída"; recaída sem confirmação, com aviso e Desfazer de 5 s e sem texto de julgamento (Q312). Depois de resisti, o item recolhe; depois de recaída, mostra "Recaída registrada" com ofensiva 0; tocar reabre as duas opções (Q315).
- Histórico: dia passado sem registro conta como cumprido com estado "sem recaída", distinto de "resisti"; hoje só conta após a virada ou com `resisted` (Q311). Retroativo de 7 dias com os dois estados (Q312). Arquivamento e nova série funcionam como nos outros tipos.
- Lembretes: até três horários, texto neutro "Como foi hoje com <título>?", sem tocar no dia com registro explícito (Q313).
- Migration sobre base existente, `specs/00` no mesmo commit, contrato com exemplos, push, pull, snapshot, dois aparelhos, offline e reinício, isolamento entre contas e contrato legado da PWA preservado.
- Testes: domínio (`streak.test.ts` com hábito negativo, conforme spec/04), componente, HTTP e jornada Android visível.
- Checks integrais: `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check`.

## Resultado

Concluída: sim, em 13/12/2026.

- Q319 (13/12/2026): a recaída registrada conta para a ofensiva global, os registros de hábito e os dias ativos, sem XP.
- Migration `V24__negative_habits.sql`, com `specs/00` atualizado. Contrato: `habitType: "negative"`, comando `habit.recordNegative`, `habitDay.status` e `habit.previousArchivedAt`.
- Servidor: última ação do dia em vigor; só `resisted` em dia devido decide XP, e a recaída não o reverte. Marcos e recorde do negativo usam os dias sem recaída. Um comando de outro tipo no mesmo hábito é recusado. A web legada não recebe o tipo e recusa o comando.
- App: terceiro tipo "Evitar" no formulário, sem outras agendas; as duas respostas no Briefing e no histórico; Desfazer de 5 s; estado "sem recaída"; lembrete neutro sem ação rápida, cujo toque abre o Briefing.
- Defeito anterior corrigido junto, por usar o mesmo mecanismo do Desfazer: um arquivamento ainda na janela de 5 s podia chegar à conta seguinte após a troca de conta. Agora é descartado na troca e ao fechar, com teste.
- Testes novos: domínio (`negative-habits.test.ts`, `streak.test.ts`, `achievements.test.ts`), componente (`habit-negative.test.tsx`), V23→V24 com base populada, regra de prêmios, isolamento entre contas, web legada e dois aparelhos contra a API HTTP real (`habit-negative.test.ts`).
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (468 testes de domínio, 467 aprovados e 1 ignorado; 111 de componente). `./gradlew check`: 235 testes Java, 214 aprovados, nenhuma falha e 21 condicionados a emulador ou navegador, não executados nesta máquina. `validate.py`: 206 fixtures.
- Android: `RuntimeTests.androidProductNegativeHabitsJourneyWorksOfflineAndConverges` passou em 13/12/2026 no emulador `Pixel_9` (`emulator-5560`, API 35, Windows), com a API descartável na VPS e o APK release `dev.ritmo.journeytest` compilado do `47b3f84` e instalado do zero. JUnit: `tests="1" skipped="0" failures="0"`, em 246 s.
  - Fases aprovadas: criação offline, "Resisti hoje" com 10 XP, recaída com Desfazer e XP mantido, reinício offline, saída do app na janela de Desfazer, convergência com um segundo cliente, resposta vinda do outro cliente e histórico.
  - Q320: o processo foi encerrado 1,8 s depois do toque, e a recaída estava gravada ao reabrir.
  - Alvos medidos (mínimo de 44 dp = 115 px): as duas respostas no Briefing têm 115 px de altura, e o dia no histórico tem 119×116 px.
  - Evidências: dez capturas em [negativo-android](../../../docs/design/evidencias/2026-12-13/negativo-android/).
  - As duas primeiras tentativas falharam no driver, não no app. A saída de `dumpsys input_method` passou do limite de 1 MB do Node; o filtro agora roda no aparelho, nos oito drivers de hábito. Cada leitura de tela leva cerca de 2,5 s, e o driver fazia duas antes de procurar o aviso de 5 s; o aviso e o novo estado agora são conferidos na mesma leitura.
- Os achados da revisão independente estão na [issue 13](13-corrigir-achados-da-segunda-revisao.md). O roteiro de execução com a VPS está no [README do app](../../../app/README.md#jornadas-com-a-api-na-vps-e-o-emulador-no-windows).

Limites:

- Só o último arquivamento é conhecido (Q309): os dias de uma pausa anterior a ele aparecem como dias sem recaída.
- O recorde já materializado não diminui com recaída retroativa, nem com recaída no mesmo dia depois de "Resisti hoje".
- A ofensiva atual é calculada na janela de 400 dias (Q135).
