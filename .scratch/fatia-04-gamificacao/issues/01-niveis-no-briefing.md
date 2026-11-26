# 01 · Nível, progresso e celebração

Status: ready-for-agent
Blocked by: none

## Aceite

- REQ-GAM-007 e Q118. Calcular nível a partir do XP válido da conta, com nível 1 em 0 XP e limites arredondados à dezena. O Briefing mostra nível e progresso até o próximo nível, inclusive offline.
- REQ-GAM-008 e Q126. Cada subida gerada por uma ação local exibe um banner dispensável de até 1,5 s. Celebrar uma subida por vez. Sincronizar ou reabrir a conta atualiza o progresso sem repetir o feedback.
- Exercitar a curva pela função pura e o fluxo de subir de nível, dispensar, expirar e sincronizar pela jornada renderizada com SQLite.

## Referências de interface

O [Ritmo-App](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>) define a pílula monoespaçada com o nível e a trilha de progresso imediatamente abaixo, com os tokens de cada aparência. A leitura compacta mantém o XP acumulado que o Briefing já apresenta. A trilha informa quanto XP falta por meio do rótulo acessível.

Lightdash e Neon reforçam o uso de uma cor de destaque em indicadores pequenos sobre superfícies de leitura. Imprint e Duolingo ajudam a distinguir saldo de XP, progresso rumo ao próximo nível e feedback pontual. Q126 determina um banner que mantém a tela interativa. [Lightdash](https://lightdash.com) · [Neon](https://neon.com) · [Imprint](https://refero.design/screens/35dfaf30-4fa8-4f4d-8eb5-293a33b1c237) · [Duolingo](https://refero.design/screens/89dd9e09-b711-49a6-8a12-a83c1f76d866).

## Resultado

Concluída: não. A implementação está na branch `feat/fatia-04-gamificacao`. O aceite visual e de TalkBack depende de uma sessão com acesso ao emulador Android visível. O WSL desta sessão segue sem integração com o Windows e sem `/dev/kvm`.

- `pnpm typecheck`, `pnpm lint` e `pnpm test` passaram. Foram 336 testes de domínio e 80 de componentes aprovados, com um ensaio Windows ignorado. O teste do Briefing usou SQLite real e verificou que duas subidas aparecem em ordem, com dispensa por toque e expiração em 1,5 s. Um pull que eleva o nível atualiza o progresso sem gerar outro banner.
- `./gradlew check` passou, incluindo `ModularityTests`, 166 testes Java e 13 testes operacionais. Outros 12 ensaios Java opt-in ficaram de fora. Nível e progresso são derivados do saldo presente na projeção local por conta.
