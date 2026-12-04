# 04 · Marcos de ofensiva e conquistas

Status: ready-for-agent

## Aceite

- REQ-GAM-008/009 e Q119–Q121. Marcos de 7/30/100/365 dias para hábitos binários diários, um prêmio por hábito e marco pela vida da conta. As proteções sustentam uma série sem contar como registro. Os marcos semanais acompanham a implementação de hábitos com meta semanal.
- REQ-GAM-014a/015/016/016a e Q122/Q124. Catálogo local de nove conquistas. A avaliação retroativa usa apenas registros que continuam válidos. As conquistas de 100 e 500 tarefas contam somente tarefas principais. As duas decisões foram confirmadas por Pedro em 27/11/2026.
- O app celebra a projeção local e indica pendência em Ajustes sem acrescentar XP. O servidor publica conquista e XP sem consumir o teto diário. A confirmação converge entre aparelhos, evita uma segunda celebração no mesmo app, e a conquista confirmada permanece após desfazer o registro.
- As celebrações compartilham o banner dispensável de até 1,5 s. A lista de conquistas permanece disponível em Ajustes com séries desligadas.

## Referências de interface

| Decisão | Referência |
|---|---|
| Manter o banner de níveis com a mesma duração, borda, tipografia e superfície dos temas do Ritmo | [Ritmo-App](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>) e Q126 |
| Expandir Conquistas dentro da seção Gamificação, com título seguido de estado ou XP | [Ritmo-App](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>) e [lista de conquistas do Duolingo](https://refero.design/screens/89dd9e09-b711-49a6-8a12-a83c1f76d866) |
| Usar borda discreta nas linhas e reservar o acento para XP confirmado | [Lightdash](https://lightdash.com/) e [lista de conquistas do Opal](https://refero.design/screens/c594dbee-fc8f-4c25-8c62-8893f068db1c) |

## Resultado

Concluída: não. O aceite visual e do TalkBack aguarda o emulador. Nesta sessão o SDK Linux tem ADB, mas não tem o binário do emulador nem `/dev/kvm`. O `cmd.exe` retornou `Exec format error`.

- `pnpm typecheck`, `pnpm lint` e `pnpm test` passaram com 345 testes de domínio e 83 de componentes. Um ensaio Windows ficou de fora. O roteiro principal do emulador foi atualizado para conferir a conquista pendente offline, 40 XP após a confirmação e 30 XP após excluir o hábito.
- `./gradlew check` passou com 170 testes Java e 13 operacionais. Doze ensaios condicionados ao ambiente ficaram de fora. O teste HTTP verificou histórico válido, uma ausência coberta por proteção, concessão antes de um desfazer no mesmo lote, leitura em cliente legado, isolamento RLS, ausência de consumo de teto e estabilidade após nova cópia.
- Os cenários de sincronização, retenção, restauração e datas agora conferem o total de XP com recompensas e verificam o teto base do módulo de hábitos. Os testes com SQLite e os componentes cobrem pendência sem XP, confirmação e celebração única.
- O validador aprovou 133 amostras do contrato em 84 schemas. A validação de sintaxe SQL usou `pglast` 7.23 do cache local.

A integração com notificações precisa validar a atualização dos bancos locais das duas branches. Este recorte acrescenta `0005_achievement_rewards` depois de `0004_streak_protections`.
