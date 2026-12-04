# 11 — Redigir roteiros de publicação para Pedro

Status: ready-for-human
Blocked by: none (o roteiro de Coolify referencia 09 e pode ser revisado quando 09 fechar)

Origem: CLAUDE.md §Infra; Q82, Q88, Q89, Q174.

## Escopo

Roteiros passo a passo em `docs/ops/publicacao-android/`, cada um com pré-requisitos, passos, o que **retornar ao agente** (só valores públicos) e como desfazer:

1. `eas.md` — `eas login`, `eas init` no `app/`, conferir `projectId`/owner, `eas credentials` (keystore de upload gerada pelo EAS), sem copiar keystore para o repositório.
2. `play-console.md` — criar app (`dev.ritmo.app`, nome Ritmo, gratuito, pt-BR), Play App Signing, faixa de teste interno, lista de testadores, conta de serviço Google Cloud com papel mínimo para `eas submit` (JSON só no EAS/cofre), primeiro upload manual se o Console exigir, onde copiar o SHA-256 da **app signing key**.
3. `cloudflare.md` — `A ritmo` proxied para o IP da VPS, SSL Full (strict) com certificado ACME Let's Encrypt do Coolify (HTTP-01 pela Cloudflare na porta 80 liberada às faixas, Q211 (15/11/2026)), "Always Use HTTPS", regra de cache Bypass para `/api/*`, sem Bot Fight/challenge em `/.well-known/*` e `/api/*`, HSTS só na origem (Traefik), DNS-only para Resend.
4. `coolify.md` — projeto `ritmo` isolado; Postgres descartável; API (imagem/Dockerfile existente) e site (`site/Dockerfile`); rotas Traefik `/api` → API (sem StripPrefix), demais → site; medir peer do Traefik para `RITMO_TRUSTED_PROXY_PEERS`; variáveis de 09; backup R2.
5. `assetlinks.md` — onde ler o SHA-256, como entregá-lo ao agente, validação por `https://digitalassetlinks.googleapis.com/v1/statements:list`.
6. `privacidade-e-github.md` — criar a caixa `privacidade@phsdev.com` no MX Hostinger (Q219 (15/11/2026)) e o remoto GitHub com Actions habilitado (Q212 (15/11/2026)), para a issue 20.
7. `resend` — referência a `api/ops/domain-and-email-setup.md` e aceite-m1/02, sem duplicar.

## Critérios de aceite

- Nenhum segredo, IP ou identificador privado no texto.
- Cada passo diz quem executa (Pedro) e qual issue desbloqueia.
- Links internos válidos.

## Arquivos

`docs/ops/publicacao-android/{eas,play-console,cloudflare,coolify,assetlinks,privacidade-e-github}.md` (novos), README de índice.

## Resultado

Concluída: sim, para revisão de Pedro (16/11/2026, commit 37bd9ae)

`docs/ops/publicacao-android/`: `README.md` (índice e ordem), `eas.md`, `play-console.md`, `cloudflare.md`, `coolify.md`, `assetlinks.md`, `privacidade-e-github.md`; Resend por referência a `api/ops/domain-and-email-setup.md` e aceite-m1/02. Cada roteiro: pré-requisitos, quem executa, issue que desbloqueia, valores públicos a devolver e como desfazer. Sem segredo, IP ou identificador privado. O roteiro de Coolify referencia `api/ops/ambiente-teste-interno.md` da issue 09 (outra frente); revisar quando ela fechar.

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Certificado (Q211) definido; roteiro da issue 20 acrescentado. Continua `ready-for-agent`.
