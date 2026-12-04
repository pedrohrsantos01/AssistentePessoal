# 01 — Configurar perfis EAS e build de produção

Status: ready-for-agent
Blocked by: none

Origem: Q88, Q90, Q173; [spec](../spec.md) §4.1. Perfil `preview` usa pacote `dev.ritmo.preview`, mesma origem, sem App Links verificados (Q216 (15/11/2026)).

## Escopo

- `app/eas.json`: `cli.appVersionSource: "remote"`; perfil `production` (AAB, `autoIncrement: true`, `env.EXPO_PUBLIC_RITMO_API_ORIGIN=https://ritmo.phsdev.com`); perfil `preview` (APK, `distribution: internal`, pacote `dev.ritmo.preview`, Q216 (15/11/2026)); `submit.production.android.track: "internal"` sem caminho de credencial versionado.
- `app/app.json`/`app.config.ts`: `version 0.2.0` no produto (variantes read-only mantêm 0.1.0/0.1.1); `package.json` 0.2.0.
- Build de produção (nenhuma flag de harness) falha se `EXPO_PUBLIC_RITMO_API_ORIGIN` não for origem `https:` exata, sem caminho/barra final.
- `android.blockedPermissions`: `android.permission.SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE` somente no produto.
- Produto sem `android:networkSecurityConfig` e sem `usesCleartextTraffic=true`.
- Variantes de harness/journey inalteradas (pacotes, flags e `scripts/verify-android-journey.ps1`).
- `projectId` EAS: deixar ponto de leitura (`extra.eas.projectId` vindo de env pública) sem valor inventado; valor chega pela issue 12.

## Critérios de aceite

- `pnpm exec expo config --type public` com env de produção mostra `dev.ritmo.app`, `0.2.0`, sem as permissões bloqueadas.
- `pnpm exec expo config --type introspect` mostra manifesto sem `SYSTEM_ALERT_WINDOW`, storage, `networkSecurityConfig` e cleartext.
- Origem ausente, `http:` ou com caminho lança erro de config.
- Prebuild + `gradlew :app:bundleRelease` local (assinatura de debug, só inspeção) gera AAB cujo manifesto (`bundletool dump manifest`) confirma o acima.
- Teste automatizado de config cobre produto e as variantes `journey`/`http`/`technical`.
- `pnpm typecheck && pnpm lint && pnpm test` verdes; jornada Android visível (`scripts/verify-android-journey.ps1`) continua verde.

## Arquivos

`app/eas.json` (novo), `app/app.config.ts`, `app/app.json`, `app/package.json`, `app/test/app-config.test.ts` (novo).

## Verificação

```bash
cd app && EXPO_PUBLIC_RITMO_API_ORIGIN=https://ritmo.phsdev.com pnpm exec expo config --type introspect
pnpm typecheck && pnpm lint && pnpm test
```

## Resultado

Concluída: parcial (16/11/2026, commit 5c2c1ad)

- `app/eas.json`: `appVersionSource: remote`; `production` AAB com `autoIncrement`, origem `https://ritmo.phsdev.com` e flag do banner; `preview` APK `distribution: internal`, `RITMO_APP_VARIANT=preview` → `dev.ritmo.preview` (Q216); `submit.production.android.track: internal` sem caminho de credencial.
- `app/app.config.ts` exporta `resolveAppConfig`: produto e preview exigem origem `https:` exata (sem caminho, barra final, query ou credenciais) e lançam `product_api_origin_required|invalid`; `blockedPermissions` (`SYSTEM_ALERT_WINDOW`, `READ/WRITE_EXTERNAL_STORAGE`) só em produto/preview; harnesses inalterados. `version` 0.2.0 em `app.json`/`package.json`; read-only mantém 0.1.0/0.1.1.
- `projectId`: lido de `RITMO_EAS_PROJECT_ID` (não `EXPO_PUBLIC_`, para não entrar no bundle) → `extra.eas.projectId`; sem valor até a issue 12.
- `expo config --type introspect` (produto): `dev.ritmo.app` 0.2.0; as três permissões com `tools:node="remove"`; sem `networkSecurityConfig` nem `usesCleartextTraffic`. Preview: `dev.ritmo.preview`, sem `autoVerify`. Journey mantém `@xml/ritmo_harness_network_security`. Origem `http:` falha o config.
- `test/app-config.test.ts`: 16 testes (produto, 7 origens inválidas, preview, projectId, journey/http/technical, read-only, eas.json).
- Checks do app em 16/11: typecheck e lint verdes; 232 testes de domínio (231 ok, 1 skip preexistente) e 60 de componentes verdes.

Pendente: `gradlew :app:bundleRelease` + `bundletool dump manifest` e a jornada Android visível. O build local passou do prebuild mas estourou 50 min na configuração com a máquina em load 80–130; o coordenador suspendeu gradle. Repetir com a máquina livre.

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. `preview` com pacote próprio (Q216). Continua `ready-for-agent`.
