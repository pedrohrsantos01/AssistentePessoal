# 02 — Domínio puro de tarefas (TS + Java, fixtures compartilhadas)

Status: ready-for-agent
Blocked by: none

## Problema e resultado

Regras de agrupamento, ordenação, XP e texto precisam existir como funções puras testadas antes da UI e do servidor, com o mesmo resultado em TypeScript e Java.

## Escopo

Somente arquivos novos, sem `core/db`, `app/` ou Spring:

- `app/src/features/tasks/domain/`: `groups.ts` (Atrasadas/Hoje/Amanhã/Próximos 7 dias/Sem data pela data civil no fuso do perfil; `due_date` como data civil, `due_at` convertido para data civil do perfil; próxima fronteira de meia-noite para o timer), `order.ts` (prioridade high→none, horário, `sort_order`, desempate estável por id), `xp.ts` (5/8/12 por prioridade; subtarefa 0; custo 2× se `completedAt − createdAt < 10 s`; janela de 24 h; `canceled` nunca concede), `title.ts` (NFC + trim, 1–500 pontos de código, contador), `expression.ts` (parser recursivo `+ - * / ( )`, vírgula ou ponto, sem `eval`), `search.ts` (normalização sem acento e case-fold para busca).
- `api/src/main/java/dev/ritmo/tasks/domain/`: equivalentes Java usados pelo servidor (XP/janela/10 s, título, agrupamento não é necessário no servidor).
- `contracts/primeiro-marco/task-fixtures.json`: casos compartilhados lidos pelos testes das duas linguagens.

## Aceite

- Edge case 1: prazo no passado cai em Atrasadas. À 00h30 de sexta, `due_date` quinta já está em Atrasadas enquanto o dia lógico de XP ainda é quinta (REQ-TAR-006, R4-Q18).
- Prazo sem hora preserva a data após mudar o fuso; prazo com hora preserva o instante e muda de grupo conforme o fuso (REQ-TAR-006).
- Fusos com offset de 30/45 min e DST nas fronteiras de meia-noite.
- XP: valores por prioridade; subtarefa 0 (REQ-GAM-005); custo 2× < 10 s (REQ-GAM-006, Q96); reversão só até 24 h (REQ-TAR-004, Q95). Janela de 24 h ancorada no `completed_at` da conclusão que gerou a concessão (Q196 (15/11/2026)); custo 2× precisa caber inteiro no teto, senão `limit_reached` (Q197 (15/11/2026)).
- Edge case 5 em domínio: sequência concluir/desfazer/refazer resulta numa concessão com valor/dia originais.
- Edge case 7: 2.000 caracteres → inválido, contador mostra 500 restantes/excedidos.
- Expressão: `comprar tinta =3*89,90` → `269,70`; texto original preservado; inválida devolve "sem resultado" sem exceção; entrada hostil (`=constructor`, `=1e999`, parênteses desbalanceados, 10.000 caracteres) não lança. Extensão e formato (Q200 (15/11/2026)): do primeiro `=` até o próximo `=` ou o fim; só a primeira; `.`/`,` decimais sem milhar; ÷0 inválida; inteiro sem casas, senão 2 casas.
- Edge case 8: "reuniao" encontra "reunião"; emoji preservado e pesquisável.
- Fixtures idênticas passam em `node --test` e JUnit.

## Arquivos prováveis

`app/src/features/tasks/domain/*.ts`, `app/test/tasks-domain.test.ts`, `api/src/main/java/dev/ritmo/tasks/domain/*.java`, `api/src/test/java/dev/ritmo/TaskRulesTests.java`, `contracts/primeiro-marco/task-fixtures.json`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test
cd api && ./gradlew check
```

## Comments

Pode correr em paralelo com 01: não toca arquivo-gargalo. Se 01 ainda não criou `dev.ritmo.tasks`, criar só o subpacote `domain` (sem `@Service`).

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Não há mais flag de teste para L4/L5. Continua `ready-for-agent`.
