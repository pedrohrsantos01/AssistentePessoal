# 18 — Verificar publicação externa (somente leitura)

Status: ready-for-agent
Blocked by: 15-publicar-api-e-site-no-coolify.md; 16-preencher-assetlinks-com-sha256.md; ../../aceite-m1/issues/02-preparar-dominio-e-resend.md

Origem: Q174, Q175, Q89; [proxy-activation](../../../api/ops/proxy-activation.md).

## Escopo

Somente requisições de leitura e de API com conta sintética; nenhuma alteração de configuração externa.

## Critérios de aceite

- TLS ≥ 1.2, cadeia válida para `ritmo.phsdev.com`, HTTP → HTTPS, HSTS presente.
- `/privacidade`, `/termos` 200 `text/html`; `/.well-known/assetlinks.json` 200 `application/json` sem redirect; Digital Asset Links API retorna a declaração.
- `/api/v1/...` responde da API (não HTML); arquivo inexistente 404.
- Spoofing: `CF-Connecting-IP` forjado enviado pela Cloudflare e diretamente à origem não altera a quota (bucket de IP esperado).
- Relatório em `docs/analises/<data>-publicacao-android-externa.md` sem IPs/segredos.

## Verificação

```bash
curl -sI https://ritmo.phsdev.com/privacidade
curl -sI https://ritmo.phsdev.com/.well-known/assetlinks.json
curl -s 'https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://ritmo.phsdev.com&relation=delegate_permission/common.handle_all_urls'
```

## Resultado

Concluída: não

## Comments
