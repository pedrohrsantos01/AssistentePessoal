# Coolify e Hostinger — inventário autenticado somente-leitura para `02c`

> **Superado em 05/11/2026:** o domínio do Ritmo passou a ser phsdev.com (zona Cloudflare). Este relatório fica como histórico; valores vigentes em [2026-11-05-dominio-phsdev-com.md](2026-11-05-dominio-phsdev-com.md).

04/11/2026. Consulta autenticada em modo estritamente somente-leitura (`GET`) às APIs da Hostinger e do Coolify (`https://coolify.continuumcare.app.br`), autorizada por Pedro para levantar o estado atual da infraestrutura antes da publicação manual do ambiente sintético do ensaio `02c` (`https://ritmo.phsdev.cloud`) e da configuração do subdomínio de envio `mail.ritmo.phsdev.cloud` (`Q76`). Nenhum recurso, registro DNS, regra de firewall, projeto ou container foi criado ou alterado. Nenhum IP, credencial, token, contato privado ou identificador interno sensível foi copiado para este relatório.

## Estado observado no Coolify

| Área | Resultado da API (`GET /api/v1/*`) |
|---|---|
| Versão | Coolify `4.6.0` |
| Servidor | Um servidor registrado (`localhost`), `is_reachable: true`, `is_usable: true`, `concurrent_builds: 2` |
| Proxy de borda | `TRAEFIK` ativo (`status: running`, `redirect_enabled: true`) |
| Projetos existentes | Três projetos: `continuum-care`, `Hermes-agent` e `phsdev-os`. Ainda não existe projeto `ritmo` |
| Aplicações em execução | `care-api-staging` (`running:healthy`), `care-web-staging` (`running:healthy`), `care-scheduler-staging` (`running:healthy`) e `phsdev-os` (`running:unknown`, `dockercompose`) |
| Aplicações paradas | `care-api-dev` (`exited:unhealthy`) e `care-web-dev` (`exited:unhealthy`) |
| Serviços e bancos avulsos | Um serviço cadastrado (`running:unknown`); zero bancos avulsos no endpoint `/databases` |

O servidor gerenciado pelo Coolify está saudável, com Traefik em execução na borda e convivendo com três containers `staging` saudáveis do `continuum-care` e uma pilha `dockercompose` (`phsdev-os`).

## Estado observado na Hostinger (DNS, VPS e Firewall)

| Área | Resultado da API |
|---|---|
| Domínio `phsdev.cloud` | Ativo, nameservers `cosmos.dns-parking.com` / `nova.dns-parking.com` |
| Zona DNS `phsdev.cloud` | Apenas um registro `@ MX 10 phsdev.cloud.` (`TTL 14400`). Nenhum registro para `ritmo`, `mail.ritmo` ou `send.mail.ritmo` |
| VPS | Uma instância `KVM 2` em `running` (`Ubuntu 24.04 LTS`, 2 vCPU, 8 GB de RAM, 100 GB de disco, 1 IPv4 e 1 IPv6 públicos) |
| Firewall da VPS | Grupo `cf-origin-lock` ativo e sincronizado (`is_synced: true`), com 24 regras |

### Decisão arquitetural do firewall e DNS (Pedro, 04/11/2026)

Pedro definiu que a porta `TCP 80` **não** será exposta para `any` no firewall da Hostinger. A zona DNS de `phsdev.cloud` será gerenciada no **Cloudflare**, ativando o proxy de borda (*orange cloud* / WAF, notificações e mitigação de DDoS) na entrada web:

1. **Firewall Hostinger (`cf-origin-lock` mantido intacto):**
   - As regras 2 a 23 já aceitam `TCP 80:443` das 22 faixas CIDR da Cloudflare.
   - O proxy da Cloudflare alcança a VPS exatamente a partir dessas faixas, tornando desnecessário abrir a porta 80 para a internet pública (`any`).
   - A regra 24 continua aceitando `TCP 443` de `any`, mas a proteção contra varreduras e ataques diretos à porta 80 do origin IP fica preservada.

2. **Topologia no Cloudflare:**
   - Subdomínio `ritmo.phsdev.cloud`: registro `A` com **proxy ativado** (*orange cloud*). Modo SSL no Cloudflare: *Full* ou *Full (Strict)* (via certificado de origin da Cloudflare instalado no Traefik ou desafio ACME via Cloudflare).
   - Subdomínio de envio Resend (`mail.ritmo.phsdev.cloud` e `resend._domainkey.mail.ritmo`): registros `TXT` e `MX` configurados como **DNS-only** (*gray cloud*, sem proxy HTTP, obrigatório para tráfego SMTP/DKIM).
   - O redirecionamento HTTP → HTTPS e o WAF atuam na borda da Cloudflare antes de atingir o origin.

## Sequência prática para a configuração manual (`02c`, `Q76` e decisão Cloudflare)

1. **Cloudflare DNS (`phsdev.cloud`):**
   - Configurar a delegação de nameservers de `phsdev.cloud` da Hostinger para a Cloudflare.
   - Preservar o registro `@ MX 10 phsdev.cloud.` existente como DNS-only (*gray cloud*).
   - Adicionar registro `A` para `ritmo` apontando para o IP da VPS Hostinger, com **proxy ativado** (*orange cloud*).
   - Ativar modo SSL/TLS *Full* (ou gerar um *Origin CA Certificate* da Cloudflare no Traefik do Coolify para *Full (Strict)*).
2. **Resend (`mail.ritmo.phsdev.cloud`):**
   - Cadastrar o domínio `mail.ritmo.phsdev.cloud` no Resend (`Q76-a`) e copiar os registros gerados (`TXT` DKIM em `resend._domainkey.mail.ritmo`, `MX` e `TXT` SPF do subdomínio de envio/bounce).
   - Inserir esses registros na zona Cloudflare estritamente como **DNS-only** (*gray cloud*).
3. **Hostinger Firewall (`cf-origin-lock`):**
   - Manter o grupo `cf-origin-lock` sem alterações: as 22 faixas da Cloudflare já cobrem `TCP 80:443`, dispensando exposição pública da porta 80.
4. **Coolify (`https://coolify.continuumcare.app.br`):**
   - Criar o projeto isolado `ritmo` (ambiente sintético `iphone-02c`), sem compartilhar banco, volume ou segredo com `continuum-care`, `Hermes-agent` ou `phsdev-os`.
   - Configurar a aplicação servindo `web/dist-iphone` (`/ensaio/`, `/password-reset`) e encaminhando `/api/*` para a `api` (`SPRING_PROFILES_ACTIVE=prod`, `RITMO_PUBLIC_ORIGIN=https://ritmo.phsdev.cloud`, `RITMO_WEB_ORIGIN=https://ritmo.phsdev.cloud`, `RITMO_MAIL_FROM=Ritmo <nao-responda@mail.ritmo.phsdev.cloud>`).

Referências: [tarefa humana de domínio e Resend](../../.scratch/aceite-m1/issues/02-preparar-dominio-e-resend.md), [guia de domínio/Resend](../../api/ops/domain-and-email-setup.md), [roteiro HTTPS/iPhone](../../web/ops/https-iphone.md) e [domínio escolhido para a PWA](2026-10-24-dominio-pwa-phsdev-cloud.md).
