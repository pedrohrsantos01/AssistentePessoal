# 01 · Hábitos quantitativos diários

Status: ready-for-agent
Blocked by: none

## Aceite

- REQ-HAB-001/003/005/010, Q127–Q129. Na gestão, criar um hábito diário quantitativo com meta e unidade. No Briefing, consultar o total e registrar um valor por vez, inclusive offline. A folha aceita vírgula ou ponto e oferece o último valor usado.
- Lançamentos independentes somam, reenvios preservam a identidade do registro e a reversão retira só o lançamento escolhido. Cruzar a meta libera 10 XP sujeitos ao teto. Cair abaixo reverte o prêmio e cruzar de novo restaura a concessão original.
- REQ-HAB-008, Q117. Quando configurado, o lembrete individual abre a folha de registro do hábito. Ao atingir a meta, os lembretes restantes do dia são cancelados.
- REQ-GAM-009/010/016a. A ofensiva global considera lançamentos válidos e o dia perfeito exige atingir a meta. Pedro confirmou em 28/11/2026 que cada hábito conta uma vez por dia com registro na conquista de 100 hábitos, mesmo com meta parcial.
- A regra inicial tem vigência no início do hábito. Alterações de regras e agendas, outros tipos, histórico e registro retroativo na UI têm recortes próprios.

## Referências de interface

O [Ritmo-App](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>) define os tokens, a apresentação no Briefing e o comportamento de foco. [Checker](https://refero.design/screens/8182fb95-e3d7-4428-a2c2-2cecbdf28456) orienta a leitura conjunta de quantidade e meta. [FoodNoms](https://refero.design/screens/5eccba5b-89ef-4316-95a5-6e6e7d52a412) orienta a folha de registro com o nome do item, um campo numérico e uma ação principal. O formulário reutiliza as opções de tipo e os campos do Ritmo. A linha do Briefing mostra o progresso também em texto e leva à mesma folha aberta pelo aviso.

## Resultado

Concluída: não. A implementação fica na branch local `feat/habitos-ampliados`. O aceite Android da jornada veio em 11/12/2026, pela issue 11. A entrega do lembrete Android e o TalkBack continuam pendentes.

- `pnpm typecheck`, `pnpm lint` e `pnpm test` passaram com 414 testes de domínio e 91 de componentes. Um ensaio depende de Windows. A validação inclui a migração SQLite 0006, o registro offline, o pull de outro aparelho, a reversão, a abertura pelo aviso e a contagem da conquista.
- O contrato passou com 149 exemplos em 91 esquemas. O validador usou `pglast` 7.23 disponível no cache. A versão fixada no projeto permanece 7.10.
- A última rodada de `./gradlew check` teve 177 testes Java aprovados, 13 condicionados ao ambiente, uma falha em `OperationalSchedulingTests` e 13 testes operacionais em Python aprovados. Os testes HTTP confirmaram a soma entre dois aparelhos, o reenvio, o pull, o snapshot e a restauração da concessão de XP. Passaram também o isolamento de conta, a RLS, a regra da conquista, as migrações a partir de V4 e V6 e o contrato legado da PWA.
- `OperationalSchedulingTests` passou na rodada completa anterior e na repetição isolada com a versão final. A falha na rodada completa ocorreu ao verificar a disponibilidade do monitor do systemd. Os arquivos do monitor e do ensaio coincidem com os do commit anterior (`2b79ee3`).
- O WSL está sem KVM e emulador Linux. O executável do Windows retornou `Exec format error` e a consulta ADB pelo gateway expirou. A aparência, o leitor de tela e a entrega do lembrete Android ainda precisam de verificação no emulador.
- Aceite Android em 11/12/2026, pela [issue 11](11-jornada-android-quantitativo.md): `RuntimeTests.androidProductQuantitativeHabitsJourneyWorksOfflineAndConverges` passou no emulador `Pixel_9`. A jornada cobriu:
  - criação offline com meta e unidade;
  - lançamentos com vírgula, com ponto e com o último valor, até 3 de 2 L e 10 XP;
  - reversão de um único lançamento, que levou o total a 1,5 L e o XP a 0, e o novo cruzamento, que devolveu os 10 XP;
  - fila preservada no reinício;
  - convergência nos dois sentidos com um segundo cliente.

  Os alvos medidos têm de 115 a 195 px, com densidade 2,625, ou seja, pelo menos 44 dp. Evidências em [docs/design/evidencias/2026-12-11/quantitativo-android](../../../docs/design/evidencias/2026-12-11/quantitativo-android/). A abertura da folha pelo lembrete e o TalkBack não fizeram parte dessa jornada.
