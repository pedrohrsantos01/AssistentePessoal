# 02 · Edição da meta quantitativa diária

Status: ready-for-agent
Blocked by: none

## Aceite

- REQ-HAB-007/007a/007b, REQ-SYN-019 e Q129. Na gestão de um hábito quantitativo diário, editar a meta, ver a que está em vigor e consultar o estado da mudança ou a data em que começa.
- A proposta offline mantém a meta vigente. Uma nova edição substitui a proposta que ainda não chegou a ser despachada. O primeiro despacho fixa a operação até a confirmação ou a resolução. Os lançamentos do hábito podem continuar.
- O servidor calcula o próximo dia lógico com o fuso e o início de dia do perfil no aceite. Entre propostas com a mesma data efetiva, prevalece a última aceita, e o reenvio mantém a versão original. A regra aceita é entregue pelo push, pelo pull e pelo snapshot.
- Ainda é possível registrar um dia anterior pela meta que valia nele. Os registros já aceitos antes da virada para uma data futura são reconciliados com a regra que efetivamente vigorará nessa data.

## Referências de interface

O [Ritmo-App](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>) e o formulário existente definem a superfície de edição e os tokens. [Atoms](https://refero.design/screens/489ac3b7-01be-4695-ae94-12fbca1522c4) orienta a leitura em coluna com o estado junto ao controle de configuração. [FoodNoms](https://refero.design/screens/5eccba5b-89ef-4316-95a5-6e6e7d52a412) orienta o campo numérico na mesma superfície do valor contextual. Em Gestão, a linha do hábito também informa o estado da mudança.

## Resultado

Concluída: não. A implementação fica na branch local `feat/habitos-ampliados`. O aceite Android da jornada veio em 11/12/2026, pela issue 11. O TalkBack continua pendente.

- `pnpm typecheck`, `pnpm lint` e `pnpm test` passaram com 415 testes de domínio e 92 de componentes. Um ensaio exige Windows. A cobertura verifica a proposta offline, a atualização da fila, o início do despacho, a data confirmada e a prevalência da maior revisão.
- O contrato passou com 151 exemplos em 92 esquemas usando o `pglast` 7.23 disponível no cache. A versão fixada permanece 7.10.
- `./gradlew check` passou com 179 testes Java e 13 operacionais em Python. Treze casos Java ficaram condicionados ao ambiente. Passaram a proposta com fuso de São Paulo e virada às 04h, a concorrência entre aparelhos, o reenvio imutável, a reconciliação de XP já aceito para um dia futuro, o isolamento de conta e as migrações das bases V4 e V6.
- O WSL está sem KVM e emulador Linux. O executável do Windows retornou `Exec format error` e o ADB pelo gateway expirou. A inspeção visual e o TalkBack no emulador continuam pendentes.
- Aceite Android em 11/12/2026, pela [issue 11](11-jornada-android-quantitativo.md), no emulador `Pixel_9`. A jornada verificou estes pontos:
  - uma meta editada offline mantém a meta em vigor de 2 L;
  - uma segunda edição substitui a proposta ainda não despachada, e só aparece "Meta proposta de 4 L. Aguardando conexão.";
  - a proposta sobrevive ao reinício;
  - depois do aceite, a gestão e a edição mostram "Meta de 4 L a partir de 12/12/2026.", o dia lógico seguinte, e o Briefing do dia continua em 2 L;
  - o segundo cliente recebe `nextTarget` com a mesma data.

  Evidências em [docs/design/evidencias/2026-12-11/quantitativo-android](../../../docs/design/evidencias/2026-12-11/quantitativo-android/) (07 a 09).
