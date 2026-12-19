# Coolify — API, banco descartável e site (issue 15)

Quem executa: **Pedro**. Desbloqueia: issues 18 e 19. Coolify 4.6.0 com Traefik ([inventário 04/11](../../analises/2026-11-04-inventario-coolify-e-hostinger.md)). Variáveis, exceção Q175, quarentena e backup R2: roteiro da issue 09 (`api/ops/ambiente-teste-interno.md` e `api/deploy/.env.teste-interno.example`); este roteiro não as repete.

## Pré-requisitos

- Issue 14 concluída (registro `ritmo` proxied, Full (strict)).
- Issues 05, 06 e 09 no repositório (site, `CF-Connecting-IP`, ambiente de teste).
- Nenhum outro serviço existente do Coolify é alterado.

## Passos

1. **Projeto** `ritmo`, ambiente próprio (ex.: `teste-interno`), isolado dos projetos existentes.
2. **Postgres** descartável no projeto, sem porta pública; volume próprio. Sem nenhum dado real (Q83).
3. **API**: aplicação a partir do repositório, Dockerfile `api/Dockerfile`, porta interna da API, sem porta publicada no host. Variáveis conforme a issue 09 (inclui `RITMO_REQUIRE_WAL=false` e `RITMO_RECOVERY_QUARANTINE=false` só neste ambiente). Domínio `https://ritmo.phsdev.com` com regra de caminho `/api` (**sem** StripPrefix: a API atende em `/api/v1/...`). Não ligar o health check próprio do Coolify com outro critério: a imagem já traz o seu (`HEALTHCHECK`, ver `api/ops/container-deployment.md`).
4. **Site**: aplicação a partir do repositório, Dockerfile `site/Dockerfile`, porta 8080, sem porta no host. Domínio `https://ritmo.phsdev.com` (todas as demais rotas). Opções de container: filesystem somente leitura com `/tmp` gravável, se o Coolify permitir.
5. **Prioridade**: a rota `/api` da API precisa vencer a rota raiz do site. Conferir no Traefik que `PathPrefix(`/api`)` tem prioridade maior; o site devolve 404 para `/api` como rede de segurança.
6. **Certificado**: Let's Encrypt automático do Coolify para `ritmo.phsdev.com` (HTTP-01, Q211). HSTS habilitado no Traefik da origem.
7. **Traefik sem `forwardedHeaders.trustedIPs`** (Q210): a API decide sozinha sobre `CF-Connecting-IP`.
8. **Peer do Traefik**: descobrir o IP do Traefik na rede Docker da API (ex.: `docker inspect` da rede do projeto) e colocá-lo em `RITMO_TRUSTED_PROXY_PEERS` (IP literal, sem CIDR), conforme [proxy-tls](../../../api/ops/proxy-tls.md) e [ativação do proxy](../../../api/ops/proxy-activation.md). Reimplantar a API.
9. **Backup R2**: backup S3 nativo do Coolify para o R2 (Q230), agendamento diário, retenção de 7 dias (Q221), conferência de que o `pg_dump` não usa `--no-acl` e uma restauração de prova no primeiro backup que confirma GRANTs/RLS, conforme a issue 09.
10. Teste rápido: `curl -sI https://ritmo.phsdev.com/privacidade` (200), `curl -s -o /dev/null -w '%{http_code}' https://ritmo.phsdev.com/api/v1/x` (404 JSON da API, não HTML).

## Devolver ao agente

- Confirmação de que API, site e banco estão no ar e de que o backup do primeiro dia rodou. O agente faz a verificação externa somente leitura (issue 18). Não enviar IPs, senhas ou URLs privadas do Coolify.

## Como desfazer

- Parar e remover os três recursos do projeto `ritmo`; o banco é descartável. Apagar os objetos do bucket R2 de teste.
