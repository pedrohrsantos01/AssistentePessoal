# 13 · Corrigir os achados da segunda revisão de fechamento

Status: done
Blocked by: none

Origem: revisão independente de `e2cb7ca...a4e186e` (issues [09](09-unificar-regra-de-dia-devido.md) a [12](12-habito-negativo.md)), pedida por Pedro em 13/12/2026 conforme Q308. Dois eixos: correção (skill `code-review`, esforço high) e aderência às decisões (agente sem acesso às conclusões do primeiro). Cada achado foi conferido no código antes da correção.

## Corrigidos

1. **Histórico do negativo mudava ao arquivar de novo.** O segundo arquivamento apagava da taxa e do histórico os dias sem recaída da primeira série, no app e no servidor.
2. **Dias arquivados viravam devidos.** Depois de uma reativação offline com registro no mesmo dia (Q318), os dias da pausa apareciam como "não feito" ou "sem recaída", e o servidor podia gastar proteção neles. App e servidor passam a usar o arquivamento desfeito (`previousArchivedAt`, agora em todos os tipos) como início da pausa.
3. **Marca repetida revertia XP.** Um cumprimento feito antes do arquivamento e recebido depois dele desativava os 10 XP que o dia já tinha. Defeito anterior à fatia.
4. **XP exibido sem concessão.** O app somava 10 XP num dia aceito pelo servidor sem prêmio. Um dia já decidido pelo servidor e sem mudança pendente passa a valer exatamente a concessão recebida. Defeito anterior à fatia.
5. **Registro perdido no fim da janela de Desfazer.** Se os 5 s acabassem durante outra ação, como um novo login, a recaída sumia sem aviso. O mesmo valia para o arquivamento e para a exclusão de tarefa. A janela agora reabre até o registro poder ser gravado.
6. **Hábito editável na janela do arquivamento.** O histórico aceitava registros nesses 5 s (Q299). Agora já é só de leitura, e "Reativar" equivale a Desfazer.
7. **Ofensiva um dia maior.** Um arquivamento datado no dia seguinte, por relógio adiantado, contava o dia de hoje ainda aberto.
8. **Leitor de tela anunciava "Resisti hoje"** ao registrar um dia passado.
9. **Texto de ofensiva com ofensivas desligadas** na descrição do tipo "Evitar" (REQ-GAM-013).
10. **Teste ausente** de fechar o app com um arquivamento em aberto.

## Decisões de Pedro (13/12/2026)

- **Q320, opção a.** Sair do app ou fechá-lo nos 5 s grava a recaída. Implementado nesta issue: `Journey.leave()`, chamado quando o app vai para segundo plano e ao ser encerrado. Só um encerramento abrupto com o app em primeiro plano ainda perde o registro.
- **Q321, opção b.** Corrigir o tipo antes do primeiro registro fica para a fatia de acabamento.
- **Q322, opção a.** Uma recaída posterior não diminui o recorde já alcançado. O código já fazia isso.

Comportamento implementado sem decisão própria, para ciência: o lembrete do negativo não tem ação rápida, e o toque abre o Briefing.

## Resultado

Correções concluídas em 13/12/2026. Q320 foi implementada no mesmo dia, depois das respostas de Pedro.

- Testes novos em `negative-habits.test.ts`, `streak.test.ts`, `habit-negative.test.tsx` e `RuntimeTests`. Os três testes Java falham com o `Habits.java` anterior e passam com o corrigido. No app, os testes dos achados 1, 4, 5, 6, 7 e 8 foram vistos falhando antes da correção; os dos achados 2 e 10 foram escritos depois, e o achado 9 não tem teste próprio.
- A fixture de `journey.test.tsx` sobre proteção ganhou a concessão de XP que o servidor sempre envia com o dia cumprido.
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (474 testes de domínio, 473 aprovados e 1 ignorado; 111 de componente). `./gradlew check`: 236 testes Java, 215 aprovados, nenhuma falha e 21 condicionados a emulador ou navegador, entre eles as jornadas Android. Inclui a convergência de dois aparelhos contra a API HTTP real. `validate.py`: 206 fixtures.
- Depois de Q320: teste novo de ida para segundo plano, inclusive durante um login, e teste de fechamento ajustado. `pnpm typecheck`, `pnpm lint` e `pnpm test` (475 testes de domínio, 474 aprovados e 1 ignorado; 111 de componente). A API não mudou. O aviso de segundo plano do Android, em `app/src/app/index.tsx`, só será exercitado na jornada com emulador, que ganhou a fase `offline_leave_keeps_relapse` para isso.
- Android em 13/12/2026, no emulador `Pixel_9`, com o APK do `47b3f84` instalado do zero: a jornada do negativo passou, inclusive `offline_leave_keeps_relapse` (ver a [issue 12](12-habito-negativo.md)). `RuntimeTests.androidProductHabitArchiveJourneyReactivatesWithANewSeries` foi repetida por causa da mudança na reativação e também passou: Desfazer local, arquivamento offline com reinício, sincronização e reativação com série nova. Evidências em [arquivamento-android](../../../docs/design/evidencias/2026-12-13/arquivamento-android/).
