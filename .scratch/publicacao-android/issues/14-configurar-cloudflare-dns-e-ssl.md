# 14 — Configurar Cloudflare DNS e SSL

Status: ready-for-human
Blocked by: 11-redigir-roteiros-de-publicacao.md

Origem: Q174; [análise phsdev.com](../../../docs/analises/2026-11-05-dominio-phsdev-com.md). Roteiro: `docs/ops/publicacao-android/cloudflare.md`.

## Critérios de aceite

- `A ritmo` → IP da VPS, proxied; SSL/TLS Full (strict) com certificado de origem ACME Let's Encrypt gerenciado pelo Coolify (Q211 (15/11/2026)); Always Use HTTPS.
- Cache Bypass em `/api/*`; nenhum desafio/bot fight em `/api/*` e `/.well-known/*`.
- `cf-origin-lock` intacto; registros Resend DNS-only (aceite-m1/02).

## Desbloqueia

15 (publicação no Coolify) e toda verificação HTTPS pública (18).

## Resultado

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Certificado de origem definido por Q211. Continua `ready-for-human`.
