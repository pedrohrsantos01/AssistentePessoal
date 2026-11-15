# 09 — Documentar ambiente de teste interno e backup R2

Status: ready-for-agent
Blocked by: none

Origem: Q83, Q175; ADR-019; [container-deployment](../../../api/ops/container-deployment.md), [backup-restore](../../../api/ops/backup-restore.md).

## Escopo

- `api/ops/ambiente-teste-interno.md`: finalidade e limites da exceção (não aceita RPO zero, REQ-NFR-004 externo nem M1); variáveis (`RITMO_REQUIRE_WAL=false`, `RITMO_RECOVERY_QUARANTINE=false` restrito à exceção Q175 e documentado junto dela (Q215 (15/11/2026)), `RITMO_PUBLIC_ORIGIN=https://ritmo.phsdev.com`, `RITMO_MAIL_FROM`, `SERVER_FORWARD_HEADERS_STRATEGY=none`, `RITMO_TRUSTED_PROXY_PEERS` medido, `RITMO_CLOUDFLARE_RANGES`, `RITMO_WEB_ORIGIN` vazio pois PWA pausada); papéis do Postgres (`bootstrap-roles.sql`); segredos só por referência ao cofre.
- Backup lógico diário (03:00 America/Sao_Paulo) para bucket R2 dedicado: opção pelo backup S3-compatível do Coolify ou pelo `backup.sh` existente; retenção de 7 dias e uma restauração de prova em container limpo no primeiro backup (Q221 (15/11/2026)).
- Checklist de remoção da exceção: parar app, destruir banco/volume, apagar bucket/backups sintéticos, recriar com WAL/quarentena, build sem banner, instrução aos testadores para limpar dados/reinstalar com o build que remove a exceção, enquanto Pedro for o único testador (Q214 (15/11/2026)).
- `api/deploy/.env.teste-interno.example` só com nomes e valores públicos.

## Critérios de aceite

- Cada variável citada existe no `application.properties`/código (conferido por grep no `## Resultado`).
- Nenhum valor secreto; nenhuma instrução que desligue WAL fora desse ambiente.
- spec/07 §2.3 linka o roteiro.

## Arquivos

`api/ops/ambiente-teste-interno.md` (novo), `api/deploy/.env.teste-interno.example` (novo), `specs/07-nao-funcionais-e-lgpd.md` (link).

## Resultado

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Quarentena (Q215), retenção/prova do backup (Q221) e instrução aos testadores (Q214) definidas. Passa a `ready-for-agent`.
