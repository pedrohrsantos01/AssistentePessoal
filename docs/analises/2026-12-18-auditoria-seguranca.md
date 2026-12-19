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
| 1 | Alta | O app grava "precisa atualizar" quando recebe uma resposta 200 que não consegue ler, e fica só leitura até sair um build novo (`app/src/core/sync/compatibility.ts`) | Decisão de Pedro pendente (spec 00 §REQ-SYN-014) |
| 2 | Média | Com um único bloco IPv6, a tabela do limitador lota e todos os clientes novos recebem 503 por até 15 min | **Corrigido no passo 1** |
| 3 | Média | N+1 no push: uma consulta por `dependsOn` e por `observedUndoIds`, até cerca de 100 mil consultas segurando o lock | **Corrigido no passo 1** |
| 4 | Média | Cada operação reconstrói as projeções da conta inteira; as recompensas são recalculadas até 50 vezes por lote e em todo pull ocioso | Passo 2 |
| 5 | Média | Snapshots sem limite por conta, gravados linha a linha | Passo 2 |
| 6 | Média | Atualização da Agenda: até 100 mil eventos numa só transação, com uma busca por evento que não usa índice | Índice **corrigido no passo 1** (V30); tamanho da transação no passo 2 |
| 7 | Média | No app, uma escrita feita durante uma sincronização espera até 5 min | Passo 3 |
| 8 | Média | No app, qualquer falha de refresh (429, 503, timeout) desconecta o usuário, contrariando o REQ-CTA-004 | Decisão de Pedro pendente |
| 9 | Média | No app, o histórico local cresce sem limite e é relido inteiro; o cálculo de `limitReached` é quadrático | Passo 3 |
| 10 | Média | O `.gitignore` não cobria credenciais do Play, EAS, Firebase e Apple | **Corrigido no passo 1** |
| 11 | Baixa | IDs de sucessor repetidos, fuso desconhecido ou fuso fixo (`+05:00`) derrubavam o envio inteiro, e o aparelho repetia o mesmo envio para sempre | **Corrigido no passo 1** |
| 12 | Baixa | Qualquer violação de unicidade respondia 409 `email_unavailable` | **Corrigido no passo 1** |
| 13 | Baixa | O login nativo não validava `deviceId` nem tamanho de campos | **Corrigido no passo 1** |
| 14 | Baixa | O tempo de resposta do login revela se o e-mail tem conta; não há detecção de reuso de refresh token; o Argon2 está um pouco abaixo da recomendação da OWASP | Aberto |
| 15 | Baixa | No app: sincronização "bloqueada" só sai reiniciando; título visível na tela de bloqueio; toque duplo pode criar tarefa repetida | Aberto (passo 3) |
| 16 | Baixa | Apagar um hábito reescreve o orçamento de XP de todos os dias e força resync completo nos outros aparelhos | Aberto |
| 17 | Baixa | Infra: PWA (pausada) sem CSP; imagens Docker de outubro fora da varredura de CVEs; sem `HEALTHCHECK`; 4 avisos npm moderados só em ferramentas de teste | Aberto |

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
