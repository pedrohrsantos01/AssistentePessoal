# Auditoria de segurança e robustez — 18/12/2026

Pedido de Pedro: verificar OWASP Top 10, race conditions, N+1, idempotência e "outras falhas importantes". Quatro revisões só de leitura, uma por frente:

1. Login, sessões e fronteira HTTP da API.
2. Dados da API: isolamento, injeção, corridas, idempotência, N+1.
3. App Android.
4. Segredos, dependências, PWA, infra e CI.

Os achados principais foram conferidos no código antes de entrar aqui.

## O que já estava certo

- **Isolamento entre usuários:** todo acesso filtra por `user_id`. Todas as tabelas de conta têm RLS com `FORCE`, e o papel de execução é `NOBYPASSRLS` e não é dono das tabelas. `app.user_id` é definido em toda transação, inclusive na limpeza, no worker da Agenda e no webhook.
- **SQL:** não há SQL montado com dado do usuário.
- **Idempotência garantida pelo banco:**
  - um registro por hábito e dia;
  - uma decisão e um ganho de XP por origem;
  - uma conquista por código;
  - uma proteção de sequência por dia;
  - uma tarefa por posição de série;
  - recibos únicos por operação e por (aparelho, sequência).
- **Repetição de envio:** devolve o recibo gravado.
- **Corridas:** as operações de uma conta são serializadas pelo lock da conta, sempre na mesma ordem.
- **Sessão:**
  - JWT HS256 com chave do ambiente de ≥ 32 bytes;
  - refresh rotativo com lock;
  - recuperação de senha com token de 256 bits, de uso único e enviado no fragmento da URL;
  - cookies web `HttpOnly; Secure; SameSite=Strict`;
  - CSRF por `Origin` exato e cabeçalho próprio.
- **Google:** URLs fixas (sem SSRF), PKCE e `state` assinado, refresh token cifrado com AES-GCM, segredo do webhook comparado em tempo constante.
- **Segredos:** nada no repositório nem nos 343 commits do histórico, fora as fixtures de teste.
- **Logs e telemetria:** os logs não têm e-mail, token nem conteúdo. Sentry e PostHog ainda não estão instalados.
- **App:** token só no SecureStore, um banco por conta, as notificações são limpas no logout, os links profundos são fechados e os harnesses ficam em pacotes separados.

## Achados e situação

| # | Gravidade | Achado | Situação |
|---|---|---|---|
| 1 | Alta | O app grava "precisa atualizar" quando recebe uma resposta 200 que não consegue ler, e fica só leitura até sair um build novo (`app/src/core/sync/compatibility.ts`) | **Corrigido no passo 3** (G261/Q341): só o 426 grava o bloqueio |
| 2 | Média | Com um único bloco IPv6, a tabela do limitador lota e todos os clientes novos recebem 503 por até 15 min | **Corrigido no passo 1** |
| 3 | Média | N+1 no push: uma consulta por `dependsOn` e por `observedUndoIds`, até cerca de 100 mil consultas segurando o lock | **Corrigido no passo 1** |
| 4 | Média | Cada operação reconstrói as projeções da conta inteira; as recompensas são recalculadas até 50 vezes por lote e em todo pull ocioso | **Corrigido no passo 2**: o push lê só a revisão nova; o recálculo é pulado quando nada mudou. O recálculo por operação dentro do lote ficou, porque a ordem importa (Q325) |
| 5 | Média | Snapshots sem limite por conta, gravados linha a linha | **Corrigido no passo 2** (G265/Q345, V31): reuso na mesma revisão, no máximo 3 por conta, itens em lotes |
| 6 | Média | Atualização da Agenda: até 100 mil eventos numa só transação, com uma busca por evento que não usa índice | Índice **corrigido no passo 1** (V30). A transação única ficou: dividi-la quebraria a garantia de aplicar cada página uma vez só pelo token do Google |
| 7 | Média | No app, uma escrita feita durante uma sincronização espera até 5 min | **Corrigido no passo 3**: um pedido durante a sincronização roda logo em seguida |
| 8 | Média | No app, qualquer falha de refresh (429, 503, timeout) desconecta o usuário, contrariando o REQ-CTA-004 | **Corrigido nos passos 2 e 3** (G262/Q342): o app guarda o token; o servidor aceita o anterior por 60 s |
| 9 | Média | No app, o histórico local cresce sem limite e é relido inteiro; o cálculo de `limitReached` é quadrático | **Corrigido no passo 3** (G267/Q347): compactação após 90 dias, caches por revisão e índice por item; abrir a loja com 3 mil operações caiu de cerca de 1,5 s para menos de 150 ms |
| 10 | Média | O `.gitignore` não cobria credenciais do Play, EAS, Firebase e Apple | **Corrigido no passo 1** |
| 11 | Baixa | IDs de sucessor repetidos, fuso desconhecido ou fuso fixo (`+05:00`) derrubavam o envio inteiro, e o aparelho repetia o mesmo envio para sempre | **Corrigido no passo 1** |
| 12 | Baixa | Qualquer violação de unicidade respondia 409 `email_unavailable` | **Corrigido no passo 1** |
| 13 | Baixa | O login nativo não validava `deviceId` nem tamanho de campos | **Corrigido no passo 1** |
| 14 | Baixa | O tempo de resposta do login revela se o e-mail tem conta; não há detecção de reuso de refresh token; o Argon2 está um pouco abaixo da recomendação da OWASP | **Corrigido no passo 2** (G263/Q343): o reuso revoga a sessão; login com e-mail desconhecido roda o Argon2; parâmetros m=19 MiB, t=2, com atualização do hash no login |
| 15 | Baixa | No app: sincronização "bloqueada" só sai reiniciando; título visível na tela de bloqueio; toque duplo pode criar tarefa repetida | **Corrigido no passo 3** (G266/Q346, G264/Q344): "Tentar novamente" no estado bloqueado; canais privados na tela de bloqueio; envio único por título |
| 16 | Baixa | Apagar um hábito reescreve o orçamento de XP de todos os dias e força resync completo nos outros aparelhos | **Corrigido no passo 2**: a reversão do XP é feita numa instrução só, e só o orçamento cujo total muda ganha revisão |
| 17 | Baixa | Infra: PWA (pausada) sem CSP; imagens Docker de outubro fora da varredura de CVEs; sem `HEALTHCHECK`; 4 avisos npm moderados só em ferramentas de teste | Imagens e `HEALTHCHECK` **corrigidos no passo 2** (G268/Q348); CSP da PWA e avisos npm abertos |

