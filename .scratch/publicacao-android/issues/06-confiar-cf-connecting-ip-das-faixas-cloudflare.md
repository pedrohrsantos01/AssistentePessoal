# 06 — Confiar em CF-Connecting-IP só das faixas Cloudflare

Status: done
Blocked by: none

Origem: Q174, Q186; [spec/07 §4.1](../../../specs/07-nao-funcionais-e-lgpd.md); [proxy-tls](../../../api/ops/proxy-tls.md), que exige nova avaliação antes de CDN.

## Escopo (Q210 (15/11/2026))

- `ritmo.proxy.cloudflare-ranges=${RITMO_CLOUDFLARE_RANGES:}`: lista CIDR IPv4/IPv6 separada por vírgulas; vazio = Cloudflare desligada; CIDR inválido impede startup.
- `ClientOrigins.identity`: peer ∈ `RITMO_TRUSTED_PROXY_PEERS` e XFF único ∈ faixas → `CF-Connecting-IP` se literal único válido (normalizado, IPv4 mapeado); ausente/repetido/inválido → XFF; demais casos inalterados.
- Nenhum log/persistência de IP; nenhuma alteração de esquema/host. Traefik continua sem `forwardedHeaders.trustedIPs`.
- Conferir spec/07 §4.1 (cadeia Q210 registrada em 15/11/2026), `api/ops/proxy-tls.md`, `.env.example`.

## Critérios de aceite

- Testes: peer confiável + XFF Cloudflare + CF válido → quota pelo CF; XFF fora das faixas + CF forjado → quota pelo XFF (**teste de spoofing**); peer não confiável + CF → peer; CF repetido/lista/inválido → XFF; IPv6 equivalente compartilha bucket; faixa inválida → startup falha.
- Prova HTTP real em `ProxyTlsTests` (Traefik + JAR) com header forjado.
- `ModularityTests` verde; `./gradlew check` verde.

## Arquivos

`api/src/main/java/dev/ritmo/shared/ClientOrigins.java`, `api/src/main/resources/application.properties`, `api/src/test/java/dev/ritmo/TrustedProxyTests.java`, `ProxyTlsTests.java`, `api/deploy/.env.example`, `api/ops/proxy-tls.md`, `specs/07-nao-funcionais-e-lgpd.md`.

## Verificação

```bash
cd api && ./gradlew test --tests 'dev.ritmo.TrustedProxyTests' --tests 'dev.ritmo.ProxyTlsTests' && ./gradlew check
```

Teste externo pela Internet: issue 18.

## Resultado

Concluída: sim (16/11/2026), prova local. Prova pela Internet segue na issue 18.

- `ClientOrigins`: `ritmo.proxy.cloudflare-ranges=${RITMO_CLOUDFLARE_RANGES:}`; vazio desliga. CIDR inválido impede o startup com `invalid_cloudflare_range`: sem prefixo, prefixo fora de faixa ou com zero à esquerda, bits de host ligados, DNS, zona IPv6, IPv4 mapeado, elemento vazio. Recusar bits de host é interpretação do agente ("CIDR inválido"); as listas oficiais da Cloudflare já são canônicas.
- Regra Q210: peer confiável + XFF único dentro das faixas → `CF-Connecting-IP` único e literal (normalizado); ausente/repetido/inválido → XFF; demais casos sem mudança. Nenhum log ou persistência de IP; Traefik continua sem `trustedIPs`.
- Testes: `ClientOriginsTests` (8, unitários, incluindo faixa inválida no startup); `TrustedProxyTests` +3 HTTP (cadeia confiável, spoofing de fora das faixas, IPv6 equivalente compartilha bucket, CF ambíguo → XFF); `ProxyTlsTests` com Traefik real + JAR: cliente A no papel de borda (`/32`), `CF-Connecting-IP` forjado por B não cria orçamento, duas faixas inválidas recusam o startup.
- Docs: `api/ops/proxy-tls.md` (seção Cloudflare), `proxy-activation.md`, `api/deploy/.env.example`, spec/07 §4.1.
- Verificação (máquina com load 60–110): `TrustedProxyTests` 7/7, `ClientOriginsTests` 8/8, `ProxyTlsTests` 1/1, `ModularityTests` 1/1 verdes. Uma rodada de `ProxyTlsTests` sob carga excedeu os 5 s de espera pelo marcador de recusa; `docker run` direto confirmou `invalid_cloudflare_range` para as duas faixas, e a nova rodada passou. `./gradlew check` completo fica com o coordenador, serializado após o merge.

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Cadeia definida por Q210: peer ∈ `RITMO_TRUSTED_PROXY_PEERS` e XFF único ∈ `RITMO_CLOUDFLARE_RANGES`. Passa a `ready-for-agent`.
