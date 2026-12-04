# 05 · Bom te ver de volta

Status: ready-for-agent

## Aceite

- REQ-GAM-019 e REQ-BRF-005c (Q126 e Q180). O card aparece no Briefing quando existe um registro anterior, passaram sete dias lógicos completos sem atividade e o dia corrente continua sem registro confirmado.
- O app consulta os dias comprovados no histórico confirmado da conta, incluindo cumprimentos de hábitos binários diários e conclusões de tarefas. Funciona com a cópia SQLite disponível offline. Uma confirmação recente tira o card. A elegibilidade independe da visibilidade das ofensivas.
- O card acolhe e indica que o progresso permanece. XP e itens do Briefing continuam acessíveis.

## Referências de interface

O [Ritmo-App](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>) e o spec de design orientam a superfície elevada com os tokens do tema. O [Todoist](https://todoist.com) orienta a linguagem direta de retomada. A [superfície informativa do Checker](https://refero.design/screens/eedcd3dc-666f-44a8-81f0-f74194d04970) orienta o uso de uma mensagem curta e de hierarquia discreta. O card fica abaixo do cabeçalho e das proteções, antes dos cards operacionais.

## Resultado

Concluída: não. O aceite visual e do TalkBack aguarda o emulador. O WSL estava sem KVM e sem emulador Linux, o Windows retornou `Exec format error` e o ADB pelo gateway expirou.

- `pnpm typecheck`, `pnpm lint` e `pnpm test` passaram. Foram 347 testes de domínio e 84 de componentes, com um ensaio Windows condicionado ao ambiente. A prova com SQLite verificou a virada das 04h, o XP preservado, a intenção offline e a retirada do card após confirmar uma tarefa em outro cliente.
- `./gradlew check` passou com 170 testes Java e 13 operacionais. Doze ensaios de ambiente ficaram de fora.

O lembrete de ofensiva (Q125) segue ligado à integração com a branch de notificações.
