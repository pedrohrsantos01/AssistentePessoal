# 03 · Proteções de ofensiva

Status: ready-for-agent
Blocked by: .scratch/fatia-04-gamificacao/issues/02-ofensivas-no-briefing.md

## Aceite

- REQ-GAM-011/011a e Q123. Cota de dois dias protegidos por conta e por mês civil do dia lógico. Uma unidade preserva conjuntamente as séries ativas elegíveis, inclusive a global. O dia continua sem cumprimento e sem XP adicional.
- Correção retroativa parcial mantém a unidade quando outra série depende dela. Correção completa pode devolver e reaproveitar no mesmo mês. A confirmação converge entre aparelhos e entre retries, sem vazamento entre contas.
- Conforme decidido por Pedro em 27/11/2026, recalcular o histórico disponível. Reavaliar dias encerrados e conservar uma reserva vigente enquanto alguma série depender dela. Os fatos de hábitos binários diários e de tarefas seguem o recorte anterior.
- No Briefing, distinguir previsão offline e dia confirmado. Em Ajustes, mostrar saldo do mês quando as ofensivas estão visíveis. A verificação cobre regra pura, componente com SQLite e sincronização HTTP com PostgreSQL.

## Referências de interface

O Ritmo-App orienta o aviso informativo abaixo do cabeçalho. O aviso usa a superfície neutra e o escudo decorativo do protótipo. O saldo cabe na seção de gamificação que já contém a preferência. Roots reforça a leitura em dias e Lightdash o uso de borda discreta em estados informativos. As cores, fontes e espaçamentos vêm do Ritmo. [Ritmo-App](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>) · [Roots](https://refero.design/screens/11f13654-1a1b-4250-b01b-b344a18947f8) · [Lightdash](https://lightdash.com).

## Resultado

Concluída: não. O aceite visual e do TalkBack depende de uma sessão com o emulador visível. Nesta sessão, o WSL segue sem KVM e `cmd.exe` retorna `Exec format error`.

- O app passou no typecheck, lint, 341 testes de domínio e 82 de componentes. Um ensaio Windows ficou de fora. A repetição isolada da busca teve pior consulta de 75 ms, após estouro de tempo na rodada simultânea com a API. A prova de SQLite verificou a projeção provisória, a avaliação do servidor, a sequência e o saldo de Ajustes.
- `./gradlew check` passou com 169 testes Java e 13 operacionais. Doze testes condicionados ao ambiente ficaram de fora. O proxy TLS passou na reexecução isolada após o timeout da primeira rodada.
- A prova HTTP com PostgreSQL confirmou a mesma reserva em dois clientes, a manutenção após correção parcial e a devolução após correção completa. Verificou também reexecução idempotente, isolamento entre contas e leitura em cliente legado.
- O validador aprovou o OpenAPI e as 128 fixtures de transporte. A execução usou `pglast` 7.23 disponível no cache Linux, pois a versão fixada 7.10 estava indisponível no ambiente.

A integração com notificações precisa alinhar o diário do SQLite e validar a atualização dos bancos das duas branches. Notificações usa `0003_notifications` e este recorte usa `0004_streak_protections`.
