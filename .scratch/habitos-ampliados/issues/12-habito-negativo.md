# 12 · Hábito negativo

Status: ready-for-agent
Blocked by: 09-unificar-regra-de-dia-devido.md; 10-instante-da-reativacao.md

Origem: [REQ-HAB-012](../../../specs/02-habitos.md#req-hab-012--hábito-negativo), Q133, Q282, R5-Q21, Q310–Q316 (rodada 21 de [lacunas.md](../../fase1-fatias/lacunas.md)); [spec/04](../../../specs/04-gamificacao.md) (XP `resisted`, REQ-GAM-010/011, Dia perfeito); [spec/00](../../../specs/00-modelo-de-dados.md) §12 (representação de `resisted`/`relapse`).

## Escopo

Entregar no Android o tipo `negative`, offline e sincronizado, com migration, contrato, domínio no app e no servidor, telas e jornada visível. Hoje nenhum código trata esse tipo.

## Critérios de aceite

- Criação com tipo negativo e só agenda diária; o formulário esconde as outras agendas (Q310). Tipo fixo após o primeiro registro (Q130).
- Registro do dia: `resisted` (10 XP, teto respeitado) ou `relapse`, exclusivos, vale a última ação; recaída depois de `resisted` mantém o XP (Q133). A ausência de registro não dá XP nem conta para a global (R5-Q21).
- Ofensiva do hábito avança na virada sem recaída; o dia da criação conta, dias anteriores não (Q314). Recaída zera e não é coberta por proteção (REQ-GAM-011). Recaída retroativa quebra a série naquele dia, com o recorde preservado se maior (Q316). Mesma regra no app e no servidor.
- Dia perfeito exige `resisted` explícito para negativo devido (Q282).
- Briefing: "Resisti hoje" e "Tive uma recaída"; recaída sem confirmação, com aviso e Desfazer de 5 s e sem texto de julgamento (Q312). Depois de resisti, o item recolhe; depois de recaída, mostra "Recaída registrada" com ofensiva 0; tocar reabre as duas opções (Q315).
- Histórico: dia passado sem registro conta como cumprido com estado "sem recaída", distinto de "resisti"; hoje só conta após a virada ou com `resisted` (Q311). Retroativo de 7 dias com os dois estados (Q312). Arquivamento e nova série funcionam como nos outros tipos.
- Lembretes: até três horários, texto neutro "Como foi hoje com <título>?", sem tocar no dia com registro explícito (Q313).
- Migration sobre base existente, `specs/00` no mesmo commit, contrato com exemplos, push, pull, snapshot, dois aparelhos, offline e reinício, isolamento entre contas e contrato legado da PWA preservado.
- Testes: domínio (`streak.test.ts` com hábito negativo, conforme spec/04), componente, HTTP e jornada Android visível.
- Checks integrais: `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check`.

## Resultado