## Passo 1 — o que mudou

- `.gitignore`: passa a ignorar `credentials.json`, `google-services.json`, `GoogleService-Info.plist`, `*service-account*.json`, `*-api-key*.json` e `*.p8`; arquivos `*.example` continuam versionáveis sem `git add -f`.
- **Limitador** (`shared/RateLimits.java`):
  - IPv6 conta pelo prefixo /64;
  - sob pressão, sai também o bucket que já voltou à capacidade cheia, porque não carrega dívida e um bucket novo agiria igual;
  - bucket com dívida continua sem ser removido;
  - spec 07 §4.1 atualizado.
- **Push sem N+1:**
  - as dependências de uma operação são lidas numa consulta só;
  - os `observedUndoIds` de uma marcação são conferidos numa consulta e gravados num único `INSERT … SELECT` (`sync/Sync.java`, `habits/Habits.java`).
- **Uma entrada ruim recusa só a própria operação:**
  - IDs de sucessor repetidos viram `validation_failed` (`tasks/Series.java`);
  - fuso fora da lista de regiões IANA também (`identity/Identity.java`, mesma regra de `LogicalDay`);
  - uma violação de restrição do banco dentro do savepoint recusa a operação, com log só do tipo do comando, em vez de derrubar o lote.
- **Erros HTTP:**
  - o cadastro (nativo e web) responde `email_unavailable` por conta própria;
  - as demais violações de unicidade viram 400 `invalid_request`;
  - o login nativo valida `deviceId` (UUIDv7) e os tamanhos, como o `LoginRequest` do contrato.
- **Flyway V30:** índice `calendar_events(user_id,external_id) WHERE deleted_at IS NULL`. Spec 00 atualizado.
- **Testes novos:**
  - `RateLimitsUnitTests`: /64, despejo de bucket cheio e preservação da dívida;
  - `TaskSeriesTests.inputsThatOnceBrokeTheWholePushAreRefusedOneByOne`;
  - `RuntimeTests.aTakenEmailAnswersEmailUnavailableAndAMalformedLoginIsInvalid`.
  - Ajustados: `TrustedProxyTests` (o teste de IPv6 usa um /64 próprio e prova que o mesmo /64 divide a cota) e `TasksMigrationTests` (lista de migrations com a V30).

## Imagens Docker (passo 2, G268/Q348) — 19/12/2026

Varredura nesta máquina com Trivy 0.77.0 (`aquasec/trivy` fixado por digest), base de vulnerabilidades baixada no mesmo dia, plataforma `linux/amd64`, só HIGH e CRITICAL. Nenhum dado pessoal saiu da máquina; só os pulls de imagem e da base do Trivy.

| Imagem | Antes (digest de 02/10 e 23/10) | Depois (digest de 16/12 e 14/12) |
|---|---|---|
| `eclipse-temurin:21-jdk-noble` (build da API) | 8 HIGH, 0 CRITICAL | 2 HIGH, 0 CRITICAL |
| `eclipse-temurin:21-jre-noble` (execução da API) | 8 HIGH, 0 CRITICAL | 2 HIGH, 0 CRITICAL |
| `nginx` 1.30.6-alpine → 1.30.9-alpine (site) | 31 HIGH, 5 CRITICAL | 9 HIGH, 0 CRITICAL |

