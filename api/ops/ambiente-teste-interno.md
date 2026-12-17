# Ambiente de teste interno — exceção temporária Q175

Roteiro do ambiente sintético da faixa de **teste interno** da Play Store, em `https://ritmo.phsdev.com`. Fonte normativa: [spec/07 §2.3](../../specs/07-nao-funcionais-e-lgpd.md) (Q175, Q213–Q215, Q221). Origem: [publicação Android, issue 09](../../.scratch/publicacao-android/issues/09-documentar-ambiente-de-teste-interno-e-backup-r2.md).

Pedro executa toda configuração externa (Coolify, Cloudflare, R2, segredos). Este documento só descreve o que configurar e conferir; nenhum valor secreto aparece aqui.

## 1. Finalidade e limites

- Vale **somente** para o teste interno com conta sintética, antes da VPS secundária do [ADR-019](../../docs/adr/0019-recuperacao-operacional-sem-perda-de-confirmacoes.md) existir (Q82, Q83).
- Banco **descartável**, sem nenhum dado real. Testadores usam apenas contas e conteúdo fictícios.
- A exceção **não** aceita RPO zero, REQ-NFR-004 externo nem o M1. O gate do ADR-019 continua obrigatório antes de qualquer dado real.
- Ela não autoriza `RITMO_REQUIRE_WAL=false` nem `RITMO_RECOVERY_QUARANTINE=false` em nenhum outro ambiente. Fora daqui valem os padrões de [`.env.example`](../deploy/.env.example) (`true`/`true`).
- O app desse ambiente é o build com o banner fixo "Ambiente de teste — os dados podem ser apagados" (`EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT=1`, Q213).

## 2. Variáveis da API

Modelo sem segredos: [`.env.teste-interno.example`](../deploy/.env.teste-interno.example). As variáveis de credencial ficam vazias no modelo e são injetadas pelo Coolify a partir do cofre (Bitwarden, Q48). Documentos e issues citam só o nome da entrada no cofre.

| Variável | Valor neste ambiente | Motivo |
|---|---|---|
| `RITMO_REQUIRE_WAL` | `false` | Exceção Q175: não há receptor de WAL nem VPS secundária |
| `RITMO_RECOVERY_QUARANTINE` | `false` | Q215: a quarentena de spec/13 §19 pressupõe dados recuperados, que um banco descartável não tem. Restrita a esta exceção |
| `RITMO_PUBLIC_ORIGIN` | `https://ritmo.phsdev.com` | Origem dos links de recuperação (App Links) |
| `RITMO_MAIL_FROM` | `Ritmo <nao-responda@mail.ritmo.phsdev.com>` | Remetente Resend ([aceite-m1/02](../../.scratch/aceite-m1/issues/02-preparar-dominio-e-resend.md)) |
| `RITMO_SMTP_*` | conforme `.env.example`; senha pelo cofre | Envio pelo Resend |
| `SERVER_FORWARD_HEADERS_STRATEGY` | `none` | Encaminhamento genérico proibido ([proxy-tls](proxy-tls.md)) |
| `RITMO_TRUSTED_PROXY_PEERS` | IP literal do Traefik **medido** na rede da API | [proxy-activation](proxy-activation.md); não usar faixa nem IP público |
| `RITMO_CLOUDFLARE_RANGES` | gerado de [`cloudflare-ranges.txt`](../deploy/cloudflare-ranges.txt) | Q210/Q186: `CF-Connecting-IP` só das faixas Cloudflare |
| `RITMO_WEB_ORIGIN`, `RITMO_WEB_PREPARATION_KEY` | vazios | PWA pausada (Q80); a fronteira web fica desligada |
| `RITMO_DB_*`, `RITMO_MIGRATION_*`, `RITMO_IDENTITY_*`, `RITMO_SIGNING_KEY` | cofre | Logins separados; chave aleatória ≥ 32 bytes em Base64 |
| `RITMO_GOOGLE_CLIENT_ID`, `RITMO_GOOGLE_CLIENT_SECRET`, `RITMO_GOOGLE_REDIRECT_URI`, `RITMO_CALENDAR_TOKEN_KEY` | vazios até a [issue 07 da Agenda](../../.scratch/agenda/issues/07-aceite-com-google-real.md); roteiro em [google-agenda](google-agenda.md) | Sem eles a conexão Google responde 503; o resto da API não muda |
| `RITMO_AGENDA_WEBHOOK_URL` | vazio até o passo 7 do [roteiro](google-agenda.md) | Vazio: sem avisos do Google, a Agenda atualiza pelo polling de 15 minutos |

Os demais parâmetros (rate limits, retenção do feed) ficam nos padrões do `application.properties`.

## 3. PostgreSQL descartável e papéis

