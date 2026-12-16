# 14 · Corrigir tipo e unidade antes do primeiro registro

Status: done
Blocked by: none

Origem: [REQ-HAB-007](../../../specs/02-habitos.md#req-hab-007--editar-e-arquivar-hábito), Q130, Q321 (fatia de acabamento) e Q323–Q326 ([rodada 22](../../fase1-fatias/lacunas.md)).

## Escopo

Permitir, na edição de um hábito sem registros, trocar o tipo e a unidade, offline e sincronizado. Banner de fuso e ação rápida para quantitativo ficam fora.

## Critérios de aceite

- A edição libera tipo e unidade enquanto não há registro e explica que os dias anteriores não contam. Com registro, mesmo desfeito ou recebido com o formulário aberto, tipo e unidade ficam fixos (Q324).
- O novo tipo aparece na hora no aparelho, offline e depois de reiniciar. A série começa no dia lógico da aceitação, e o que foi registrado no novo tipo antes dela continua valendo (Q323).
- "Evitar" sem registro pode mudar; recorde e XP de marcos ficam (Q325).
- O servidor recusa a correção quando já existe registro, e o app oferece "Arquivar e criar outro" (Q130).
- Um registro do tipo ou da unidade anterior que chega depois é recusado e explicado nas pendências (Q326).
- Migration sobre base existente, `specs/00` e contrato no mesmo commit, isolamento entre contas e contrato legado da PWA preservado.

## Resultado

Implementação concluída em 13/12/2026. Jornada Android aprovada em 14/12/2026.

- Migration `V25__correct_habit_type.sql`. Contrato: comando `habit.correctType`, campos `typeStartDayKey` e `typeRevision` em `habit`, recusas `habit_type_locked` e `habit_type_changed`.
- Servidor: `habit_rules` continua imutável; as versões anteriores à correção são ignoradas pela revisão. `habit_streaks.kept_days` conserva o recorde em dias.
- App: edição com tipo e unidade liberados, aviso na tela, correção não enviada substituída pela seguinte, e "Arquivar e criar outro" nas pendências.
- Testes novos: domínio e jornada (`habit-type-correction.test.ts`), componente (`habit-type-correction.test.tsx`), V24→V25 com base populada, regras e isolamento entre contas em `RuntimeTests`, recusa na web legada e dois aparelhos contra a API HTTP real, nas duas ordens de chegada (`test/integration/habit-type-correction.test.ts`).
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (483 testes de domínio, 482 aprovados e 1 ignorado; 114 de componente). `./gradlew check`: 243 testes Java, 222 aprovados, nenhuma falha e 21 condicionados a emulador ou navegador, não executados nesta máquina. `validate.py`: 216 fixtures.
- Na primeira execução do `check`, `OperationalSchedulingTests` falhou: a consulta ao timer do monitor caiu na virada do minuto, quando ele disparava. Esta issue não altera esse código. O teste passou isolado e na segunda execução completa. A corrida é a causa provável, não comprovada, e o teste não foi alterado.
- Jornada Android: `app/test/integration/android-habit-type-correction.test.ts`, executada por `RuntimeTests.androidProductHabitTypeCorrectionJourneyWorksOfflineAndConverges` no emulador Pixel_9 (API 35) do Windows, com a API descartável na VPS e instalação nova do APK. As sete fases passaram: tipo corrigido offline, unidade corrigida depois de reiniciar, primeiro registro fixando o tipo, sincronização, correção recusada, "Arquivar e criar outro" e registro atrasado recusado. As [dez capturas](../../../docs/design/evidencias/2026-12-14/tipo-android) foram conferidas.

Limites:

- A jornada usa um emulador e um segundo aparelho simulado pela API. Não houve teste em aparelho físico.
- Defeito visual anterior a esta issue, corrigido em 16/12/2026: na edição de hábito quantitativo, o texto de vigência ao lado de "Meta diária" passava da borda direita e ficava cortado (captura 04 de 14/12 e `2026-12-11/quantitativo-android/09-edicao-com-vigencia.png`). Agora o texto auxiliar de qualquer campo quebra a linha; a jornada confere a largura no emulador ([captura](../../../docs/design/evidencias/2026-12-16/legenda-android/04-tipo-fixo.png)).
- Como os dias anteriores deixam de ser devidos, um dia passado em que só este hábito faltava pode virar Dia perfeito, como já ocorre ao excluir um hábito.
- Em "Arquivar e criar outro", o que foi registrado offline no tipo recusado não passa para o hábito novo; fica nas pendências para revisão.
- O recorde em dias não aparece enquanto o hábito está em "vezes por semana", que conta em semanas (Q295).
