# 05 — Servir páginas legais e assetlinks pelo Nginx

Status: ready-for-agent
Blocked by: 04-redigir-politica-e-termos.md

Origem: Q89, Q92; reaproveita o padrão endurecido de `web/deploy/nginx.conf` sem publicar a PWA técnica.

## Escopo

- Diretório `site/` com HTML estático sem JS (tokens de cor/fonte em CSS próprio, fontes locais), `Dockerfile` (Nginx por digest, sem privilégios, porta 8080, filesystem somente leitura, `/tmp` gravável).
- `site/deploy/nginx.conf`: `/privacidade` e `/termos` (200, `text/html`, `no-cache`); `/.well-known/assetlinks.json` (200, `application/json`, sem redirect, `no-cache`); `/api` e `/api/` → 404 (fail closed, Traefik roteia antes); demais → 404 `no-store`; headers nosniff/referrer/frame.
- `/password-reset` (Q217 (15/11/2026)): página estática sem JS, "abra este link no Android com o Ritmo instalado"; o fragmento não é lido nem consumido; `no-store`.
- `/excluir-conta` (Q220 (15/11/2026)): página estática com o texto da issue 04 (200, `text/html`, `no-cache`).
- Modelo `assetlinks.json` com `dev.ritmo.app` e marcador de SHA-256 que **falha a verificação** se não substituído; script `site/scripts/verify-assetlinks.mjs` valida JSON, pacote e formato `AA:BB:…` (32 bytes).
- Prova local finita com container e `curl` (sem deixar processo rodando).

## Critérios de aceite

- Prova local: status/content-type/cache de cada rota (inclusive `/password-reset` e `/excluir-conta`, sem `<script>`); arquivo inexistente nunca devolve HTML 200; `/api/x` → 404.
- Verificador recusa o marcador e aceita um SHA de exemplo sintético.
- Nenhuma referência a `web/dist`/`dist-iphone`.

## Arquivos

`site/**` (novo), `site/deploy/nginx.conf`, `site/Dockerfile`, `site/scripts/verify-assetlinks.mjs`, `site/README.md` (instruções de build, não relatório).

## Verificação

```bash
docker build -t ritmo-site-test site && docker run --rm -d -p 127.0.0.1:18080:8080 --name ritmo-site-test --read-only --tmpfs /tmp ritmo-site-test
curl -sI http://127.0.0.1:18080/privacidade; curl -sI http://127.0.0.1:18080/.well-known/assetlinks.json; curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/api/v1/x
docker stop ritmo-site-test
node site/scripts/verify-assetlinks.mjs site/.well-known/assetlinks.json   # deve falhar até a issue 16
```

## Resultado

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. `/password-reset` estática sem JS (Q217) e `/excluir-conta` (Q220). Continua `ready-for-agent`.
