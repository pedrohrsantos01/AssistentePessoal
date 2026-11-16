# Site estático de ritmo.phsdev.com

Páginas públicas do teste interno Android (issues 04/05 de `.scratch/publicacao-android`). HTML sem JavaScript, CSS com os tokens do skin Holograma (spec/11) e Chakra Petch local (SIL OFL, `assets/fonts/chakra-petch-OFL.txt`). Não contém nem referencia a PWA técnica de `/web`.

| Rota | Arquivo | Tipo | Cache |
|---|---|---|---|
| `/privacidade` | `privacidade/index.html` | `text/html` | `no-cache` |
| `/termos` | `termos/index.html` | `text/html` | `no-cache` |
| `/excluir-conta` | `excluir-conta/index.html` | `text/html` | `no-cache` |
| `/password-reset` | `password-reset/index.html` (Q217) | `text/html` | `no-store` |
| `/.well-known/assetlinks.json` | `.well-known/assetlinks.json` | `application/json` | `no-cache` |
| `/assets/*` | `assets/` | por extensão | `no-cache` |
| `/api`, `/api/*` e qualquer outra | — | 404 | `no-store` |

`deploy/nginx.conf` roda sem privilégios na porta 8080, com filesystem somente leitura e `/tmp` gravável. No Coolify, o Traefik envia `/api` à API e o resto a este container (roteiro em `docs/ops/publicacao-android/coolify.md`).

## Antes de publicar

- O texto legal só é publicado depois da aprovação de Pedro na issue 04. Marcadores de preenchimento pendente bloqueiam a publicação; `scripts/verify-site.sh` avisa se algum aparecer.
- `assetlinks.json` contém um marcador que falha a verificação até a issue 16 colocar o SHA-256 da app signing key:

```bash
node site/scripts/verify-assetlinks.mjs site/.well-known/assetlinks.json   # falha com o marcador
node --test site/scripts/verify-assetlinks.test.mjs
```

## Prova local

Finita, sem deixar container rodando (exige Docker):

```bash
bash site/scripts/verify-site.sh
```

Constrói a imagem, sobe em `127.0.0.1:18080` com `--read-only --tmpfs /tmp`, confere status, tipo e cache de cada rota, ausência de `<script>`, 404 para `/api/x` e arquivos inexistentes, 405 para POST, e remove o container.
