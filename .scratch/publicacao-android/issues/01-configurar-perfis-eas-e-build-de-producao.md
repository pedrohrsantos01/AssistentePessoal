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

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. `preview` com pacote próprio (Q216). Continua `ready-for-agent`.
