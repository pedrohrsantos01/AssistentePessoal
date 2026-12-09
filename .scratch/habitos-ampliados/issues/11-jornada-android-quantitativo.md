# 11 · Jornada Android do hábito quantitativo

Status: ready-for-agent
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
