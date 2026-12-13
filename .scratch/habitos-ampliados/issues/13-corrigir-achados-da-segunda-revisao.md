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

## Decisões pendentes de Pedro

- **Recaída e fechamento do app.** Fechar o app nos 5 s descarta a recaída, e o dia vira "sem recaída". Q312 não define esse caso.
- **Corrigir o tipo antes do primeiro registro.** R6-Q26 permite, mas o app fixa o tipo na criação desde a issue 01.
- **Recorde do negativo.** Fica no maior valor já gravado mesmo com recaída retroativa. O resultado depende da ordem de chegada. Confirmar a leitura de Q316.

Comportamento implementado sem decisão própria, para ciência: o lembrete do negativo não tem ação rápida, e o toque abre o Briefing.

## Resultado

Correções concluídas em 13/12/2026. As decisões pendentes acima não bloqueiam as correções.

- Testes novos em `negative-habits.test.ts`, `streak.test.ts`, `habit-negative.test.tsx` e `RuntimeTests`. Os três testes Java falham com o `Habits.java` anterior e passam com o corrigido. No app, os testes dos achados 1, 4, 5, 6, 7 e 8 foram vistos falhando antes da correção; os dos achados 2 e 10 foram escritos depois, e o achado 9 não tem teste próprio.
- A fixture de `journey.test.tsx` sobre proteção ganhou a concessão de XP que o servidor sempre envia com o dia cumprido.
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (474 testes de domínio, 473 aprovados e 1 ignorado; 111 de componente). `./gradlew check`: 236 testes Java, 215 aprovados, nenhuma falha e 21 condicionados a emulador ou navegador, entre eles as jornadas Android. Inclui a convergência de dois aparelhos contra a API HTTP real. `validate.py`: 206 fixtures.
