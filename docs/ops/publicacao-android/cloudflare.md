# Cloudflare — DNS, SSL e regras (issue 14)

Quem executa: **Pedro**. Desbloqueia: issues 15 e 18. Zona `phsdev.com` já delegada à Cloudflare ([análise 05/11](../../analises/2026-11-05-dominio-phsdev-com.md)).

## Pré-requisitos

- Firewall `cf-origin-lock` da VPS intacto (portas 80/443 só para as faixas Cloudflare).
- IP público da VPS em mãos (não colar neste repositório).

## Passos

1. **DNS**: registro `A ritmo` → IP da VPS, **Proxied** (nuvem laranja). Se a VPS tiver IPv6 em uso, `AAAA ritmo` também proxied.
2. **SSL/TLS → Overview**: modo **Full (strict)**. O certificado de origem é Let's Encrypt emitido pelo Coolify/Traefik por HTTP-01, que atravessa a Cloudflare na porta 80 liberada às faixas (Q211). Enquanto o certificado não existir, Full (strict) devolve 526: emita-o primeiro (issue 15) ou acompanhe pelo log do Traefik.
3. **SSL/TLS → Edge Certificates**: "Always Use HTTPS" ligado; "Automatic HTTPS Rewrites" ligado. **Não** ligar HSTS na Cloudflare: o HSTS vem da origem (Traefik), para não divergir.
4. **Caching → Cache Rules**: regra "Bypass cache" para `URI Path starts with /api/` (e `equals /api`).
5. **Security**: sem Bot Fight Mode e sem challenge/Managed Challenge em `/.well-known/*` e `/api/*`. Se houver regra WAF de desafio, criar exceção (Skip) para esses caminhos — o verificador de App Links do Google e o app não resolvem desafios.
6. **Resend**: registros SPF/DKIM/MX de `mail.ritmo.phsdev.com` sempre **DNS only** (nuvem cinza), conforme [domínio e e-mail](../../../api/ops/domain-and-email-setup.md).
7. Caixa `privacidade@phsdev.com`: o MX de `phsdev.com` aponta para a Hostinger ([roteiro](privacidade-e-github.md)); não alterar ao mexer no registro `ritmo`.

## Devolver ao agente

- Confirmação de que `ritmo` está proxied e o modo é Full (strict). Nada de token ou ID de conta.

## Como desfazer

- Apagar o registro `ritmo` (o site e a API saem do ar); voltar o modo SSL ao anterior; remover as regras criadas.
