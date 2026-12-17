# Correção das dependências vulneráveis — varredura de 17/12/2026

- **Branch:** `fix/cve-2026-12-17` (a partir de `main` em `b166e16`; sem push, sem merge)
- **Worktree:** `/home/dev/code/AssistentePessoal-cve-fix`
- **Relatório de origem:** `relatorio-cve-2026-12-17.md` (varredura cve.now)
- Gerenciadores usados: pnpm 10.32.1 (via corepack, conforme `packageManager`) e Gradle wrapper do projeto com `--write-locks`.

## O que foi corrigido

### web/ (PWA pausada) — commit `fix(web)`

| Pacote | De → Para | Tipo | Fecha |
|---|---|---|---|
| vite | 8.3.5 → 8.3.8 | direta (dev) | CVE-2026-140097 — **KEV**, crítica |
| react-router | 8.5.0 → 8.5.5 | direta | CVE-2026-139995, CVE-2026-139996 (altas) |
| ajv | 8.17.1 → 8.18.0 | direta | CVE-2025-69873 (baixa) |
| cross-spawn | 7.0.6 → 7.1.2 | override `^7.1.1` | CVE-2026-137199 (crítica), -137198, -137197 (altas) |
| flatted | 3.4.4 → 3.6.1 | override `^3.5.0` | GHSA-2PMX/-362P/-RPVG (altas), GHSA-W3XW (média) |
| semver | 6.3.1 → 6.3.2; 7.8.5 → 7.8.6 | overrides `semver@6`, `semver@7` | CVE-2026-137201 (média) |
| serialize-javascript | 7.1.2 → 7.1.5 | override | CVE-2026-115754 (baixa) |
| terser | 5.51.2 → 5.51.4 | override | CVE-2026-140012 (média) |

### app/ (React Native/Expo) — commit `fix(app)`

Nenhuma dependência direta estava vulnerável; tudo foi feito em `pnpm.overrides`.

| Pacote | De → Para | Override | Fecha |
|---|---|---|---|
| cross-spawn | 7.0.6 → 7.1.2 | `^7.1.1` (novo) | CVE-2026-137199 (crítica), -137198, -137197 (altas) |
| node-forge | 1.4.3 → 1.4.5 | `^1.4.3` → `^1.4.5` | todos os 17 GHSAs/CVE da 1.4.3 (8 altos, 5 médios, 4 baixos) — cve.now não acusa nada na 1.4.5 |
| ws | 7.5.13 → 7.5.15; 8.21.3 → 8.23.3 | `ws@7`, `ws@8` (novos) | CVE-2026-140009 (alta) |
| js-yaml | 3.15.2 → 3.15.3; 4.3.2 → 4.3.3 | `js-yaml@3`, `js-yaml@4` (novos) | GHSA-2XRW-5P2Q-H55J (alta) |
| tar-fs | 2.1.5 → 2.1.6 | `tar-fs@2` (novo) | CVE-2026-145489 (alta) |
| flatted | 3.4.4 → 3.6.1 | `^3.5.0` (novo) | GHSA-2PMX/-362P/-RPVG (altas), GHSA-W3XW |
| semver | 6.3.1 → 6.3.2; 7.8.5 → 7.8.6 | `semver@6`, `semver@7` (novos) | CVE-2026-137201 (média) |
| terser | 5.51.2 → 5.51.4 | `^5.51.3` (novo) | CVE-2026-140012 (média) |
| minimatch | 11.0.9 → 11.0.16 | `minimatch@10` `^11.0.1` → `^11.0.10`; `minimatch@11` `^11.0.10` (novo) | CVE-2026-141514, GHSA-2MVF, GHSA-49WM (baixas) |

### api/ (Spring Boot) — commit `fix(api)`

| Pacote | De → Para | Como | Fecha |
|---|---|---|---|
| Spring Boot (plugin + BOM) | 4.1.3 → 4.1.4 | patch | traz o resto abaixo; também sobe Spring 7.0.12, Security 7.1.4, Tomcat 11.0.30, Micrometer 1.17.4, Log4j API 2.25.6 |
| org.postgresql:postgresql (produção) | 42.7.14 → 42.7.15 | via Boot 4.1.4 | 8 CVEs (6 altos, 2 médios) + 7 GHSAs baixos/médios — 0 achados na 42.7.15 |
| tools.jackson:jackson-bom / jackson-core (produção) | 3.1.8 → 3.1.10 | `platform('tools.jackson:jackson-bom:3.1.10')` (Boot 4.1.4 ainda traz 3.1.9) | CVE-2026-142547 (média) |
| commons-codec (teste) | 1.21.0 → 1.23.0 | `constraints` em `testImplementation` | CVE-2026-119078 (crítica) |
| org.objenesis:objenesis (teste) | 3.3 → 3.6 | `constraints` em `testImplementation` | CVE-2026-116486 (baixa) |

## O que ficou e por quê

