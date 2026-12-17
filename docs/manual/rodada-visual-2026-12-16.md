# Rodada visual no Android — 16/12/2026

Navegação completa do app no emulador Android de Pedro (`emulator-5554`, x86_64), com o APK de jornada do Expo SDK 58 (`dev.ritmo.journeytest`) apontando para uma API descartável local (Postgres em container próprio, apagado ao fim). Conta de exemplo "Ana", dados fictícios. As telas capturadas estão em [`telas/`](telas/) e alimentam o [manual](README.md).

## O que funcionou

- Cadastro, os dois passos do onboarding, entrar, sair e entrar de novo com os dados preservados; tela de recuperação de senha.
- Hábitos dos três tipos e das quatro frequências; registro de quantidade com os atalhos; histórico; reordenar; editar; arquivar e reativar; excluir com confirmação.
- Tarefas: criação, grupos por prazo, busca, filtro por etiqueta, detalhes (status, prioridade, prazo, lembrete, etiquetas, notas), subtarefas, repetição, concluídas, exclusão com desfazer.
- Registro sem internet: o Briefing mostrou "Offline · salvo no aparelho" e o item com "○ Salvo no aparelho"; ao religar a rede voltou a "Tudo sincronizado".
- Os três temas, claro e escuro, trocaram na hora.
- XP e nível: 95 XP no nível 1, com "Faltam 185 XP".
- Agenda Google: a [jornada automatizada](../design/evidencias/2026-12-16/agenda-android/) passou na quarta execução, cobrindo conexão, calendários, card, aba, detalhe, offline, outro fuso, serviço indisponível, revogação, reconexão e desconexão.

## Achados

| # | Onde | O que se vê | Tela | Gravidade sugerida |
|---|---|---|---|---|
| 1 | Ajustes › Notificações | "Indisponíveis neste aparelho" e "Abrir ajustes" desabilitado; o pedido de permissão do Android nunca apareceu. No código, o estado `unavailable` só é atribuído quando `requestPermission` lança (`app/src/core/notifications/runtime.ts`, perto da linha 145). O logcat não mostrou a causa. Precisa de investigação antes de afirmar que lembretes funcionam no Android. | `50-ajustes` | Alta |
| 2 | Ajustes, cabeçalhos de seção | "PERFIL", "APARÊNCIA" e "APP" em caixa alta; "Notificações", "Gamificação" e "Agenda Google" em caixa mista. | `50-ajustes`, `52-ajustes-app` | Baixa |
| 3 | Ajustes › Gamificação, lembrete de ofensiva | O rótulo "Horário do lembrete de ofensiva" e a ajuda "Hora local do perfil, no formato HH:MM." ficam lado a lado e apertados; a ajuda quebra em três linhas. | `52-ajustes-app` | Média |
| 4 | Hábitos, botão de histórico | Usa o emoji 📅, que no Android desenha "July 17" em inglês. | `20-habitos` | Média |
| 5 | Ajustes › App | "Tentar novamente" aparece mesmo com "Tudo sincronizado". | `52-ajustes-app` | Baixa |
| 6 | Lista de tarefas | A linha mostra só o status/subtarefas ou "Toque para concluir"; etiqueta, hora e prioridade não aparecem. Pode ser intencional; confirmar com o spec/03. | `30-tarefas` | A confirmar |
| 7 | Agenda › detalhe do compromisso | "Calendário" mostra o e-mail da conta no calendário principal, que é o nome que o Google devolve. Um rótulo como "Principal" seria mais claro. | `45-agenda-detalhe` | Baixa |

Coisas do emulador, sem relação com o app: sublinhado do corretor do Gboard nas notas e o banner "Traduzir página?" do Chrome na tela de consentimento do Google.

## Correção feita durante a rodada

A jornada Android da Agenda (`app/test/integration/android-agenda.test.ts`) falhava com `native_text_not_typed_E-mail`: a busca pelo rótulo "E-mail" tocava o texto da legenda, e não o campo. `find` passou a preferir o nó cuja descrição de acessibilidade é o próprio rótulo. Com isso e a primeira tela do Chrome dispensada uma vez, a jornada passou.

## Andamento dos achados (17/12/2026)

| # | Situação |
|---|---|
| 1 | Não é defeito do app. O APK de jornada (`dev.ritmo.journeytest`) liga as notificações só com `EXPO_PUBLIC_RITMO_NOTIFICATION_JOURNEY_TEST=1` (`app/harness/journey-runtime.ts`); sem isso o runtime fica sem notificações e Ajustes mostra "Indisponíveis". O build de produto usa `createExpoNotificationRuntime`. Em 17/12 a jornada própria de notificações rodou e passou no emulador: permissão, aviso de negação, item de Ajustes e lembretes de tarefa e de hábito na bandeja ([evidências](../design/evidencias/2026-12-17/notificacoes-android/)). |
| 2 | Corrigido: os seis cabeçalhos de Ajustes ficam em caixa alta ("NOTIFICAÇÕES", "GAMIFICAÇÃO", "AGENDA GOOGLE"), com chaves próprias no i18n; o nome do canal de notificação continua "Gamificação". |
| 3 | Corrigido no campo de texto comum: quando a ajuda não cabe ao lado do rótulo, ela desce para a linha de baixo em vez de espremer as duas colunas. Ajudas curtas continuam ao lado. Conferido no emulador em 17/12. |
| 4 | Corrigido: o botão de histórico usa o símbolo "◷", sem emoji. Conferido no emulador em 17/12. |
| 5 | Corrigido: "Tentar novamente" só aparece em Ajustes quando há algo a sincronizar, e fica cinza e desabilitado durante a espera do servidor. |
| 6 | Corrigido (Q339, opção b, 17/12): abaixo do status, uma linha discreta com prazo, prioridade e etiquetas; em Hoje e Amanhã, só a hora. O leitor de tela também lê essa linha. Conferido no emulador em 17/12 ("13:53" sob uma tarefa de Hoje). |
| 7 | Corrigido (Q340, opção b, 17/12): no detalhe do compromisso, o calendário principal aparece como "Principal". |
