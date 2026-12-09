# Publicação Android — teste interno da Play Store

Status: preparação local integrada. Primeiro build e verificação externa pendentes.

## 1. Objetivo

Publicar o primeiro AAB de `dev.ritmo.app` (versão 0.2.0) a partir da `main` integrada na faixa de **teste interno** da Play Store, assim que a API estiver disponível em `https://ritmo.phsdev.com`. Usar conta sintética sob a exceção temporária de Q175. Cada fatia seguinte da Fase 1 gera um build novo pela mesma trilha.

Q283 (06/12/2026): a referência atual da `main` inclui Tarefas, notificações locais, gamificação e Hábitos ampliados já integrados. Registrar o commit efetivo do primeiro AAB e conferir que as páginas legais e os formulários descrevem os dados, permissões e serviços desse build.

Fora do objetivo: Sentry/PostHog (Q93, fatia 10.9), PWA (pausada, Q80), iOS/TestFlight (Q80), dados reais (gate ADR-019, Q83), faixas fechada/aberta/produção da Play.

## 2. Decisões referenciadas

Numeração canônica da entrevista (`G<n>` de [lacunas](../fase1-fatias/lacunas.md) = `Q<n+80>`).

| Q | G | Conteúdo | Canônico |
|---|---|---|---|
| Q82 | G2 | Teste interno assim que a API estiver em produção; build novo por fatia | spec/07 §8 |
| Q83 | G3 | Gate ADR-019 antes de dados reais; teste interno com conta sintética até lá | spec/07 §2.3 |
| Q88 | G8 | EAS Build: `preview` (APK) e `production` (AAB); `eas submit` para teste interno | spec/07 §8 |
| Q89 | G9 | Play App Signing; chave de upload gerada/guardada pelo EAS; SHA-256 da app signing key no `assetlinks.json` | spec/07 §8 |
| Q90 | G10 | `versionCode` autoIncrement remoto do EAS; `version` manual (0.2.0 = M1 publicado; minor por fatia) | spec/07 §8 |
| Q91 | G11 | Agente propõe ícone/adaptive/splash pela identidade spec/11; Pedro aprova (ou fornece arte) | — |
| Q92 | G12 | Política/termos estáticos em `/privacidade` e `/termos`, Nginx do deploy; agente redige, Pedro aprova | spec/07 §5 |
| Q93 | G13 | Primeiro teste interno sem Sentry/PostHog; crashes pelo Android vitals | spec/07 §3 |
| Q173 | G93 | Produção sem `SYSTEM_ALERT_WINDOW`, storage e `networkSecurityConfig` do harness; rascunho de Segurança dos dados e classificação | spec/07 §8 |
| Q174 | G94 | `CF-Connecting-IP` só de faixas Cloudflare; `RITMO_TRUSTED_PROXY_PEERS` mantido; teste de spoofing | spec/07 §4.1 |
| Q175 | G95 | Exceção: `RITMO_REQUIRE_WAL=false`, banco descartável, backup lógico diário no R2, banner "ambiente de teste"; removida e banco recriado antes de dado real | spec/07 §2.3 |
| Q186 | G106 | `RITMO_CLOUDFLARE_RANGES` = lista do `cf-origin-lock`; check semanal contra `cloudflare.com/ips` alerta divergência, sem auto-atualizar | spec/07 §4.1 |

