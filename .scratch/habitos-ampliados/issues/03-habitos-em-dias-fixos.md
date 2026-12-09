# 03 · Hábitos binários em dias fixos

## Aceite

- REQ-HAB-002/003/006/007a/007b/008. Na criação e na gestão de um hábito binário no Android, escolher entre toda a semana e dias fixos. Em dias fixos é necessário selecionar pelo menos um dia.
- A regra aplicável ao dia lógico determina o Briefing, os lembretes, a ofensiva do hábito, os marcos, o dia perfeito e a contagem de hábitos devidos para o teto de XP. Folgas ficam fora do Briefing e preservam a ofensiva do próprio hábito.
- Conforme decisão de Pedro, o registro retroativo em folga é aceito e conta para a atividade global. O registro fica sem XP de cumprimento diário e sem incremento da ofensiva do hábito. O lançamento no heatmap fará parte de REQ-HAB-009.
- A edição de frequência aceita é versionada e entra em vigor no próximo dia lógico. Uma proposta pode ser substituída no aparelho antes do primeiro despacho. O horário de virada e o fuso valem na aceitação. A maior revisão vence no empate de data efetiva. Registros e regras anteriores ficam preservados.
- A API canônica entrega as regras pelo push, pull e snapshot. O adaptador PWA continua no contrato legado. A edição de dias fixos está disponível no Android.

## Referências de interface

O formulário do [Ritmo](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>) mantém a edição no mesmo lugar da configuração de lembretes. A seleção de dias e sua leitura em uma linha seguem a referência [Atoms](https://refero.design/screens/489ac3b7-01be-4695-ae94-12fbca1522c4), com quebra de linha e nomes completos dos dias nas etiquetas de acessibilidade do Ritmo.

## Resultado

A implementação está concluída na branch local `feat/habitos-ampliados`. O aceite Android no emulador foi concluído em 08/12/2026.

- Typecheck e lint do app passaram. Passaram 417 testes de domínio e 93 de componentes. O ensaio de domínio que exige Windows ficou ignorado. A primeira execução dos componentes atingiu o limite de tempo em um caso de troca de conta sob carga. As 11 suítes passaram nas duas repetições, inclusive com o limite padrão.
- O contrato passou com 157 exemplos em 94 esquemas, usando o pglast 7.23 disponível no cache. A versão fixada no projeto é 7.10.
- O `./gradlew check` passou com 180 testes Java e 13 operacionais em Python. Treze testes Java ficaram condicionados ao ambiente. Passaram as migrações de bases V4 e V6 e o teste HTTP de criação, registro em folga, mudança de frequência, reconciliação de XP e isolamento entre contas.
- A execução focada do adaptador PWA confirmou que push, pull e snapshot preservam o contrato legado quando a mesma conta recebe um hábito em dias fixos pelo caminho nativo.
- O WSL ficou sem acesso ao emulador. A execução de `cmd.exe` retornou `Exec format error`, o ADB no loopback recusou a conexão e a consulta ao ADB pelo gateway expirou. O ambiente também está sem binário de emulador Linux e sem KVM. A inspeção visual, o TalkBack e a entrega de lembretes no Android continuam pendentes.
- Aceite Android em 08/12/2026, no emulador `Pixel_9` (`emulator-5560`, Windows), com a API descartável no WSL e os pacotes de teste reinstalados do zero. Ver as notas de execução a partir do WSL na [issue 04](04-habitos-em-intervalos.md).
  - `RuntimeTests.androidProductWeekdayHabitsJourneyWorksOfflineAndConverges` passou, pelo driver `app/test/integration/android-habit-weekdays.test.ts`. A jornada exige ao menos um dia, com "Criar hábito" desabilitado e mensagem. Expõe os sete dias como caixas marcáveis com o nome completo e o estado marcado, que é o conteúdo lido pelo TalkBack. Cobre a criação e a marcação offline num dia escolhido (10 XP) e a proposta substituída no aparelho antes do primeiro despacho, preservada após reinício. Na sincronização, só a substituta é aceita, com vigência no próximo dia lógico e convergência num segundo cliente. Uma folga fica fora do Briefing, e o registro nela não gera XP. Alvos medidos: "Dias fixos" 88×44 dp e cada dia 47×44 dp. Evidências em [docs/design/evidencias/2026-12-08/dias-fixos-android](../../../docs/design/evidencias/2026-12-08/dias-fixos-android/).
  - `RuntimeTests.androidProductWeekdayHabitRemindersRingOnlyOnChosenDays` passou na variante `dev.ritmo.notificationsjourney`, pelo driver `app/test/integration/android-habit-weekday-reminders.test.ts`. Dois hábitos receberam lembrete no mesmo minuto. Só o hábito com o dia de hoje tocou, e o hábito em folga continuou silencioso até um minuto após o horário. Evidências em [docs/design/evidencias/2026-12-08/dias-fixos-lembretes-android](../../../docs/design/evidencias/2026-12-08/dias-fixos-lembretes-android/).
  - TalkBack: o leitor não foi operado por voz. A árvore de acessibilidade lida pelo UIAutomator, com nomes completos, `checkable` e `checked`, é a evidência deste aceite.
