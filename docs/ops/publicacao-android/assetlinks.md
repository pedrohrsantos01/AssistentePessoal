# assetlinks.json — SHA-256 da app signing key (issues 13 → 16)

Quem executa: **Pedro** lê o valor; **agente** grava e valida (issue 16).

## Passos

1. Play Console → app `dev.ritmo.app` → Configuração → Integridade do app → Assinatura de apps.
2. Copiar a impressão digital **SHA-256 do "certificado da chave de assinatura do app"** (formato `AA:BB:…`, 32 pares). Não usar o da chave de upload nem o do build `preview` (Q216: o `preview` não entra no arquivo).
3. Enviar o valor ao agente (é público). O agente substitui o marcador em `site/.well-known/assetlinks.json` e roda:

```bash
node site/scripts/verify-assetlinks.mjs site/.well-known/assetlinks.json
```

4. Pedro reimplanta o site no Coolify (issue 15).
5. Validação pública (agente, issue 18, somente leitura):

```bash
curl -s 'https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://ritmo.phsdev.com&relation=delegate_permission/common.handle_all_urls'
```

A resposta deve listar `dev.ritmo.app` com o mesmo SHA-256. No aparelho (issue 19): `adb shell pm get-app-links dev.ritmo.app` mostra `ritmo.phsdev.com: verified`; se não, `adb shell pm verify-app-links --re-verify dev.ritmo.app`.

## Como desfazer

- Voltar o arquivo ao marcador desliga a verificação; o app passa a abrir o link pelo seletor/navegador (a página `/password-reset` explica que o link só funciona no app).
