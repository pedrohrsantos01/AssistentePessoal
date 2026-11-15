# 15 — Publicar API e site no Coolify (ambiente de teste interno)

Status: ready-for-human
Blocked by: 05-servir-paginas-legais-e-assetlinks.md; 06-confiar-cf-connecting-ip-das-faixas-cloudflare.md; 09-documentar-ambiente-de-teste-interno-e-backup-r2.md; 11-redigir-roteiros-de-publicacao.md; 14-configurar-cloudflare-dns-e-ssl.md

Origem: Q82, Q83, Q175. Roteiros: `docs/ops/publicacao-android/coolify.md`, `api/ops/ambiente-teste-interno.md`.

## Critérios de aceite

- Projeto `ritmo` isolado dos demais projetos do Coolify; Postgres descartável sem porta publicada.
- API e site publicados; `/api` → API sem StripPrefix; demais → site.
- Variáveis conforme 09 (exceção Q175 explícita), `RITMO_TRUSTED_PROXY_PEERS` medido, `RITMO_CLOUDFLARE_RANGES` da lista versionada.
- Backup lógico diário no R2 configurado e primeira execução confirmada; retenção de 7 dias e restauração de prova no primeiro backup (Q221 (15/11/2026)).
- Pedro retorna digest/hash das imagens publicadas e horário do primeiro backup (sem segredos).

## Desbloqueia

17 (API em produção, Q82) e 18.

## Resultado

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Continua `ready-for-human`.