**Sem correção publicada (acompanhar):**
- `uri-js` 4.4.1 (app, web) — CVE-2026-93690 (alta), CVE-2026-93751; pacote abandonado, vem do `ajv@6` do eslint.
- `braces` 3.0.3 (app) — CVE-2026-93687 (alta).
- `ws` 7.5.15 / 8.23.3 (app) — GHSA-W7P6-25GG-JPPR (alta) continua sem versão corrigida.
- `picomatch` 2.3.2 / 4.0.7 (app, web) — CVE-2026-138148.
- `protobufjs` 7.6.6 (app, dev via `@grpc/proto-loader`) — CVE-2026-144580.
- `xml2js` 0.6.0 (app, via `@expo/config-plugins`) — CVE-2026-142213.
- `eta` 4.6.0 (web, via workbox-build) — GHSA-3V9Q-3QPJ-2Q9M.
- `glob` 14.0.9 (app) — GHSA-PH72-6QX5-M2GQ (baixa; até 15.0.4 afetada).
- `jackson-databind` 3.1.10 (api, produção) — CVE-2026-142546 e CVE-2026-150521: cve.now acusa as duas na 3.1.10, 3.2.x e 3.3.0, e CVE-2026-150521 também na 3.3.1. O relatório original dava 3.1.10 como correção, mas a API não confirma. CVE-2026-142546 só some na 3.3.1 (minor nova do Jackson, fora do BOM do Boot 4.1).
- `android-json` 0.0.20131108.vaadin1 (api, só teste) — CVE-2026-110974.

**Precisa de decisão (major ou quebra):**
- `@babel/generator` 7.29.x (app, web) — GHSA-3FX7-QVCV-CFFR (alta). cve.now acusa **todas** as 7.29.x (inclusive a 7.29.15 que o relatório indicava); correção só na 8.1.3 (Babel 8). Depende do Expo/React Native aceitarem Babel 8.
- `minimatch@10` → 11 no **web**: o override quebrou o `pnpm build` (o `glob@11` do workbox-build parou de encontrar arquivos: "Couldn't find configuration for either precaching or runtime caching"). Revertido; minimatch 10.2.6 segue com CVE-2026-140006 e CVE-2026-118764 (médias). Corrigir exige workbox-build novo ou troca de major.
- `glob` 11.1.0 (web) e 7.2.3 / 10.5.0 (app) — correção só em 14.0.6 (major); vêm de workbox-build e jest/istanbul.
- `minimatch` 9.0.9 (app) — correção só na 11 (major); vem de jest/glob@10.
- `plist` 3.1.1 → 5.0.1 (app, prebuild iOS), `open` 8.4.2 → 11.0.0 (app, dev middleware, só Windows), `parse5` 7.3.0 → 8.1.1 (app, tipos de teste do jsdom): todas majors, sem override seguro sem testar o prebuild/dev server.

**Observação:** `CLAUDE.md` §2 ainda diz "Spring Boot 4.1.3"; não alterei o documento (a mudança é só de patch), fica a critério de Pedro.

## Verificação

| Parte | Comando | Resultado |
|---|---|---|
| web | `corepack pnpm typecheck` | ok (o typecheck do web lê `../app`, por isso o app foi instalado antes) |
| web | `corepack pnpm lint` | ok |
| web | `corepack pnpm test` | 30/30 |
| web | `corepack pnpm build` | ok (15 assets no precache) depois de tirar o override `minimatch@10` |
| app | `corepack pnpm typecheck` | ok |
| app | `corepack pnpm lint` | ok |
| app | `corepack pnpm test` | domínio 506/506; componentes 133/133. Na primeira rodada 3 testes de componente falharam e passaram em todas as reexecuções (2× `test:components` e mais uma `pnpm test` completa): instabilidade, sem relação com as versões |
| app | `CI=1 EXPO_PUBLIC_RITMO_API_ORIGIN=https://api.example.test pnpm exec expo export --platform android` | ok (bundle Hermes de 5,5 MB; a origem fictícia só satisfaz a checagem do `app.config.ts`) |
| api | `./gradlew dependencies --write-locks` | ok |
| api | `./gradlew check` (inclui ModularityTests, testes com Testcontainers e operationsTest) | BUILD SUCCESSFUL em 14 min 36 s; 242 testes PASSED, 0 FAILED, 24 SKIPPED (testes que dependem de variáveis de ambiente, como Android, navegador e iPhone) |

## Nova checagem no cve.now (lockfiles inteiros, lotes de 50)

| Lockfile | Pacotes antes → depois | Vulneráveis antes → depois | Achados antes → depois |
|---|---|---|---|
| `web/pnpm-lock.yaml` | 499 → 510 | 15 → 6 | 25 → 10 |
| `app/pnpm-lock.yaml` | 1.096 → 1.095 | 27 → 17 | 57 → 21 |
| `api/gradle.lockfile` | 156 → 156 | 6 → 2 | 21 → 3 |
| **Total** | 1.751 → 1.761 | **48 → 25** | **103 → 34** |

Os números de "antes" foram medidos de novo com o mesmo script, nos lockfiles da `main` (`b166e16`). No app dão 1.096/57, contra 1.131/56 no relatório original, porque a contagem de pacotes é diferente; web e api batem. Depois das correções não sobrou nenhum achado crítico nem KEV. Os altos que restam são `uri-js`, `braces` e o GHSA do `ws`, sem correção publicada, e `@babel/generator`, que precisa do Babel 8.
