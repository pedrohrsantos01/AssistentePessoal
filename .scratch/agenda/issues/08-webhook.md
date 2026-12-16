# 08 · Webhook do Google

Status: ready-for-agent
Blocked by: 06-jornada-android.md; publicação da API com HTTPS (`.scratch/publicacao-android/issues/15-publicar-api-e-site-no-coolify.md`)

Origem: REQ-AGD-004, 004a; Q141.

## Escopo

Canal `watch` por conta, renovado 24 h antes de vencer; `POST /api/v1/agenda/google/notifications` validando `X-Goog-Channel-Token` contra o hash do segredo do canal, com rate limit Bucket4j. Sem canal ativo, segue o polling de 15 minutos.
