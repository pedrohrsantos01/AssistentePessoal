# 11 · Jornada Android do hábito quantitativo

Status: done
Blocked by: none

Origem: Q303 (rodada 21 de [lacunas.md](../../fase1-fatias/lacunas.md)); issues [01](01-habitos-quantitativos-diarios.md) e [02](02-edicao-de-meta-diaria.md), que ficaram sem aceite Android.

## Escopo

Teste de aceite, sem mudança de comportamento esperada. Criar `RuntimeTests.androidProductQuantitativeHabitsJourney…` com driver `app/test/integration/android-habit-quantitative.test.ts`, no padrão das jornadas de intervalos, semanal, histórico e arquivamento.

## Critérios de aceite

- A jornada cobre pela interface: criar hábito quantitativo com unidade e meta; somar lançamentos até cumprir; reverter um lançamento; editar a meta offline e ver o aviso de vigência no dia seguinte ao aceite; reiniciar o app com a fila preservada; sincronizar e convergir com um segundo cliente; alvos de toque ≥ 44 pt.
- Emulador visível só durante o teste, encerrando ao fim os processos iniciados pelo agente, inclusive em falha (CLAUDE.md §6). Evidências em `docs/design/evidencias/<data>/quantitativo-android`.
- Defeito encontrado vira correção com teste no mesmo commit ou BLOQUEIO, se exigir decisão.
- Atualizar o Resultado das issues 01 e 02 com o aceite.

## Resultado

Concluída: sim, em 11/12/2026. Sem mudança de comportamento: a jornada passou na primeira execução e não revelou defeito.

- Android: `RuntimeTests.androidProductQuantitativeHabitsJourneyWorksOfflineAndConverges` passou no emulador `Pixel_9` (`emulator-5560`, Windows), com a API descartável no WSL e o APK release `dev.ritmo.journeytest` recompilado e reinstalado do zero. O driver `app/test/integration/android-habit-quantitative.test.ts` teve 1 teste aprovado, 0 falhas e 0 ignorados, em 342 s. A suíte JUnit registrou `tests="1" skipped="0" failures="0"`, e o Gradle terminou com `BUILD SUCCESSFUL in 6m 6s`.
- Fases aprovadas, todas pela interface:
  - `offline_create_quantitative`: o hábito "Agua" foi criado offline, com meta de 2 e unidade L. "Criar hábito" fica desabilitado até a meta ser informada, e a gestão mostra "Todo dia · quantidade".
  - `offline_entries_reach_target`: 1,5 L digitado com vírgula, mais "Usar último valor de 1,5 L", somaram 3 de 2 L. A linha mostra "Meta atingida" e o total chega a 10 XP.
  - `offline_revert_and_recross`: desfazer o registro 1 retirou só esse lançamento. O total voltou a 1,5 de 2 L e a 0 XP. Um lançamento de 0.5, digitado com ponto, levou a 2 de 2 L e devolveu os 10 XP.
  - `offline_restart`: a fila offline sobreviveu ao reinício.
  - `sync_converged`: um segundo cliente recebeu 2.000 de 2.000 L, com dois registros, `done` e pelo menos 10 XP.
  - `offline_target_proposal_restart`: a meta foi editada offline para 3 e depois para 4. A segunda edição substituiu a primeira ("Meta proposta de 4 L. Aguardando conexão."), a meta em vigor continuou 2 L, e a proposta sobreviveu ao reinício.
  - `target_scheduled_next_day`: depois da sincronização, a gestão e a edição mostram "Meta de 4 L a partir de 12/12/2026.", e o Briefing de 11/12 continua em 2 L. No outro cliente, `nextTarget` vale `{targetAmount:'4.000',effectiveDayKey:'2026-12-12'}`.
  - `other_client_entry`: 1 L lançado pelo outro cliente chegou ao aparelho, que passou a mostrar 3 de 2 L.
- Alvos medidos (densidade 2,625; mínimo de 44 dp = 115 px): "Quantidade" 975×166 px; "Meta diária" e "Unidade" 975×126 px; a linha do Briefing 896×195 px; "Salvar registro" 975×137 px; "Usar último valor" e "Desfazer registro" 975×115 px.
- Evidências: dez capturas em [docs/design/evidencias/2026-12-11/quantitativo-android](../../../docs/design/evidencias/2026-12-11/quantitativo-android/).
- Execução a partir do WSL:
  - O registro `WSLInterop` estava ausente no início. Os executáveis do Windows foram chamados diretamente por `/init <exe>`.
  - A porta 5037 do Windows estava ocupada pelo `wslrelay`, que encaminhava a um servidor `adb` Linux de outra sessão. Por isso, o `adb.exe` desta jornada usou um servidor próprio em `-P 5039`, encerrado ao fim.
  - Na mesma máquina rodava o emulador `Pixel_9_Pro_Push` de outra sessão. Ele e os servidores `adb` alheios foram preservados.
  - O emulador e a janela de acompanhamento abertos pelo agente foram encerrados ao final.
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` passaram, com 453 testes de domínio aprovados, 1 ignorado (o novo driver, opt-in) e 108 de componente.
  - Uma rodada anterior de `pnpm test`, feita em paralelo com o build do APK, teve 7 testes de componente excedendo o tempo limite de 5 s, em `journey.test.tsx` e `notifications.test.tsx`.
  - A repetição com a máquina ociosa passou integralmente.
  - Não houve mudança de código de produção, então nenhum teste Java focado foi necessário além da própria jornada.
