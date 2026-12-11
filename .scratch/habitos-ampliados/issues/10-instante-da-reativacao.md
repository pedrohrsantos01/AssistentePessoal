# 10 · Gravar o instante da reativação

Status: ready-for-agent
Blocked by: 09-unificar-regra-de-dia-devido.md

Origem: Q304, Q309 e Q317 (rodada 21 de [lacunas.md](../../fase1-fatias/lacunas.md)); limite registrado na [issue 08](08-corrigir-achados-da-revisao.md); [REQ-HAB-007](../../../specs/02-habitos.md#req-hab-007--editar-e-arquivar-hábito).

## Escopo

Migration nova com `habits.reactivated_at timestamptz null`, gravada com o instante do aceite da reativação. A regra de recusa de registro tardio (`day_invalid`) passa a usar esse instante.

## Critérios de aceite

- Recusa: ocorrência entre `archived_at` e `reactivated_at`, ou ocorrência posterior a `reactivated_at` para dia anterior a `series_start_day_key`. Aceita: ocorrência anterior ao arquivamento, inclusive quando arquivar e reativar ocorrem no mesmo dia lógico (Q302).
- Q317: a reativação mantém `archived_at`. "Arquivado" passa a ser `archived_at is not null and (reactivated_at is null or archived_at > reactivated_at)`, inclusive no índice de título único entre ativos, nos filtros de Briefing, teto e `inSeries`, e na saída do contrato (que continua enviando `archivedAt` só quando arquivado). `specs/00` atualiza a semântica de `archived_at`.
- Guarda só a última reativação (Q309). Linhas com `series_start_day_key` e sem `reactivated_at` seguem a regra atual pelo dia lógico.
- XP e ofensiva continuam concordando sobre o dia aceito (Q301).
- `specs/00-modelo-de-dados.md` atualizado no mesmo commit da migration. Contrato: decidir se `reactivatedAt` precisa ir ao app; se o app não usa, não expor. Migration sobre base existente testada.
- Teste Java com arquivar e reativar no mesmo dia lógico e registro offline anterior aceito, registro durante o arquivamento recusado e isolamento entre contas.
- Checks integrais: `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check`.

## Resultado
