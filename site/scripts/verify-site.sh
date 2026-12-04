#!/usr/bin/env bash
# Finite local proof for the static site (issue 05): builds the image, runs it read-only on loopback,
# checks status/content-type/cache of every route and always removes its own container.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
image="ritmo-site-test:local"; name="ritmo-site-test-$$"; port="${RITMO_SITE_TEST_PORT:-18080}"; base="http://127.0.0.1:${port}"
cleanup(){ docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker build -q -t "$image" "$here" >/dev/null
docker run -d --name "$name" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges -p "127.0.0.1:${port}:8080" "$image" >/dev/null
for _ in $(seq 1 50); do curl -s -o /dev/null "$base/privacidade" && break; sleep 0.2; done
failures=0
check(){ # path status content-type-prefix cache
  local path="$1" status="$2" type="$3" cache="$4" headers code ctype ccache
  headers="$(curl -s -D - -o /dev/null "$base$path")"
  code="$(printf '%s' "$headers" | head -1 | awk '{print $2}')"
  ctype="$(printf '%s' "$headers" | tr -d '\r' | awk -F': ' 'tolower($1)=="content-type"{print $2}')"
  ccache="$(printf '%s' "$headers" | tr -d '\r' | awk -F': ' 'tolower($1)=="cache-control"{print $2}')"
  if [[ "$code" != "$status" || ( -n "$type" && "$ctype" != "$type"* ) || "$ccache" != "$cache" ]] || ! printf '%s' "$headers" | grep -qi '^x-content-type-options: nosniff'; then
    echo "FALHOU $path: status=$code type=$ctype cache=$ccache"; failures=$((failures+1))
  else echo "ok $path $code $ctype $ccache"; fi
}
check /privacidade 200 text/html no-cache
check /termos 200 text/html no-cache
check /excluir-conta 200 text/html no-cache
check /password-reset 200 text/html no-store
check /.well-known/assetlinks.json 200 application/json no-cache
check /assets/site.css 200 text/css no-cache
check /api 404 "" no-store
check /api/v1/x 404 "" no-store
check / 404 "" no-store
check /index.html 404 "" no-store
check /privacidade/ 404 "" no-store
check /nao-existe.js 404 "" no-store
check /assets/nao-existe.css 404 "" no-cache
for page in privacidade termos excluir-conta password-reset; do
  if curl -s "$base/$page" | grep -qi '<script'; then echo "FALHOU $page contém <script>"; failures=$((failures+1)); fi
done
if [[ "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$base/privacidade")" != 405 ]]; then echo "FALHOU POST não recusado"; failures=$((failures+1)); fi
if docker logs "$name" 2>&1 | grep -qi '\[emerg\]\|\[error\]'; then echo "FALHOU erros no log do nginx"; failures=$((failures+1)); fi
node "$here/scripts/verify-assetlinks.mjs" "$here/.well-known/assetlinks.json" >/dev/null 2>&1 && echo "aviso: assetlinks já preenchido" || echo "ok assetlinks ainda com marcador (esperado até a issue 16)"
# Padrão com classe de caracteres para o próprio script não casar com a busca de marcadores pendentes.
if grep -rq 'A PREENCHE[R]' "$here"/*/index.html; then echo "aviso: páginas ainda têm marcadores de preenchimento pendente; não publicar"; fi
[[ $failures -eq 0 ]] && echo "prova local aprovada" || { echo "$failures falha(s)"; exit 1; }
