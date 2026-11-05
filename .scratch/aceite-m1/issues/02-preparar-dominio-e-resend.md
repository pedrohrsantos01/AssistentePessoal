# 02 — Preparar manualmente domínio, DNS e Resend

Status: ready-for-human
Blocked by: none

Origem: Q54 e [guia solicitado por Pedro](../../../api/ops/domain-and-email-setup.md). Escolha do nome e configuração da conta são do operador; não há contratação automática.

## Critérios de aceite

- Reutilizar phsdev.com, escolhido por Pedro em 05/11/2026 e com registro ativo e nameservers Cloudflare confirmados; não comprar outro nome para cumprir este item. Usar a origem confirmada https://ritmo.phsdev.com.
- Confirmar registro ativo, provedor de DNS autoritativo e continuidade do e-mail existente.
- Conferir no Resend os registros exatos do domínio/subdomínio de envio escolhido e obter verificação de envio.
- Retornar parâmetros públicos: domínio, gestor DNS, domínio de envio/status e remetente de serviço proposto. Segredos permanecem no canal privado/cofre.
- Deixar apontamento da API, instalação, envio externo e associação do app sujeitos aos gates próprios; domínio verificado não equivale a recuperação ponta a ponta.

## Resultado

Concluída: não — domínio phsdev.com escolhido com zona Cloudflare ativa confirmada; origem https://ritmo.phsdev.com confirmada; apontamento A (ritmo) com proxy Cloudflare e registros Resend (mail.ritmo) em aberto. Nenhuma conta/DNS alterado pelo agente.

## Comments

08/10/2026 — Q54: não há domínio disponível; solicitado documento para configuração. Gratuidade da conta não comprovada. [Plano](../spec.md).

23/10/2026 — Pedro confirmou que ainda não escolheu o domínio; ficha pública permanece em aberto. Pacote/cliente técnico PWA são preparados localmente, sem registro, DNS ou envio externo.

23/10/2026 — Consulta autenticada ao Hostinger Connector identificou phsdev.cloud e phsdev.com ativos, conforme o [inventário verificado](../../../docs/analises/2026-10-23-inventario-hostinger.md). São candidatos existentes na conta; Pedro ainda precisa escolher o nome/subdomínio para o Ritmo. Nameservers foram lidos, sem mudança de DNS ou consulta ao Resend. Esta tarefa permanece aberta.

24/10/2026 — Pedro escolheu phsdev.cloud para teste e uso da PWA. [Registro e conferência DNS](../../../docs/analises/2026-10-24-dominio-pwa-phsdev-cloud.md): MX aponta para a raiz e não há resposta A/AAAA nela. Pedro confirmou https://ritmo.phsdev.cloud para PWA/API e informou https://coolify.continuumcare.app.br como painel. Login no painel e destino ainda pendentes de conferência; domínio de envio/remetente não definidos por inferência.

24/10/2026 — Responsabilidades esclarecidas: Pedro executará manualmente as configurações externas. O agente consulta o inventário em leitura e ajuda com o roteiro, conforme a seção Infra de CLAUDE.md. A existência do painel Coolify foi confirmada; sua estrutura interna continua não inspecionada.

04/11/2026 — Q76=A: Pedro escolheu o subdomínio dedicado `mail.ritmo.phsdev.cloud` para envio no Resend e o remetente público `Ritmo <nao-responda@mail.ritmo.phsdev.cloud>`, preservando o `MX` existente na raiz `phsdev.cloud`. Falta adicionar `mail.ritmo.phsdev.cloud` no painel do Resend, publicar os registros DNS correspondentes na zona da Hostinger e confirmar o status de verificação (`Verified`) antes do ensaio de envio externo. Concluída: não permanece.

04/11/2026 — Consulta autenticada somente-leitura (`GET`) às APIs da Hostinger e do Coolify registrada em [inventário Coolify e Hostinger](../../../docs/analises/2026-11-04-inventario-coolify-e-hostinger.md): Coolify `4.6.0` ativo com proxy `TRAEFIK` em execução (`redirect_enabled: true`) e três projetos existentes (`continuum-care`, `Hermes-agent`, `phsdev-os`); zona `phsdev.cloud` permanece apenas com `@ MX 10 phsdev.cloud.`. Pedro decidiu manter o firewall da Hostinger intacto (sem expor a porta TCP 80 para `any`) e gerenciar a zona DNS de `phsdev.cloud` no Cloudflare, ativando proxy (*orange cloud* / WAF, notificações e mitigação DDoS) para `ritmo.phsdev.cloud` e mantendo os registros do Resend (`mail.ritmo.phsdev.cloud`, DKIM e SPF) estritamente como DNS-only (*gray cloud*). O origin lock da VPS fica protegido pelas regras `cf-origin-lock` já ativas. Concluída: não permanece.

05/11/2026 — Pedro solicitou utilizar o domínio `phsdev.com` em vez de `phsdev.cloud`, mantendo o Ritmo em subdomínio. Consulta à API da Hostinger e resolução DNS no Windows confirmaram: `phsdev.com` já está ativo, com nameservers `curt.ns.cloudflare.com` e `ullis.ns.cloudflare.com`, já delegado e ativo na Cloudflare. Não há necessidade de alterar nameservers. A origem é atualizada para `https://ritmo.phsdev.com` e o subdomínio de envio para `mail.ritmo.phsdev.com`. Relatório registrado em [dominio phsdev.com](../../../docs/analises/2026-11-05-dominio-phsdev-com.md). Concluída: não permanece.
