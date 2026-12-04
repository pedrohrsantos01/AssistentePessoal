# 09 — Documentar ambiente de teste interno e backup R2

Status: ready-for-agent
Blocked by: none

Origem: Q83, Q175; ADR-019; [container-deployment](../../../api/ops/container-deployment.md), [backup-restore](../../../api/ops/backup-restore.md).

## Escopo

- `api/ops/ambiente-teste-interno.md`: finalidade e limites da exceção (não aceita RPO zero, REQ-NFR-004 externo nem M1); variáveis (`RITMO_REQUIRE_WAL=false`, `RITMO_RECOVERY_QUARANTINE=false` restrito à exceção Q175 e documentado junto dela (Q215 (15/11/2026)), `RITMO_PUBLIC_ORIGIN=https://ritmo.phsdev.com`, `RITMO_MAIL_FROM`, `SERVER_FORWARD_HEADERS_STRATEGY=none`, `RITMO_TRUSTED_PROXY_PEERS` medido, `RITMO_CLOUDFLARE_RANGES`, `RITMO_WEB_ORIGIN` vazio pois PWA pausada); papéis do Postgres (`bootstrap-roles.sql`); segredos só por referência ao cofre.
- Backup lógico diário (03:00 America/Sao_Paulo) para bucket R2 dedicado pelo backup S3 nativo do Coolify, conferindo que o `pg_dump` não usa `--no-acl` (Q230 (16/11/2026)); retenção de 7 dias e uma restauração de prova em container limpo no primeiro backup (Q221 (15/11/2026)).
- Checklist de remoção da exceção: parar app, destruir banco/volume, apagar bucket/backups sintéticos, recriar com WAL/quarentena, build sem banner, instrução aos testadores para limpar dados/reinstalar com o build que remove a exceção, enquanto Pedro for o único testador (Q214 (15/11/2026)).
- `api/deploy/.env.teste-interno.example` só com nomes e valores públicos.

## Critérios de aceite

- Cada variável citada existe no `application.properties`/código (conferido por grep no `## Resultado`).
- Nenhum valor secreto; nenhuma instrução que desligue WAL fora desse ambiente.
- spec/07 §2.3 linka o roteiro.

## Arquivos

`api/ops/ambiente-teste-interno.md` (novo), `api/deploy/.env.teste-interno.example` (novo), `specs/07-nao-funcionais-e-lgpd.md` (link).

## Resultado

Concluída: sim, 16/11/2026 (mecanismo de backup definido por Q230).

- `api/ops/ambiente-teste-interno.md`: finalidade/limites, tabela de variáveis, Postgres descartável e papéis (`bootstrap-roles.sql`), backup lógico diário 03:00 America/Sao_Paulo no R2 com retenção de 7 dias, restauração de prova do primeiro backup em container limpo, checklist de remoção (inclui Q214).
- `api/deploy/.env.teste-interno.example`: só nomes e valores públicos; credenciais vazias.
- spec/07 §2.3 linka o roteiro.
- Conferência por grep em `application.properties` (`${VAR`): `RITMO_CLOUDFLARE_RANGES`, `RITMO_DB_*`, `RITMO_IDENTITY_*`, `RITMO_MIGRATION_*`, `RITMO_MAIL_FROM`, `RITMO_PUBLIC_ORIGIN`, `RITMO_RECOVERY_QUARANTINE`, `RITMO_REQUIRE_WAL`, `RITMO_SIGNING_KEY`, `RITMO_SMTP_*`, `RITMO_TRUSTED_PROXY_PEERS`, `RITMO_WAL_WAIT_MS`, `RITMO_WEB_ORIGIN`, `RITMO_WEB_PREPARATION_KEY` presentes (1 ocorrência cada; `RITMO_DB_URL` 3). `SERVER_PORT`, `SERVER_ADDRESS` e `SERVER_FORWARD_HEADERS_STRATEGY` não aparecem como placeholder: ligam-se a `server.*` pelo binding relaxado do Spring Boot, como já no `.env.example`.
- Nenhuma instrução desliga WAL fora deste ambiente; o roteiro e o modelo repetem a restrição.

Bloqueio do mecanismo de backup resolvido por Pedro em 16/11/2026 (Q230, G150 da rodada 15 de `lacunas.md`): backup S3 nativo do Coolify para o R2, conferindo que o `pg_dump` não usa `--no-acl`; a restauração de prova confirma GRANTs/RLS. `api/ops/ambiente-teste-interno.md` §4 e `docs/ops/publicacao-android/coolify.md` passo 9 atualizados; o `backup.sh` só volta por nova decisão se a prova falhar.

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Quarentena (Q215), retenção/prova do backup (Q221) e instrução aos testadores (Q214) definidas. Passa a `ready-for-agent`.

16/11/2026: Q230 (rodada 15) resolve o bloqueio do mecanismo de backup; roteiro atualizado com a conferência de `--no-acl` e a verificação de GRANTs/RLS na restauração de prova.
