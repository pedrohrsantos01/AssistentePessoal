# Fatia 8 · Lembretes locais no Android

Branch `feat/fatia-08-notificacoes`. Pedro autorizou implementar os lembretes e executar a jornada em emulador ao fim. Em 26/11/2026 confirmou manter Q109 e deixar a ação rápida para depois da prova no aparelho físico. [Plano e issues](../../.scratch/fatia-08-notificacoes/spec.md).

## Implementação

- **Tarefas (REQ-TAR-006 e REQ-TAR-010).** Tarefa aberta com prazo tem controle Lembrete. Prazo só com data usa 09:00 no fuso do perfil. Prazo com hora usa o instante definido. O toque abre a edição quando a tarefa pertence à conta ativa.
- **Hábitos (REQ-HAB-008).** Criação e edição aceitam até três horários por hábito binário diário. O mesmo dado fica disponível offline e sincroniza pela V10. O planejador considera o dia lógico, os cumprimentos e o orçamento de 64 agendamentos. Um toque abre o Briefing.
- **Permissão e reconciliação.** O primeiro lembrete explícito oferece explicação antes do pedido Android. Negar preserva a gravação e mostra um aviso por instalação. O acesso permanente fica em Ajustes. Abertura, retorno ao app e mudanças na projeção atualizam a fila. Saída da conta cancela os lembretes dessa conta.
- **Ação rápida.** A V11 registra a origem do fato binário. O executor comum grava localmente, verifica elegibilidade na transação e evita duplicar cumprimento ou XP. A ativação do botão aguarda a escolha de rota prevista em Q109.
- **Compatibilidade com a PWA.** O adaptador HTTP web mantém o formato anterior do hábito nas respostas de push, pull e páginas de snapshot. O cliente Android continua recebendo os horários pelo contrato nativo.

Os novos controles usam o sistema visual do Ritmo. O controle de lembrete segue o switch de Aparência, e os horários seguem os campos de prazo existentes. [Design system](../../specs/11-design-system.md).

## Verificação

- O app passou no typecheck, no lint, em 393 testes de domínio e em 84 testes de componentes. Um teste opt-in foi ignorado. A revisão independente acrescentou regressões para falha de leitura da bandeja na saída e falha de leitura da permissão do Android. As configurações Expo de produto e de ensaio foram inspecionadas. [Expo SDK 57](https://docs.expo.dev/versions/v57.0.0/sdk/notifications/).
- A reexecução final de `./gradlew check` passou com 171 testes Java e 13 testes operacionais aprovados. Outros 13 ensaios Java opt-in foram ignorados, incluindo a jornada Android. Os testes com PostgreSQL do Testcontainers confirmaram convergência offline entre dois clientes, isolamento entre contas e compatibilidade da PWA com um hábito que tem horários no contrato nativo. `ModularityTests` passou. A retomada do receptor WAL, que expirou na primeira rodada completa, passou na reexecução isolada e na suíte final.
- O validador Python aprovou o OpenAPI, 128 fixtures de transporte em 80 schemas, 27 instruções PostgreSQL, oito verificações SQLite e 11 casos de domínio. A execução usou o `pglast` 7.23 disponível no cache Linux, pois a versão fixada 7.10 estava indisponível no índice consultado. As migrations Flyway foram verificadas em PostgreSQL real. [Resultado do validador](../../contracts/primeiro-marco/validation-result.json).

## Jornada Android

`scripts/verify-android-journey.ps1 -Suite notifications -FreshTestInstall` usa `dev.ritmo.notificationsjourney`, AVD visível e conta sintética. O roteiro verifica pedido e recusa de permissão, persistência do controle Lembrete, Ajustes, entrega e toque de notificações de tarefa e hábito e convergência de um cumprimento feito offline. A validação de ação rápida é a prova separada REQ-HAB-008b.

A execução ficou bloqueada no acesso ao AVD. O `cmd.exe` falhou com `Exec format error` mesmo fora do sandbox, e a conexão com o ADB no Windows expirou. O WSL também está sem `/dev/kvm` e sem binário local do emulador. O aceite ainda precisa de uma sessão com acesso ao `Pixel_9` visível. Entrega, toque, captura do agrupamento e TalkBack continuam sem evidência nativa.

Na futura implantação conjunta, gerar um build Android com versão distinta da anterior e usar essa versão como piso de compatibilidade. O app de produto anuncia a versão do próprio build. [Q262 no contrato de sincronização](../../contracts/primeiro-marco/README.md).
