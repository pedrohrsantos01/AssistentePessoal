# 16 — Preencher assetlinks.json com o SHA-256 da Play

Status: ready-for-agent
Blocked by: 05-servir-paginas-legais-e-assetlinks.md; 13-criar-app-e-teste-interno-no-play-console.md

Origem: Q89.

## Escopo

- Substituir o marcador pelo SHA-256 da app signing key informado por Pedro; `relation: delegate_permission/common.handle_all_urls`, `package_name: dev.ritmo.app`. Sem entrada adicional: o `preview` usa `dev.ritmo.preview` sem App Links verificados (Q216 (15/11/2026)).

## Critérios de aceite

- `node site/scripts/verify-assetlinks.mjs site/.well-known/assetlinks.json` passa.
- Prova local do container (issue 05) repetida com o arquivo final.
- Pedro republica o site (passo de 15) após o merge.

## Arquivos

`site/.well-known/assetlinks.json`.

## Resultado

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Continua `ready-for-agent`.
