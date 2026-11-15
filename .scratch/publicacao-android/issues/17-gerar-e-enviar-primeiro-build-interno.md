# 17 — Gerar e enviar o primeiro build ao teste interno

Status: ready-for-human
Blocked by: 01-configurar-perfis-eas-e-build-de-producao.md; 02-declarar-app-links-de-recuperacao.md; 03-propor-icone-adaptive-e-splash.md; 08-exibir-banner-ambiente-de-teste.md; 12-criar-projeto-eas.md; 13-criar-app-e-teste-interno-no-play-console.md; 15-publicar-api-e-site-no-coolify.md; 16-preencher-assetlinks-com-sha256.md

Origem: Q82, Q88, Q90.

## Critérios de aceite

- Pedro executa `eas build --platform android --profile production` e `eas submit --platform android --profile production` (faixa `internal`).
- Build 0.2.0 com `versionCode` atribuído pelo EAS remoto; Pedro retorna versionCode e ID do build EAS.
- Agente inspeciona o AAB baixado (`bundletool dump manifest`): pacote, versão, permissões, intent filter, ausência de cleartext/`networkSecurityConfig`, flag de teste ativa.

## Resultado

Concluída: não

## Comments
