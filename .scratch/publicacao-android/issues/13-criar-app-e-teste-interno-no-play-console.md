# 13 — Criar app e faixa de teste interno no Play Console

Status: ready-for-human
Blocked by: 11-redigir-roteiros-de-publicacao.md

Origem: Q82, Q89. Roteiro: `docs/ops/publicacao-android/play-console.md`.

## Critérios de aceite

- App `dev.ritmo.app` criado; Play App Signing ativo; faixa de teste interno com lista de testadores.
- Conta de serviço com papel mínimo para `eas submit`, chave guardada no EAS/cofre.
- Pedro retorna o **SHA-256 da app signing key** (público) e confirma se o Console exige exclusão de conta/URL na faixa interna (registro; a decisão Q220 (15/11/2026) já cobre a faixa interna com `/excluir-conta`).

## Desbloqueia

16 (assetlinks), 17 (submit).

## Resultado

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Continua `ready-for-human`.
