# 04 · Hábitos binários a cada N dias

Status: ready-for-agent
Blocked by: none

Origem: [Q277/Q278](../../fase1-fatias/lacunas.md#rodada-17--hábitos-ampliados-e-primeiro-teste-interno-respondida-em-06122026), [REQ-HAB-002/003/006/007a/007b/008](../../../specs/02-habitos.md) e [REQ-GAM-009/011](../../../specs/04-gamificacao.md#4-ofensiva-streak). A base de agendas binárias em [dias fixos](03-habitos-em-dias-fixos.md) já está integrada.

## Escopo

Entregar a agenda por intervalo para hábitos binários no Android, da criação e edição offline à convergência entre aparelhos. Incluir as migrations e os contratos da fatia sobre `habit_rules.interval_days`, definido em [spec/00 §13.2](../../../specs/00-modelo-de-dados.md#132-hábitos-ampliados). O heatmap continua em REQ-HAB-009.

## Critérios de aceite

- Na criação e edição de hábito binário, a opção a cada N dias aceita somente inteiros de 2 a 365. O formulário e a API rejeitam valores fora da faixa. As agendas diária e de dias fixos continuam válidas.
- A primeira ocorrência é no dia lógico da vigência. Dado intervalo de três dias ancorado no dia 8, os dias devidos incluem 8, 11 e 14. Um registro no dia 9 preserva essas datas. Briefing, lembretes, ofensiva, marcos, Dia perfeito e o teto de XP usam a regra vigente no dia avaliado.
- Um retroativo em folga chega à API como registro binário e conta para a ofensiva global, sem XP de cumprimento nem avanço da ofensiva do hábito. Os registros em dias devidos continuam idempotentes, com reversão e restauração da concessão original.
- A edição de agenda preserva o histórico e vigora no próximo dia lógico após aceitação, respeitando o início do hábito e o desempate por revisão. A proposta offline e o histórico sobrevivem ao reinício e convergem após a sincronização. Uma regra alterada não reclassifica o dia de um retroativo anterior à vigência.
- Verificar criação e edição pela interface, projeção offline, push, pull e snapshot, migração de bases existentes, dois clientes e isolamento entre contas. Preservar o contrato legado da PWA. Registrar as evidências da jornada Android visível e os checks integrais do app e da API.

## Resultado

Concluída: sim, em 08/12/2026. Código, migration V19, contrato e testes automatizados prontos em 07/12/2026; jornada Android visível aprovada em 08/12/2026.

- App: `pnpm typecheck`, `pnpm lint` e `pnpm test` verdes (436 testes de domínio, 102 de componente). Cobertura nova em `app/test/habit-intervals.test.ts` (faixa 2–365, âncora por vigência, folga sem XP, lembrete no próximo dia devido) e no teste de componente de criação/edição por intervalo.
- API: `./gradlew check` verde em 08/12/2026, com 207 testes Java sem falhas (14 condicionados a aparelho) e 20 testes operacionais. `mobileIntervalHabitsConvergeThroughTheRealHttpApi` cobre dois clientes por HTTP, com reinício offline e restauração da concessão original. `intervalHabitsCountFromTheRuleAnchorAndTreatRestDaysAsActivityWithoutXp` cobre rejeição 400 fora da faixa, folga sem XP, edição de regra e isolamento entre contas.
- Contrato: rebuild idêntico e 170 fixtures válidas; validadores gerados do app inalterados.
- Android: `RuntimeTests.androidProductIntervalHabitsJourneyWorksOfflineAndConverges` passou no emulador `Pixel_9` (`emulator-5560`, Windows) com a API descartável no WSL, pelo driver `app/test/integration/android-habit-intervals.test.ts`, com o APK release `dev.ritmo.journeytest` reinstalado do zero. O driver cobriu: validação 2–365 com "Criar hábito" desabilitado; criação e marcação offline no dia devido (10 XP); proposta de novo intervalo offline que sobrevive ao reinício; sincronização com vigência no próximo dia lógico e convergência num segundo cliente; folga fora do Briefing e registro em folga sem XP. Alvos medidos: "Por intervalo" 108×44 dp e "Número de dias" 371×48 dp. Evidências em [docs/design/evidencias/2026-12-08/intervalos-android](../../../docs/design/evidencias/2026-12-08/intervalos-android/).
- Execução a partir do WSL: a JVM de teste precisa de `JAVA_TOOL_OPTIONS=-Djava.net.preferIPv4Stack=true`, pois o encaminhamento de `localhost` do Windows para o WSL não alcança o socket IPv6 mapeado que a JVM abre por padrão, e o `adb reverse` do emulador falha sem a flag. `RITMO_ADB` deve repetir a chamada quando o relay de interop do WSL falhar (`UtilAcceptVsock ... accept4 failed 110`). `emulatorClockAheadMillis` passou a descartar o stderr. Na primeira tentativa, a base local da instalação antiga do emulador (21/11) não abriu (`local_migration_failed`). As atualizações lineares de 0000–0006 para a versão atual passaram localmente, então a falha foi atribuída a uma base de build de pré-visualização divergente. A instalação limpa resolveu, como o `-FreshTestInstall` do script.