1. Criar no projeto `ritmo` do Coolify um PostgreSQL 18 próprio deste ambiente, sem porta publicada no host e na mesma rede privada da API.
2. Como administrador, aplicar [bootstrap-roles.sql](bootstrap-roles.sql) no banco novo antes do primeiro start da API.
3. Criar três logins com senhas novas do cofre: dono das migrations (`RITMO_MIGRATION_USER`), membro só de `ritmo_domain` (`RITMO_DB_USER`) e membro só de `ritmo_identity` (`RITMO_IDENTITY_USER`). Os dois logins de aplicação são `NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`, sem propriedade de tabelas ([README](../README.md#conexões-e-permissões)).
4. Iniciar a API; Flyway aplica as migrations com o dono das migrations.

## 4. Backup lógico diário no R2 (Q221)

Requisitos: dump lógico diário às **03:00 America/Sao_Paulo**, num bucket R2 **dedicado** a este ambiente, retenção de **7 dias**, e uma restauração de prova em container limpo no **primeiro** backup.

Mecanismo: **backup S3 nativo do Coolify para o R2** (Q230 (16/11/2026)). O [backup.sh](backup.sh) não é usado neste ambiente.

1. Cadastrar o R2 como S3 Storage no Coolify: endpoint `https://<account-id>.r2.cloudflarestorage.com`, região `auto`, token R2 com escrita só neste bucket.
2. Agendar o backup do PostgreSQL deste ambiente com cron `0 3 * * *` se o fuso da instância Coolify for America/Sao_Paulo, ou `0 6 * * *` em UTC. Retenção de 7 dias no destino S3.
3. **Conferir o `pg_dump` gerado (Q230).** Antes de aceitar o backup, verificar no log da execução do Coolify (ou no comando exibido pela versão instalada) que o `pg_dump` **não** usa `--no-acl` (nem `-x`/`--no-privileges`). Um dump sem ACLs perde os GRANTs das migrations e a API restaurada falha por permissão. Se o comando não estiver visível, a restauração de prova abaixo decide: GRANTs ausentes reprovam o mecanismo.
4. Se a conferência ou a restauração de prova falhar, parar e levar a Pedro a troca para o [backup.sh](backup.sh); não trocar de mecanismo sem nova decisão.

Também:

- O token R2 fica no cofre e só no Coolify/agendador; nunca em arquivo versionado.
- Confirmar a primeira execução no bucket e o expurgo após 7 dias (ou uma regra de ciclo de vida do bucket com o mesmo prazo).
- Embora sintético, o dump contém hashes de senha e sessões: não anexá-lo a issue, chat ou relatório.

### Restauração de prova (primeiro backup)

Numa máquina de Pedro, fora da VPS, com Docker:

1. Baixar o primeiro dump do bucket para um diretório privado novo. Gerar o sidecar só para conferir o transporte: `sha256sum ritmo.dump | cut -d' ' -f1 > ritmo.dump.sha256`.
2. Subir um PostgreSQL 18 limpo e descartável, aplicar `bootstrap-roles.sql` e criar os logins como no §3, com senhas de ensaio.
3. Restaurar com `sh ops/restore.sh <arquivo>` conforme [backup-restore](backup-restore.md#restaurar-e-verificar). Um dump que não seja `--format=custom` exige `psql`/`pg_restore` equivalente; registrar o comando usado.
4. Iniciar a **mesma versão** da imagem da API contra o banco restaurado, com `RITMO_REQUIRE_WAL=false`, `RITMO_RECOVERY_QUARANTINE=false` e sem expor portas.
5. Conferir no banco restaurado que GRANTs e RLS sobreviveram (Q230): `\dp` (ou `SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema = 'public'`) mostra os privilégios de `ritmo_domain` e `ritmo_identity` nas tabelas das migrations, e `SELECT relname FROM pg_class WHERE relrowsecurity` lista as tabelas de domínio com RLS ativa. Sem GRANTs ou sem RLS, a prova reprova o backup.
6. Pela API: login da conta sintética, snapshot de sincronização com os hábitos/XP existentes no momento do dump. Flyway deve validar o histórico sem erro.
7. Destruir containers, volumes e arquivos baixados. Registrar na issue 15 só a data, o tamanho do dump e o resultado, sem conteúdo.

## 5. Remoção da exceção

Executar antes de qualquer dado real (Q83) e em ordem:

1. Parar a API do ambiente de teste.
2. Destruir o PostgreSQL descartável e seu volume no Coolify.
3. Apagar os backups sintéticos e o bucket R2 dedicado; revogar o token R2.
4. Recriar o banco do zero com o gate do ADR-019 cumprido: `RITMO_REQUIRE_WAL=true`, `RITMO_RECOVERY_QUARANTINE=true` até os gates externos, receptor de WAL e backup de produção (spec/07 §2 e §2.2).
5. Remover deste ambiente as variáveis de exceção e conferir que a imagem volta a usar os padrões do `.env.example`.
6. Gerar e publicar o build do app **sem** `EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT` (sem banner).
7. Testadores: enquanto Pedro for o único testador, limpar os dados do app ou reinstalar com o build que remove a exceção (Q214). Havendo outros testadores, a decisão é revista antes deste passo.
8. Atualizar spec/07 §2.3 registrando a data de remoção.
