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

Concluída: sim, exceto a escolha do mecanismo de backup (bloqueio abaixo), 16/11/2026.

- `api/ops/ambiente-teste-interno.md`: finalidade/limites, tabela de variáveis, Postgres descartável e papéis (`bootstrap-roles.sql`), backup lógico diário 03:00 America/Sao_Paulo no R2 com retenção de 7 dias, restauração de prova do primeiro backup em container limpo, checklist de remoção (inclui Q214).
- `api/deploy/.env.teste-interno.example`: só nomes e valores públicos; credenciais vazias.
- spec/07 §2.3 linka o roteiro.
- Conferência por grep em `application.properties` (`${VAR`): `RITMO_CLOUDFLARE_RANGES`, `RITMO_DB_*`, `RITMO_IDENTITY_*`, `RITMO_MIGRATION_*`, `RITMO_MAIL_FROM`, `RITMO_PUBLIC_ORIGIN`, `RITMO_RECOVERY_QUARANTINE`, `RITMO_REQUIRE_WAL`, `RITMO_SIGNING_KEY`, `RITMO_SMTP_*`, `RITMO_TRUSTED_PROXY_PEERS`, `RITMO_WAL_WAIT_MS`, `RITMO_WEB_ORIGIN`, `RITMO_WEB_PREPARATION_KEY` presentes (1 ocorrência cada; `RITMO_DB_URL` 3). `SERVER_PORT`, `SERVER_ADDRESS` e `SERVER_FORWARD_HEADERS_STRATEGY` não aparecem como placeholder: ligam-se a `server.*` pelo binding relaxado do Spring Boot, como já no `.env.example`.
- Nenhuma instrução desliga WAL fora deste ambiente; o roteiro e o modelo repetem a restrição.

```
BLOQUEIO: Q221 — mecanismo do backup lógico diário no R2
Ambiguidade: o escopo admite o backup S3-compatível do Coolify ou o backup.sh existente, sem escolher.
Opções: (a) backup agendado do Coolify para R2, com retenção de 7 dias, conferindo se o pg_dump da versão instalada preserva ACLs (com --no-acl a API restaurada falha por permissão; a restauração de prova detecta); (b) backup.sh numa tarefa agendada com cliente PG18 e cliente S3, que preserva ACLs/RLS e o par .sha256 do restore.sh, mas exige agendador e cliente que o ambiente não tem.
Recomendo: (a), porque é nativo do Coolify, não exige peças novas num ambiente descartável, e a restauração de prova obrigatória do primeiro backup barra um dump sem GRANTs; cair para (b) se a prova falhar.
```

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Quarentena (Q215), retenção/prova do backup (Q221) e instrução aos testadores (Q214) definidas. Passa a `ready-for-agent`.
