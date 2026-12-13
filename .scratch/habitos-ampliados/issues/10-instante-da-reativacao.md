# 10 · Gravar o instante da reativação

Status: done
Blocked by: 09-unificar-regra-de-dia-devido.md

Origem: Q304, Q309, Q317 e Q318 (rodada 21 de [lacunas.md](../../fase1-fatias/lacunas.md)); limite registrado na [issue 08](08-corrigir-achados-da-revisao.md); [REQ-HAB-007](../../../specs/02-habitos.md#req-hab-007--editar-e-arquivar-hábito).

## Escopo

Migration nova com `habits.reactivated_at timestamptz null`, gravada com o instante da reativação no relógio do aparelho (Q318). A regra de recusa de registro tardio (`day_invalid`) passa a usar esse instante.

## Critérios de aceite

- Recusa: ocorrência entre `archived_at` e `reactivated_at`, ou ocorrência posterior a `reactivated_at` para dia anterior a `series_start_day_key`. Aceita: ocorrência anterior ao arquivamento, inclusive quando arquivar e reativar ocorrem no mesmo dia lógico (Q302).
- Q317: a reativação mantém `archived_at`. "Arquivado" passa a ser `archived_at is not null and (reactivated_at is null or archived_at > reactivated_at)`, inclusive no índice de título único entre ativos, nos filtros de Briefing, teto e `inSeries`, e na saída do contrato (que continua enviando `archivedAt` só quando arquivado). `specs/00` atualiza a semântica de `archived_at`.
- Guarda só a última reativação (Q309). Linhas com `series_start_day_key` e sem `reactivated_at` seguem a regra atual pelo dia lógico.
- XP e ofensiva continuam concordando sobre o dia aceito (Q301).
- `specs/00-modelo-de-dados.md` atualizado no mesmo commit da migration. Contrato: decidir se `reactivatedAt` precisa ir ao app; se o app não usa, não expor. Migration sobre base existente testada.
- Teste Java com arquivar e reativar no mesmo dia lógico e registro offline anterior aceito, registro durante o arquivamento recusado e isolamento entre contas.
- Checks integrais: `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check`.

## Resultado

Concluída: sim, em 13/12/2026.

- Migration `V23__habit_reactivation_instant.sql`: coluna `habits.reactivated_at` e índice de título único entre ativos pela nova definição de "arquivado". A reativação mantém `archived_at` (Q317) e grava o instante do comando no relógio do aparelho (Q318).
- `Habits.java`: uma única condição `ARCHIVED` nos filtros de Briefing, teto, título, série e saída do contrato; `recordableInSeries` decide a recusa `day_invalid` pelos três instantes do cliente. Linhas sem `reactivated_at` seguem o dia lógico (Q309).
- Relógios divergentes: cada mudança aceita grava pelo menos o instante da anterior mais 1 µs, para que a última aceita prevaleça. Vale para a reativação e para o arquivamento seguinte.
- A série começa no dia lógico do aceite (Q301). Quando a reativação offline sincroniza em dia posterior, o registro que o mesmo aparelho fez depois dela, nos próprios dias, continua aceito.
- XP: um dia cumprido antes da nova série, registrado antes do arquivamento, recebe XP como recebe na ofensiva; só os dias a partir de um arquivamento vigente ficam fora.
- Contrato e app não mudaram: `reactivatedAt` não é usado pelo app e não é exposto.
- Testes novos: quatro em `RuntimeTests` (mesmo dia lógico com isolamento entre contas, sincronização em dia posterior, relógios divergentes e linha legada) e um em `TasksMigrationTests` (V22→V23 com base populada).
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (454 testes de domínio, 453 aprovados e 1 ignorado; 108 de componente). `./gradlew check`: 227 testes Java, 207 aprovados, nenhuma falha e 20 condicionados a emulador ou navegador, não executados nesta máquina.
- Limites: só a última reativação é guardada, então um registro feito durante um arquivamento anterior a ela não é distinguível. Um relógio adiantado na reativação pode causar a recusa de registros feitos em outro aparelho antes do instante gravado.
