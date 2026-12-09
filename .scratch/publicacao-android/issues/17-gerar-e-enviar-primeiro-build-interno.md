# 17 — Gerar e enviar o primeiro build ao teste interno

Status: ready-for-human
Blocked by: 01-configurar-perfis-eas-e-build-de-producao.md; 02-declarar-app-links-de-recuperacao.md; 03-propor-icone-adaptive-e-splash.md; 04-redigir-politica-e-termos.md; 08-exibir-banner-ambiente-de-teste.md; 10-rascunhar-seguranca-dos-dados-e-classificacao.md; 12-criar-projeto-eas.md; 13-criar-app-e-teste-interno-no-play-console.md; 15-publicar-api-e-site-no-coolify.md; 16-preencher-assetlinks-com-sha256.md

Origem: Q82, Q88, Q90, Q283.

## Critérios de aceite

- Pedro executa `eas build --platform android --profile production` e `eas submit --platform android --profile production` (faixa `internal`).
- Build 0.2.0 a partir da `main` integrada, com `versionCode` atribuído pelo EAS remoto. Registrar commit de origem, `versionCode` e ID do build EAS.
- Conferir se os textos legais e os rascunhos da Play descrevem o conteúdo do commit enviado. O preenchimento no Console segue a issue 19.
- Agente inspeciona o AAB baixado (`bundletool dump manifest`): pacote, versão, permissões, intent filter, ausência de cleartext/`networkSecurityConfig`, flag de teste ativa.

## Resultado

Concluída: não

## Comments