Q210–Q221 (G130–G141, 15/11/2026): ver [Lacunas resolvidas](#lacunas-resolvidas-15112026).

Contexto vigente: domínio `phsdev.com` em zona Cloudflare ([análise 05/11](../../docs/analises/2026-11-05-dominio-phsdev-com.md)); firewall `cf-origin-lock` intacto; Coolify 4.6.0 com Traefik ([inventário 04/11](../../docs/analises/2026-11-04-inventario-coolify-e-hostinger.md)); remetente `Ritmo <nao-responda@mail.ritmo.phsdev.com>` pendente em [aceite-m1/02](../aceite-m1/issues/02-preparar-dominio-e-resend.md); App Links de recuperação descritos em [aceite-m1/03](../aceite-m1/issues/03-integrar-recuperacao-nativa-android.md).

Responsabilidade (CLAUDE.md §Infra, 24/10/2026): **Pedro executa** toda configuração externa (EAS, Play Console, Coolify, DNS/Cloudflare, Resend, R2, segredos). O agente prepara código, configuração, documentos e roteiros, e faz verificações externas somente em leitura.

## 3. Estado antes da preparação da publicação (15/11/2026)

- Sem `eas.json`; build local `gradlew assembleRelease` x86_64 assinado com debug keystore (`scripts/verify-android-journey.ps1`).
- `app/app.json` base: `version 0.1.0`, nome/pacote do harness; `app.config.ts` resolve `dev.ritmo.app` quando nenhuma flag de harness está ativa.
- O manifesto gerado (`app/android`, ignorado pelo Git) declara `SYSTEM_ALERT_WINDOW`, `READ/WRITE_EXTERNAL_STORAGE` e `VIBRATE`.
- `harness/with-http-harness.cjs` só aplica o `networkSecurityConfig` de loopback com `HTTP_HARNESS` ou `JOURNEY_TEST`; precisa de prova de ausência no build de produção.
- Sem intent filter `https`/`autoVerify`; parser de link já exige `https`, mesma origem, `pathname === '/password-reset'` e token no fragmento (`app/src/core/identity/reset-link.ts`, `+native-intent.tsx`).
- Sem ícone/adaptive/splash próprios.
- Aviso de privacidade no app é um sheet provisório ("Privacidade nesta versão para testes"), sem URL pública.
- API: `ClientOrigins` confia em um único `X-Forwarded-For` de peer na allowlist `ritmo.proxy.trusted-peers`; não conhece Cloudflare. `ritmo.operations.require-wal` padrão `false` no properties, `true` no `.env.example`.
- `web/deploy/nginx.conf` é referência da PWA técnica (pausada) e não deve ser publicado como está.

## 4. Divisão de trabalho

### 4.1 Agente

| # | Entrega | Arquivos principais |
|---|---|---|
| 01 | `eas.json` (`preview` APK, `production` AAB, `appVersionSource: remote`, `autoIncrement`), perfil de produção no `app.config.ts`: `dev.ritmo.app`, `version 0.2.0`, `EXPO_PUBLIC_RITMO_API_ORIGIN=https://ritmo.phsdev.com` validada, `blockedPermissions` (`SYSTEM_ALERT_WINDOW`, storage), sem `networkSecurityConfig`/cleartext | `app/eas.json`, `app/app.config.ts`, `app/app.json`, `app/package.json`, teste de config |
| 02 | Intent filter `https://ritmo.phsdev.com/password-reset` com `autoVerify` só no produto | `app/app.config.ts` (ou plugin), teste de config |
| 03 | Proposta de ícone, adaptive icon e splash a partir dos tokens spec/11, para aprovação | `app/assets/brand/*`, `app/app.config.ts`, prancha de aprovação |
| 04 | Política de privacidade, termos e exclusão de conta alinhados ao primeiro AAB da `main` (Q283) | `site/privacidade/index.html`, `site/termos/index.html`, `site/excluir-conta/index.html`, i18n do app |
| 05 | Site estático Nginx: `/privacidade`, `/termos`, `/.well-known/assetlinks.json` (modelo), Dockerfile e prova local | `site/`, `site/deploy/nginx.conf`, `site/Dockerfile`, script de verificação |
| 06 | API: `CF-Connecting-IP` só de faixas `RITMO_CLOUDFLARE_RANGES`, teste de spoofing, spec/07 §4.1 atualizado | `api/.../shared/ClientOrigins.java`, `application.properties`, `.env.example`, testes, `api/ops/proxy-tls.md` |
| 07 | Check semanal das faixas contra `cloudflare.com/ips` com alerta | `.github/workflows/cloudflare-ranges.yml`, lista versionada (Q212 (15/11/2026)) |
| 08 | Banner "ambiente de teste" dirigido por flag | `app/src/...`, `pt-BR.ts`, teste de componente |
| 09 | Roteiro do ambiente de teste interno (exceção Q175, quarentena, backup lógico diário R2, remoção da exceção) | `api/ops/ambiente-teste-interno.md`, `api/deploy/.env.teste-interno.example` |
| 10 | Rascunho de Segurança dos dados e classificação de conteúdo alinhado ao primeiro AAB da `main` (Q283) | `docs/ops/publicacao-android/play-formularios.md` |
| 11 | Roteiros para Pedro: EAS, Play Console, Cloudflare, Coolify, assetlinks | `docs/ops/publicacao-android/*.md` |
| 16 | Preencher `assetlinks.json` com o SHA-256 informado por Pedro | `site/.well-known/assetlinks.json` |
| 18 | Verificação externa somente leitura (HTTPS, páginas, assetlinks, API, spoofing) | relatório em `docs/analises/` |

### 4.2 Pedro

| # | Execução manual | Produz |
|---|---|---|
| 12 | `eas login`, `eas init` (projeto `ritmo`), conferir `projectId` | `projectId` público para o app config |
| 13 | Play Console: criar app `dev.ritmo.app`, ativar Play App Signing, faixa de teste interno, lista de testadores, conta de serviço para `eas submit` | SHA-256 da app signing key (público) |
| 14 | Cloudflare: `A ritmo` proxied, SSL Full (strict), regras de cache/WAF do roteiro | origem HTTPS alcançável |
| 15 | Coolify: projeto `ritmo`, Postgres descartável, API e site, variáveis conforme Q175, backup R2 | API em produção sintética |
| aceite-m1/02 | Resend `mail.ritmo.phsdev.com` verificado (tarefa existente, não duplicada) | e-mail de recuperação real |
| 17 | `eas build --profile production` + `eas submit` para teste interno | build na faixa interna |
| 20 | Criar a caixa `privacidade@phsdev.com` (Q219) e o remoto GitHub (Q212) | contato LGPD ativo; check semanal ativável |
| 19 | Instalar pela Play, validar App Links/reset/banner no aparelho, preencher Segurança dos dados e classificação | aceite humano |

Aprovações de Pedro embutidas em tarefas do agente: arte (03), texto legal (04), formulários (10).

## 5. Ordem e dependências

```text
Agente, em paralelo desde já:  01  02  03  04→05  06  07  08  09  10  11      (07 ativa após remoto GitHub, issue 20)
Pedro, após 11:                12 (após 01)   13   14
                                    │          │    │
Agente:                             │     16 ◄─┘ (SHA-256)
Pedro:                              │          15 ◄── 05, 06, 09, 14
Agente (leitura):                   │          18 ◄── 15, 16, aceite-m1/02
Pedro:                              17 ◄── 01, 02, 03 aprov., 04, 08, 10, 12, 13, 15, 16
Pedro:                              19 ◄── 17, 18, 10
```

Bloqueios de verificação do agente por passos de Pedro:

| Passo de Pedro | Bloqueia verificação do agente |
|---|---|
| 12 EAS | Execução real de `eas build`/`eas config` contra o projeto; antes disso o agente valida com `expo config --type introspect` e prebuild/gradle local |
| 13 Play App Signing | Conteúdo final de `assetlinks.json` (16) e verificação de App Links (18/19) |
| 14 Cloudflare | Qualquer teste HTTPS público, cadeia/SAN, HSTS na borda (18) |
| 15 Coolify | Teste externo de spoofing de `CF-Connecting-IP`, páginas legais e assetlinks servidos, API saudável (18) |
| aceite-m1/02 Resend | Recuperação de senha ponta a ponta com e-mail real (19) |
| 17 build interno | Verificação do AAB assinado pela Play e de App Links instalados (19) |

## 6. Critérios de aceite da trilha

- AAB `dev.ritmo.app` 0.2.0 gerado da `main` integrada, com commit registrado e instalado por Pedro pela faixa de teste interno. As declarações de privacidade e da Play correspondem às capacidades do artefato.
- Manifesto de produção sem `SYSTEM_ALERT_WINDOW`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `networkSecurityConfig` e cleartext; HTTP bloqueado.
- `https://ritmo.phsdev.com/privacidade`, `/termos` e `/.well-known/assetlinks.json` servidos com 200, conteúdo aprovado e tipo correto; App Links verificados (`pm get-app-links` = `verified`).
- API atrás da Cloudflare usa `CF-Connecting-IP` só de borda Cloudflare; forjado de fora não altera a quota.
- Exceção Q175 documentada, com banner visível, backup diário no R2 comprovado e roteiro de remoção.
- Checks: app `pnpm typecheck && pnpm lint && pnpm test`; API `./gradlew check`; jornada Android visível quando a UI muda.

## Lacunas resolvidas (15/11/2026)

As 12 lacunas foram aprovadas por Pedro em 15/11/2026, todas com a recomendação (rodada 14 de [lacunas.md](../fase1-fatias/lacunas.md); G130–G141 = Q210–Q221). As decisões canônicas estão em spec/07 e spec/01.

| Lacuna | Q | Decisão |
|---|---|---|
| L1 — cadeia Cloudflare → Traefik → API | Q210 | A API usa `CF-Connecting-IP` (literal único, normalizado) só quando o peer ∈ `RITMO_TRUSTED_PROXY_PEERS` e o único `X-Forwarded-For` ∈ `RITMO_CLOUDFLARE_RANGES`; senão o comportamento atual. Traefik sem `forwardedHeaders.trustedIPs`. |
| L2 — certificado de origem para SSL Full (strict) | Q211 | ACME Let's Encrypt gerenciado pelo Coolify (HTTP-01 atravessa a Cloudflare na porta 80 liberada às faixas). |
| L3 — execução e canal do check semanal | Q212 | Workflow agendado do GitHub Actions compara `cloudflare.com/ips-v4|v6` com a lista versionada no repositório (fonte canônica das faixas) e falha com notificação do GitHub. Depende de remoto GitHub, a criar por Pedro (issue 20). |
| L4 — flag e forma do banner | Q213 | Flag de build `EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT=1`; faixa fixa, não dispensável, "Ambiente de teste — os dados podem ser apagados". |
| L5 — apps instalados quando o banco for recriado | Q214 | Enquanto Pedro for o único testador: limpar dados/reinstalar com o build que remove a exceção. Rever se houver outros testadores. |
| L6 — `RITMO_RECOVERY_QUARANTINE` | Q215 | `false`, restrito à exceção Q175 e documentado junto dela. |
| L7 — pacote do perfil `preview` | Q216 | Pacote `dev.ritmo.preview`, mesma origem, sem App Links verificados; `assetlinks.json` só com a app signing key. |
| L8 — `/password-reset` na web | Q217 | Página estática sem JS ("abra este link no Android com o Ritmo instalado"); o fragmento não é lido nem consumido. Reconciliado em aceite-m1/03. |
| L9 — acesso à política no app | Q218 | Política aberta no app via `expo-web-browser`. |
| L10 — controlador e contato | Q219 | Controlador: Pedro, pessoa física; contato `privacidade@phsdev.com` (caixa criada por Pedro, MX Hostinger; issue 20). |
| L11 — exclusão de conta exigida pela Play | Q220 | Teste interno sem exclusão no app; página `/excluir-conta` com pedido por e-mail atendido manualmente. REQ-CTA-011 obrigatório antes de faixa fechada/aberta. |
| L12 — backup R2 sintético | Q221 | Retenção de 7 dias e uma restauração de prova no primeiro backup. |

Observação: as marcações de decisão pendente de spec/07 §4.1 (faixas Cloudflare) e §5 ("2º dia") foram removidos em 15/11/2026, já resolvidos por Q186/Q188.
