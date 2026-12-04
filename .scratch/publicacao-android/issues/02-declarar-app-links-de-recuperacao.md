# 02 — Declarar App Links de recuperação de senha

Status: ready-for-agent
Blocked by: 01-configurar-perfis-eas-e-build-de-producao.md

Origem: Q89; [aceite-m1/03](../../aceite-m1/issues/03-integrar-recuperacao-nativa-android.md) (esta issue entrega a parte de configuração; aceite ponta a ponta continua lá e na issue 19).

## Escopo

- Intent filter `VIEW`/`BROWSABLE`/`DEFAULT`, `android:autoVerify="true"`, `scheme=https`, `host=ritmo.phsdev.com`, `path=/password-reset` (exato, coerente com `reset-link.ts`), derivado de `EXPO_PUBLIC_RITMO_API_ORIGIN`.
- Só no produto. O `preview` (`dev.ritmo.preview`) não declara `autoVerify` nem entra no `assetlinks.json` (Q216 (15/11/2026)); variantes de harness não declaram host real.
- Parser existente inalterado: token só no fragmento, sem log.

## Critérios de aceite

- `expo config --type introspect` mostra exatamente um intent filter `https` com `autoVerify` para o host/caminho.
- Teste de config falha se host divergir da origem configurada ou se aparecer `pathPrefix`/`pathPattern` mais amplo.
- Testes existentes de `reset-link`/`password-reset-intent` verdes.
- `pnpm typecheck && pnpm lint && pnpm test` verdes.

## Arquivos

`app/app.config.ts`, `app/test/app-config.test.ts`.

## Verificação

```bash
cd app && pnpm test && EXPO_PUBLIC_RITMO_API_ORIGIN=https://ritmo.phsdev.com pnpm exec expo config --type introspect | grep -A8 autoVerify
```

Verificação no aparelho (`adb shell pm get-app-links dev.ritmo.app`) depende das issues 15, 16 e 17.

## Resultado

Concluída: parcial (16/11/2026, commit 5c2c1ad, junto com a issue 01)

- Só o produto declara um intent filter `VIEW` + `BROWSABLE`/`DEFAULT`, `autoVerify=true`, `https`, host derivado de `EXPO_PUBLIC_RITMO_API_ORIGIN`, `path=/password-reset` exato. Preview e harnesses não declaram.
- Introspect confirma exatamente um filtro `https` com `android:autoVerify="true"` para `ritmo.phsdev.com` + `/password-reset`, além do filtro `ritmo://` preexistente.
- Teste de config falha se o host divergir da origem ou se houver `pathPrefix`/`pathPattern`. Parser `reset-link.ts` e testes existentes intocados e verdes.

Pendente: manifesto do AAB (mesmo bloqueio de gradle da issue 01) e `pm get-app-links` no aparelho (issues 15–17, 19).

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Continua `ready-for-agent`.