O que mudou:

- `api/Dockerfile`: JDK `sha256:a14f6874…` e JRE `sha256:db4cf613…`, mesma tag (Java 21, Ubuntu 24.04). Saem `apt`, `libapt-pkg`, `libbrotli1` e `glibc` (`libc6`, `libc-bin`, `locales`). O Java da imagem nova é 21.0.13.1.
- `api/Dockerfile` ganha `HEALTHCHECK` de vivacidade: `curl` (já presente na imagem Temurin) em `http://127.0.0.1:${SERVER_PORT}/`, aceitando qualquer resposta HTTP. A rota fica fora de `/api/v1`: não lê o banco, não gasta cota, não devolve dado e não é alcançável pelo Traefik, que só encaminha `/api`. Fica saudável em quarentena de propósito, porque o Traefik tira do roteamento o container não saudável e o cliente receberia o 404 do site em vez do 503 `temporarily_unavailable`. Detalhes em `api/ops/container-deployment.md`. Nenhuma rota nova foi criada.
- `site/Dockerfile`: nginx `1.30.9-alpine@sha256:83cc137b…`. Saem as 5 CRITICAL (4 no próprio nginx, 1 no brotli), OpenSSL, expat, libxml2, libxslt e curl. A fixture de hospedagem da PWA (`web/scripts/verify-hosting.mjs`) continua no digest antigo, porque `/web` está pausada (Q80).
- A imagem da API construída inteira, com o JAR, tem as mesmas 2 HIGH da base; as bibliotecas do JAR não têm HIGH nem CRITICAL.

Provas: `ContainerPackagingTests` passou com as imagens novas e agora confere que o `HEALTHCHECK` fica saudável em quarentena e servindo. `bash site/scripts/verify-site.sh` aprovado com o nginx novo.

O que fica:

- API: CVE-2026-150246 em `login`/`passwd` (shadow), com correção em `4ubuntu3.4` ainda não publicada na imagem Temurin. O processo roda como UID 10001, sem shell de login nem `su` em uso; o risco prático é baixo. Resolver na próxima troca de digest, sem `apt-get upgrade` no build, para manter o build reproduzível.
- Site: 3 CVEs do BusyBox (CVE-2026-124747, CVE-2026-140044, CVE-2026-38754) em `busybox`, `busybox-binsh` e `ssl_client`: o Alpine já tem a correção, mas a imagem oficial mais nova ainda traz a revisão r31. O nginx não chama o BusyBox em execução.
- A troca de digest só vale em produção depois do próximo deploy, feito por Pedro.


## Passos 2 e 3 — o que mudou (19/12/2026)

Decisões de Pedro: Q341–Q348 em `.scratch/fase1-fatias/lacunas.md`, rodada 27.

- **Sincronização no servidor** (`Sync`, `Habits`, `Gamification`):
  - as projeções de hábitos e XP são filtradas pela revisão no SQL;
  - o replay lê só os módulos das chaves gravadas no recibo;
  - o recálculo de proteções e recompensas é pulado quando a revisão e o dia lógico da conta não mudaram desde o último recálculo confirmado;
  - snapshots: reuso, no máximo 3 vivos por conta (`ritmo.sync.max-live-snapshots`) e itens gravados em lotes de 500;
  - a exclusão de hábito reverte o XP numa instrução só.
- **Sessão** (`Identity`, `WebSessions`, `Passwords`):
  - janela de graça de 60 s para refresh perdido (`ritmo.identity.refresh-grace-seconds`), usando `replacement_id`, sem migration;
  - fora da janela, o reuso revoga a sessão;
  - comparação com hash fictício quando o e-mail não existe;
  - Argon2id com m=19 MiB e t=2, com atualização do hash no login.
- **App, sincronização e sessão:**
  - erro `invalid_response` temporário no lugar do bloqueio;
  - o refresh token fica guardado até chegar o novo;
  - "Tentar novamente" no estado bloqueado;
  - um pedido feito durante a sincronização roda logo depois dela.
- **App, loja local:**
  - migration local `0012_confirmed_compaction` (compactação após 90 dias);
  - caches por revisão de mutação;
  - índice de estado por item;
  - `limitReached` linear.
- **App, notificações e toque duplo:**
  - canais `habits-private` e `tasks-private` com visibilidade PRIVATE. A versão pública "Lembrete do Ritmo" exigiria código nativo, então o Android decide pela configuração da pessoa. Ajustes de som feitos nos canais antigos se perdem.
  - `submit-once` evita tarefa ou subtarefa repetida por toque duplo.
- **Ficou de fora, de propósito:**
  - dividir a transação da carga da Agenda;
  - o mapa de locks por conta do worker da Agenda (pequeno, cresce uma entrada por conta);
  - enfileirar milhares de operações num lote só continua quadrático no app;
  - CSP da PWA (pausada) e avisos npm de ferramentas de teste.
