# 06 · Lembrete de ofensiva

Status: ready-for-agent

## Aceite

- REQ-GAM-018/021, Q116 e Q125. Em Ajustes, a pessoa escolhe um horário local do perfil ou desliga o lembrete em um toque. A preferência começa desligada e sincroniza com as demais preferências por campo. Um horário noturno só entra por configuração explícita.
- Pedro confirmou o uso da ofensiva global e de uma vaga livre em 27/11/2026. O lembrete requer uma ofensiva ativa, ausência de registro explícito no dia lógico corrente e cota de proteções esgotada. O teto global continua 64. A escolha preserva os lembretes de hábito e tarefa já selecionados.
- O disparo usa uma chave por dia lógico na instalação. O app pode reagendar antes do horário. Depois do horário programado, mantém a identidade do aviso no SQLite para evitar repetição. Tocar no aviso abre o Briefing.
- O primeiro horário pode oferecer a explicação de permissão já usada por outros lembretes. A negação mantém a preferência e exibe o aviso inline. Desligar ofensivas pausa o lembrete junto com a interface de séries.
- A integração local preserva os bancos SQLite que já tinham aplicado o diário separado de uma das branches.

## Referências de interface

A seção Gamificação reaproveita os tokens e controles do [Ritmo-App](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>). O [Clearful](https://refero.design/screens/67a03e09-e1ff-4380-be04-00962e96436a) orientou a proximidade entre configuração e estado da permissão. O [Todoist](https://todoist.com) orientou a linguagem prática do aviso. O campo `HH:MM` e o aviso de permissão seguem os controles existentes no Ritmo.

## Integração local

O merge `b9d36b0` mantém as duas branches de origem. A abertura do SQLite preserva pendências, conquistas e agendamentos nas duas prévias. O PostgreSQL segue a ordem normal quando parte da base comum ou da fatia de notificações. Um banco de prévia da gamificação que já aplicou V12–V14 precisa acomodar V10/V11 fora de ordem. Os testes do recorte usam bancos descartáveis.

## Resultado

Implementado na branch local `feat/fatia-04-lembrete-ofensiva`. O agendamento local depende de uma leitura do estado do app durante o dia lógico que será avaliado.

- `pnpm typecheck`, `pnpm lint` e `pnpm test` passaram. O app aprovou 411 testes de domínio e 90 de componentes. Um ensaio depende de Windows. A cobertura inclui o limite de vagas, o cancelamento por atividade e a deduplicação após reabrir o app.
- O contrato passou com 144 exemplos em 86 esquemas, usando o `pglast` 7.23 disponível no ambiente. A versão fixada no projeto permanece 7.10.
- `./gradlew check` teve 174 testes Java aprovados, 13 condicionados ao ambiente e duas falhas operacionais. Os 13 testes operacionais em Python passaram. A API confirmou a migração, a atualização do horário por campo, o desligamento, o isolamento entre contas e a compatibilidade com a PWA. Os cenários HTTP de restauração passaram com o cálculo do dia lógico pelo fuso e pela hora de virada da conta.
- `PrimaryTelemetryTests` e `ProbeTransportTests` falharam também no commit anterior à integração (`0677b46)), em etapas diferentes dos mesmos ensaios de pressão de disco e entrega por SMTP. Os arquivos operacionais e os dois ensaios coincidem com os do commit anterior.
- O aceite Android fica pendente. O WSL não tem KVM nem emulador Linux, o executável do Windows retornou `Exec format error` e o ADB pelo gateway expirou. A entrega do aviso e o toque para abrir o Briefing ainda precisam de verificação no emulador. A decisão de lançamento da ação rápida segue condicionada ao teste físico da Q109.
