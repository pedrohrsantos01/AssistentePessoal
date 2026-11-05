# Domínio phsdev.com — inventário Hostinger e resolução Cloudflare

05/11/2026. Consulta autenticada somente-leitura à API da Hostinger (`developers.hostinger.com`) e resolução DNS executada a pedido de Pedro para migrar o direcionamento do Ritmo de `phsdev.cloud` para `phsdev.com`.

## 1. Estado observado na Hostinger

| Propriedade | Valor observado na API Hostinger |
|---|---|
| Domínio | `phsdev.com` |
| Status | `Active` (ativo) |
| Expiração | 26/05/2027 |
| Bloqueio de transferência | Ativo (`is_locked: true`) |
| Nameservers autoritativos | `curt.ns.cloudflare.com` / `ullis.ns.cloudflare.com` |

**Resultado principal:** O domínio `phsdev.com` **já está delegado à Cloudflare**. Não é necessária nenhuma troca de nameservers na Hostinger. A gestão da zona DNS já está centralizada diretamente na conta Cloudflare de Pedro.

## 2. Resolução DNS atual observada (Cloudflare)

- **Raiz (`phsdev.com`) e `www.phsdev.com`**:
  - Resolução `A` e `AAAA` ativa via Anycast da borda Cloudflare.
  - Resolução `MX`: aponta para `mx1.hostinger.com` (prioridade 5) e `mx2.hostinger.com` (prioridade 10), com SPF para o webmail da Hostinger.
- **Subdomínios do Ritmo**:
  - `ritmo.phsdev.com`: inexistente (não cadastrado ainda).
  - `mail.ritmo.phsdev.com`: inexistente (não cadastrado ainda).

## 3. Topologia e novos parâmetros confirmados para o Ritmo

| Função | Parâmetro técnico | Configuração de borda |
|---|---|---|
| Domínio base | `phsdev.com` | Zona ativa no Cloudflare |
| PWA, API e recuperação | `https://ritmo.phsdev.com` | Registro `A ritmo -> VPS IP`, Proxy Cloudflare **ativado** (*orange cloud* / WAF) |
| Subdomínio Resend | `mail.ritmo.phsdev.com` | Registros `TXT` (SPF/DKIM) e `MX`, estritamente **DNS-only** (*gray cloud*) |
| Remetente de serviço | `Ritmo <nao-responda@mail.ritmo.phsdev.com>` | Ativo após validação `Verified` no Resend |
| App Android | `dev.ritmo.app` | Associação via `https://ritmo.phsdev.com/.well-known/assetlinks.json` |

O firewall da VPS na Hostinger (`cf-origin-lock`) permanece protegido com as 22 regras CIDR da Cloudflare em `TCP 80:443`, mantendo a porta 80 fechada para a internet pública e dispensando qualquer abertura perigosa.
