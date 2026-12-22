# spec/00 — Modelo de dados

Este é o contrato de schema **da Fase 1**. **Nenhuma tabela ou coluna da Fase 1 pode ser criada fora daqui.** As tabelas dos módulos de Fase 2A estão nos specs dos respectivos módulos (`09-noticias.md` §8, `10-esportes.md` §5) e só entram quando aquela fase começar. Mudança exige migration + atualização deste arquivo no mesmo commit.

**Estado da revisão — 25/09/2026:** §§1–10 preservam o inventário anterior da Fase 1, ainda incompleto. Os invariantes aprovados em §11 são vinculantes; §12 propõe a representação do primeiro marco e explicita as substituições necessárias. Não gerar migrations diretamente do inventário antigo. Quantidades, recorrência e proteção de ofensivas ainda exigem desenho próprio em seus incrementos. Não há aplicação nem migrations nesta etapa documental.

**Decisões de 15/11/2026 (Q94–Q176):** a modelagem dos incrementos da Fase 1 posteriores ao M1 (tarefas, hábitos ampliados, gamificação, agenda, briefing e assistente) foi fechada por Pedro e está em §13. Onde §§2–7 divergem de §13, prevalece §13. Cada incremento aplica sua parte com Flyway/Drizzle próprias, sem alterar V1–V6.

SQLite e Postgres têm **representações diferentes ligadas por contratos explícitos** (§12). Credenciais são exclusivas do servidor/SecureStore; intenções pendentes pertencem ao aparelho; fatos canônicos são replicados por projeções permitidas. UUID e instantes usam tipos nativos no Postgres e texto no SQLite; diferenças não se limitam aos tipos.

Migrations do backend são Flyway, em `/api/src/main/resources/db/migration/`. Migrations locais do app são Drizzle. As duas evoluem **no mesmo commit** quando uma mudança afeta os dois armazenamentos; uma tabela privada do servidor não exige uma cópia local.

As tabelas do módulo Agenda estão em §13.4 deste arquivo (Q143, 15/11/2026); `specs/12-agenda.md` §7 descreve seu papel funcional. As dos módulos de Fase 2A, nos specs 09 e 10.

---

## 1. Convenções de todas as tabelas

Toda tabela de domínio tem:

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | uuid v7 | gerado no cliente para entidades criadas pelo app; entidades exclusivas do servidor ainda exigem delimitação |
| `user_id` | uuid | FK → `users.id`; base de toda policy RLS |
| `created_at` | timestamptz | UTC |
| `updated_at` | timestamptz | UTC; atualizado em toda escrita |
| `deleted_at` | timestamptz null | soft delete |
| `sync_version` | integer | incrementa a cada escrita; usado na reconciliação |

---

## 2. Conta

### `users`
| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid | UUID v7 gerado no cadastro |
| `email` | text | |
| `display_name` | text | |
| `timezone` | text | IANA, ex. `America/Belem`. **Fonte da verdade do dia lógico** |
| `day_start_hour` | int | default `4`. Ver glossário do PRD |
| `plan` | text | `free` \| `pro`. Sempre `free` no v1 (ADR-006) |
| `onboarded_at` | timestamptz null | |
| `streaks_enabled` | boolean | default `true`. Usuário pode desligar ofensiva inteira; sincronizado, em Ajustes (Q125, 15/11/2026) |
| `streak_reminder_time` | time null | default nulo = lembrete de ofensiva desligado; hora local do perfil (Q125, 15/11/2026) |
| `briefing_layout` | jsonb | lista ordenada `{card, hidden}`; LWW; card novo entra no fim visível (Q146, 15/11/2026) |
| `briefing_time` | time null | default `07:00`; nulo = briefing matinal desligado (Q148, 15/11/2026) |
| `ai_consent_at` | timestamptz null | consentimento para envio de conteúdo ao provedor de LLM; pedido no primeiro toque do FAB, revogável em Ajustes (Q157, 15/11/2026). Instante do servidor, via `PUT /api/v1/me/consents` (Q185, 15/11/2026) |
| `ai_consent_provider` | text null | provedor efetivo consentido, gravado junto de `ai_consent_at`; trocar o provedor efetivo zera os dois (Q184, 15/11/2026) |
| `analytics_consent_at` | timestamptz null | opt-in de telemetria de produto (REQ-NFR-003); PostHog Cloud UE, revogar apaga a pessoa via API (Q167, 15/11/2026) |
| `password_hash` | text | bcrypt/argon2. Nunca sai da camada de identity |
| `deleted_at` | timestamptz null | exclusão confirmada da conta (REQ-CTA-011); a linha vira registro mínimo sem dado pessoal (§12.12) |
| `purged_at` | timestamptz null | expurgo físico dos dados de domínio concluído (Q350, V32); só existe com `deleted_at` |

---

## 3. Hábitos

### `habits`
| Coluna | Tipo | Notas |
|---|---|---|
| `title` | text | |
| `icon` / `color` | text | |
| `type` | text | `binary` \| `quantitative` \| `negative` |
| `target_amount` | numeric(12,3) null | só para `quantitative` (ex.: 2 de água); a partir de Q129 a meta vigente pertence a `habit_rules` (§13.2) |
| `unit` | text null | ex. `L`, `páginas`, `min`; texto livre com até 20 caracteres (Q128, 15/11/2026). Tipo e unidade fixos após o primeiro registro, mesmo desfeito (Q130, Q324) |
| `schedule_kind` | text | `daily` \| `weekdays` \| `times_per_week` \| `interval`. Agenda e meta vigentes são versionadas em `habit_rules` (Q129, §13.2); estas colunas descrevem o conteúdo de uma versão |
| `weekdays` | int[] | `[1..7]`, ISO (1=segunda). Só para `weekdays` |
| `times_per_week` | int null | só para `times_per_week` |
| `interval_days` | int null | só para `interval`, de 2 a 365 dias (Q277) |
| `reminder_times` | text[] | `["07:30","21:00"]`, hora local; opcional, até 3, vazio por padrão, LWW; não dispara se cumprido no dia lógico (Q112, 15/11/2026) |
| `archived_at` | timestamptz null | instante do último arquivamento, mantido na reativação (Q317). O hábito está arquivado quando ele não é nulo e é posterior a `reactivated_at`, ou este é nulo; some do Briefing mas mantém histórico; reativar inicia nova série preservando o recorde; título único só entre ativos (Q134, 15/11/2026) |
| `reactivated_at` | timestamptz null | instante da última reativação no relógio do aparelho (Q304, Q309, Q318); nulo nas reativações anteriores à V23. Não vai ao cliente |
| `series_start_day_key` | date null | dia lógico da reativação ou da correção de tipo aceita pelo servidor; a ofensiva atual conta a partir dele e a série nunca atravessa esse início (Q301, 09/12/2026; Q323, 13/12/2026) |
| `type_corrected_at` | timestamptz null | instante da última correção de tipo ou unidade no relógio do aparelho (Q323). Não vai ao cliente |
| `type_revision` | bigint null | revisão em que a correção foi aceita; regras de `habit_rules` com revisão menor deixam de valer |
| `type_start_day_key` | date null | dia lógico da aceitação da correção; antes dele só contam os dias registrados (Q323) |
| `sort_order` | int | |

### `habit_logs`
| Coluna | Tipo | Notas |
|---|---|---|
| `habit_id` | uuid | |
| `day_key` | text | `YYYY-MM-DD` no fuso do usuário |
| `status` | text | `done` \| `skipped` \| `partial`; hábito negativo acrescenta `resisted` (10 XP) \| `relapse`, exclusivos no dia, vale a última ação (Q133, 15/11/2026) |
| `amount` | numeric null | total diário do hábito quantitativo, derivado das contribuições vigentes; não substitui a representação dos lançamentos individuais |
| `logged_at` | timestamptz | quando de fato registrou (pode ser retroativo) |
| `source` | text | `manual` \| `assistant_text` \| `assistant_voice` \| `notification` |

**Constraint crítica:** `unique (habit_id, day_key) where deleted_at is null`.
Ela impede múltiplas linhas ativas para o mesmo hábito/dia, mas não garante sozinha a idempotência de XP nem preserva lançamentos de aparelhos diferentes. Desmarcar e remarcar não pode criar outra identidade lógica de cumprimento. O contrato de §11 deve orientar a revisão dessa representação.

### `habit_streaks` (cache derivado, nunca fonte da verdade)
`habit_id` (PK), `current_streak` int, `longest_streak` int, `last_done_day_key` text, `computed_at`.

**Decidido em Q135 (15/11/2026):** `longest_streak` (recorde) é materializado no servidor e chega ao app pelo pull (§13.2); a ofensiva atual continua calculada localmente numa janela de 400 dias. **Decidido em Q123 (15/11/2026):** `freezes_used_this_month` sai do modelo; proteções pertencem à conta e ao dia lógico protegido e ficam em `streak_protections` (§13.3), calculadas pelo servidor. Correção que elimina toda necessidade de proteção devolve a unidade ao mês original (REQ-GAM-011a).

> Recalculável a partir dos fatos de hábitos, regras vigentes e proteções canônicas; somente `habit_logs` não basta para as decisões aprovadas. Deve existir um comando `recomputeStreaks(userId)` usado em teste e em recuperação.

---

## 4. Tarefas

### `tasks`
| Coluna | Tipo | Notas |
|---|---|---|
| `title` | text | |
| `notes` | text null | |
| `status` | text | `todo` \| `doing` \| `done` \| `canceled` \| `skipped` (ocorrência pulada de série, Q177, 15/11/2026) |
| `priority` | text | `none` \| `low` \| `medium` \| `high` |
| `due_date` | date null | prazo só com data civil (R4-Q18); preservado ao mudar de fuso (Q94, 15/11/2026) |
| `due_at` | timestamptz null | instante do prazo com hora. `CHECK (num_nonnulls(due_date, due_at) <= 1)`: no máximo um dos dois (Q94) |
| `parent_id` | uuid null | subtarefa: um nível, sem prazo, sem série e sem XP; não notifica (Q108, Q113, 15/11/2026) |
| `series_id` | uuid null | ocorrência de `task_series` (§13.1); substitui `recurrence_rule`/`recurrence_parent_id` (Q101, 15/11/2026) |
| `series_position` | int null | posição prevista na série; `UNIQUE (user_id, series_id, series_position)`; COUNT compara com a posição (Q101) |
| `generated_untouched` | boolean | default `false`; `true` na sucessora gerada, limpo definitivamente por qualquer mutação do usuário (Q102, 15/11/2026) |
| `reminder_enabled` | boolean | default `true`; toggle "Lembrete" na edição; tarefa com prazo notifica por padrão (Q113, 15/11/2026) |
| `completed_at` | timestamptz null | relógio do cliente; servidor recusa valor no futuro (Q96, 15/11/2026); até 5 min à frente do aceite é gravado como o aceite (Q263, 21/11/2026; Q265 estende a regra a pular, cancelar e desfazer) |
| `sort_order` | int | |

`due_is_all_day` deixa de ser coluna: é derivado de `due_date is not null` (Q94). `recurrence_parent_id` e `recurrence_rule` em `tasks` foram substituídos por `task_series` (Q101).

### `task_tags` e `tags`
`tags`: `name`, `color`; entidade própria sincronizada (Q108, 15/11/2026). `task_tags`: `task_id`, `tag_id` (PK composta com `user_id`); no protocolo é um campo da tarefa, o conjunto de IDs, com LWW do campo inteiro (Q108). Detalhes em §13.1.

---

## 5. Gamificação

### `xp_events` — concessões com valor preservado; reversão/restauração em revisão
| Coluna | Tipo | Notas |
|---|---|---|
| `amount` | int | sempre positivo |
| `source_type` | text | `habit_log` \| `task_completion` \| `streak_milestone` \| `achievement` |
| `source_id` | uuid | referência à origem canônica; deve identificar o mesmo fato lógico após reconciliação e desfazer/refazer, sem depender de IDs locais concorrentes |
| `day_key` | text | dia lógico em que o XP contou |
| `module` | text | `habits` \| `tasks` \| `achievements` — usado no teto diário por módulo. Marcos de ofensiva e conquistas usam `achievements` e não consomem teto (Q121, 15/11/2026) |

**Constraint crítica de idempotência:** `unique (user_id, source_type, source_id)`.
Reprocessar o mesmo fato não pode gerar XP em dobro; a constraint exige que o mapeamento da origem canônica já esteja resolvido. Desfazer um registro **não** apaga a concessão. Refazer restaura o valor e o dia originais sem consumir novamente o teto (REQ-GAM-003a). A representação do histórico dessas transições ainda precisa ser definida; o campo de estado abaixo não é sozinho uma trilha de histórico.

| `reverted_at` | timestamptz null | quando o evento de origem foi desfeito |

XP válido = `sum(amount) where reverted_at is null`.

### `achievements` (catálogo, seed estático) e `user_achievements`
`achievements`: `code` (único, ex. `streak_7`), `title`, `description`, `icon`, `xp_reward`, `criteria` (jsonb). Catálogo inicial em Q122 (§13.3).
`user_achievements`: `code`, `unlocked_at`, `day_key`. `unique (user_id, code)` (Q124, 15/11/2026); concedida pelo servidor, nunca revogada. Detalhes em §13.3.

### `user_progress` (cache derivado)
`user_id` (PK), `total_xp`, `level`, `xp_into_level`, `xp_to_next_level`, `global_streak_days`, `computed_at`.

---

## 6. Assistente

### `assistant_actions` — trilha de auditoria, obrigatória
| Coluna | Tipo | Notas |
|---|---|---|
| `id` | uuid | id da proposta: o `requestId` do `/interpret` com os dois últimos dígitos hexadecimais trocados por `proposal_index` (Rodada 28) |
| `conversation_id` | uuid | o `requestId` (a `Idempotency-Key` do `/interpret`); agrupa as linhas de um pedido |
| `proposal_index` | smallint | 0–14: propostas e candidatos de `clarify`, na ordem da resposta; 128–255: chamadas descartadas pelo servidor, que o app nunca vê (V34) |
| `input_mode` | text | `text` \| `voice` |
| `transcript` | text null | o que o STT entendeu |
| `tool_name` | text | ex. `create_task` |
| `tool_args` | jsonb | argumentos exatos |
| `status` | text | `proposed` \| `confirmed` \| `executed` \| `rejected` \| `reverted` \| `failed` (o desfecho `failed` do `assistantAction.report`, V34) |
| `entity_type` / `entity_id` | text / uuid null | o que foi criado ou alterado |
| `before_snapshot` | jsonb null | **removido por Q155 (15/11/2026):** desfazer é o comando de domínio inverso enfileirado pelo app, não restauração de snapshot |
| `error` | text null | código `^[a-z][a-z0-9_]*$`: o do aparelho no report, ou o motivo do descarte (`unknown_tool`, `invalid_json`, `invalid_arguments`, `unknown_entity`, `habit_type_mismatch`, `bulk_delete`, `duplicate_clarify`, `too_many`) |
| `provider` | text | provedor efetivo do pedido (Q158) |
| `model` | text | versão do prompt e modelo usados, `assistant-v2:<modelo>` (REQ-IA-018; a v2 acrescenta `create_event`) |
| `tokens_in` / `tokens_out` | int | para controle de custo |
| `latency_ms` | int | tokens e latência são do pedido inteiro (com a correção de JSON), repetidos em cada linha dele |
| `tap_to_saved_ms` | int null | do toque no FAB à gravação local, informado pelo report (REQ-IA-004a, G275) |
| `created_at` / `updated_at` | timestamptz | `transcript` e `tool_args` viram nulos após 90 dias (G280) |

### `ai_usage_quota`
`user_id`, `period_day_key`, `requests_count`, `tokens_total`. `stt_seconds` sai do modelo: STT é nativo no Android e não passa pelo backend (Q152, 15/11/2026). Limite de 50 requisições/dia com o provedor do servidor (Q156); detalhes em §13.5.

### `ai_provider_credentials`
Chave própria (BYOK) do assistente, cifrada; ver §13.5 (Q160, 15/11/2026).

---

## 7. Infra de sincronização

### `sync_mutations` (só local, nunca sobe como tabela)
`id`, `entity_type`, `entity_id`, `operation` (`insert`|`update`|`delete`), `payload` jsonb, `created_at`, `attempts`, `last_error`, `status` (`pending`|`sent`|`failed`).

### `sync_state` (só local)
`last_pulled_at`, `device_id`.

---

## 8. Diagrama de relações

```
users 1──n habits 1──n habit_logs
users 1──n habits 1──n habit_rules / habit_contributions
users 1──n task_series 1──n tasks
users 1──n tasks  1──n tasks (subtarefa, parent_id)
users 1──n tags   n──n tasks (task_tags)
users 1──n xp_events ──> (habit_logs | tasks | streak_milestone | user_achievements)
users 1──1 user_progress
users 1──n user_achievements n──1 achievements (code)
users 1──n streak_protections
users 1──n calendar_accounts 1──n calendars 1──n calendar_events
users 1──n assistant_actions
users 1──n ai_usage_quota
users 1──n ai_interpret_requests
users 1──0..1 ai_provider_credentials
```

## 9. Índices obrigatórios

- `habit_logs (user_id, day_key)` — monta o card de hábitos do Briefing
- `habit_logs (habit_id, day_key)` — cálculo de ofensiva
- `tasks (user_id, status, due_at)` — listagem principal
- `xp_events (user_id, day_key, module)` — teto diário de XP
- O pull do primeiro marco usa `(user_id, revision)` no feed de §12; `updated_at` isolado não é um cursor seguro

## 10. Isolamento (Postgres puro)

Sem BaaS, o isolamento é responsabilidade da aplicação — com RLS como rede de segurança. Ver `CLAUDE.md` §5 para as três camadas obrigatórias.

- Toda tabela de domínio: `ENABLE ROW LEVEL SECURITY` com policy `using (user_id = current_setting('app.user_id')::uuid)`
- Um interceptor de transação executa `SET LOCAL app.user_id = ?` a partir do JWT, no início de toda transação autenticada
- A conexão da aplicação **não** usa role superusuário, senão a RLS é ignorada silenciosamente. Role dedicada, sem `BYPASSRLS`
- Migrations rodam com role separada, essa sim com privilégio de DDL
- `xp_events`: a aplicação nunca altera o valor ou dia da concessão original; a representação de reversão/restauração deve preservar o histórico (REQ-GAM-003a)
- Cada módulo tem teste de vazamento entre usuários (Definition of Done)

## 11. Invariantes aprovados para a revisão do modelo

Origem: [ADR-017](../docs/adr/0017-reconciliacao-de-registros-e-correcoes.md), [ADR-018](../docs/adr/0018-vigencia-das-regras-de-habitos.md) e respostas R3–R6/Q29 de 25/09/2026. Esta seção fixa o comportamento a representar, não introduz tabelas implicitamente.

| Conceito | Garantia exigida |
|---|---|
| Cumprimento diário | Uma identidade lógica por conta, hábito e dia, preservada na reconciliação e no ciclo desfazer/refazer |
| Lançamento quantitativo | Cada contribuição intencional é distinguível e conta uma vez; sua reversão retira apenas aquela contribuição |
| Marcação após desfazer | Distinguir a ação que já incorporou a correção de outra concorrente que a desconhecia; horário isolado não prova essa relação |
| Edição de campos | Preservar mudanças em campos independentes e validar grupos de campos relacionados |
| Concessão de XP | Uma identidade por fato elegível canônico, com valor e dia preservados em reversão/restauração e sem novo consumo do teto |
| Envio repetido | Retry não é nova ação, contribuição ou concessão, mesmo após reconciliação |
| Ordem de aceitação | No mesmo campo concorrente, prevalece a última alteração aceita pelo servidor; retries não recebem nova posição e a sequência conhecida precisa ser respeitada |
| Agenda e meta | Após aceitação pelo servidor, regra geral no próximo dia lógico e transições de agenda semanal na próxima segunda-feira lógica; preservar regras históricas e não ativar proposta offline antecipadamente (Q25/Q29) |
| Tipo e unidade | Fixos após o primeiro registro; mudança de significado exige novo hábito, sem converter o histórico (Q26) |
| Prazo sem hora | Data civil preservada após mudança de fuso; o modelo precisa distingui-la de um instante UTC |
| Prazo com hora | Instante preservado ao mudar o fuso de exibição; não usar a data de prazo como dia lógico automático do XP |
| Posição de série recorrente | Posições puladas consomem o limite previsto; geração concorrente/retry não duplica sucessora, e desfazer precisa preservar trabalho posterior (REQ-TAR-005a/b) |
| Proteção de ofensiva | Cota por conta/mês e consumo por dia lógico compartilhado; devolver ao mês original apenas quando nenhuma série depender da proteção; sem acúmulo, cumprimento ou XP |
| Hábito negativo | Distinguir ausência de recaída, registro explícito de resistência e recaída; só a resistência explícita origina os 10 XP diários; resistência e recaída registradas contam para a global, a ausência de recaída não (R5-Q21, Q319) |

Antes de fechar o schema, definir a representação e as constraints correspondentes, o mapeamento local/servidor e os resultados de confirmação do sync. Escolhas de tabelas, IDs físicos e algoritmos são responsabilidade de engenharia; qualquer mudança no comportamento acima exige decisão explícita. O resto das lacunas da auditoria permanece em acompanhamento.

## 12. Proposta de representação do primeiro marco

**Baseline de engenharia m1.1**, vinculada ao [contrato técnico](13-contrato-primeiro-marco.md) e aos [contratos executáveis](../contracts/primeiro-marco/README.md). O [DDL Postgres](../contracts/primeiro-marco/postgres.sql) e o [DDL SQLite](../contracts/primeiro-marco/sqlite.sql) concretizam esta seção; são contratos de referência, ainda não migrations Flyway/Drizzle aplicadas à aplicação. O primeiro marco usa hábitos binários diários e XP básico. Não criar tabelas vazias para todos os módulos futuros.

### 12.1 Propriedade, identidade e tipos

- `accountId` no protocolo corresponde a `users.id` e a `user_id` nas tabelas. `users` é a raiz: não tem FK `user_id` para si mesma.
- Entidades criadas offline e operações usam UUID v7 gerado no app. Contas, sessões, estados diários canônicos e concessões são identificados pelo servidor. Seus IDs não são segredos nem concedem acesso.
- A identidade do cumprimento é `(user_id, habit_id, day_key)`. Um `habit_day_id` canônico, atribuído uma vez pelo servidor, referencia essa chave em XP. O cliente usa a chave composta antes do primeiro ack e incorpora o ID sem criar outro cumprimento.
- FK entre dados de uma conta inclui `user_id`: uma referência a `habit_id`, recibo ou desfazer de B não pode ser ligada a A. Não confiar somente em UUID globalmente único.
- Revisões são inteiros de 64 bits no servidor; no JSON, usar **strings decimais**, evitando perda de precisão no JavaScript. Comparar como inteiros, nunca lexicalmente. `day_key` é data lógica, não instante; preservá-la como `YYYY-MM-DD`.
- `created_at`/`updated_at` e tombstones pertencem às entidades mutáveis; fatos, recibos e transições não recebem soft delete genérico. Eles exigem retenção/exclusão própria. As colunas comuns de §1 não são copiadas cegamente para toda tabela.

### 12.2 Postgres: escrita canônica e dados privados

Todas as linhas privadas de domínio têm `user_id`, isolamento e índices por conta. Campos abaixo são específicos além dessa propriedade. `revision` representa a aceitação na conta, compartilhada por todos os efeitos da mesma transação.

| Tabela proposta | Campos essenciais | Chave e garantia |
|---|---|---|
| `users` | `id`, `email`, `password_hash`, `display_name`, `timezone`, `day_start_hour`, `plan`, `onboarded_at`, `analytics_consent_at`, `created_at`, `updated_at`, `deleted_at`, `revision` | PK `id`; unicidade de e-mail conforme normalização a fixar no schema de Identity. Hash nunca sai de Identity. Primeiro marco mantém `plan=free`. Exclusão de conta: `deleted_at`, `purged_at` (V32) e registro mínimo em §12.12. Incrementos da Fase 1 acrescentam `streaks_enabled`, `streak_reminder_time`, `briefing_layout`, `briefing_time` `ai_consent_at` e `ai_consent_provider` (Q125, Q146, Q148, Q157, Q184 — §13.6) |
| `identity_sessions` | `id`, `device_id`, `revoke_secret_hash`, `expires_at`, `revoked_at`, `created_at` | Sessão/família de refresh; segredo limitado de revogação não autentica nem permite leitura |
| `identity_refresh_tokens` | `id`, `session_id`, `token_hash`, `expires_at`, `used_at`, `revoked_at`, `replacement_id` | Hash único; consumir/rotacionar atomicamente, preservar evidência de uso; nunca persistir token em claro. `replacement_id` aponta o sucessor vigente: na reemissão por resposta perdida (G262, spec/13 §2) passa a apontar o novo token e o sucessor perdido recebe `revoked_at`; `used_at` conserva o instante da rotação original |
| `identity_password_resets` | `id`, `token_hash`, `expires_at`, `used_at` | Token de uso único; validade de uma hora; confirmar invalida outros links abertos da conta e revoga sessões antigas |
| `habits` | `id`, `title`, `icon`, `color`, `sort_order`, `type`, `schedule_kind`, `start_day_key`, `creation_time_context`, `created_at`, `updated_at`, `deleted_at`, `revision` | PK `(user_id,id)`; M1 aceita somente `binary/daily`; data inicial preserva criação offline. Título obrigatório e único entre ativos conforme REQ-HAB-001 e spec/02 §5, caso 11; metadados atualizados por patch |
| `habit_day_states` | `id`, `habit_id`, `day_key`, `done`, `revision` | PK `(user_id,id)`; UNIQUE `(user_id,habit_id,day_key)` **sem filtro de estado ativo**; ID preservado em desfazer/refazer. Estado recalculável dos fatos |
| `habit_binary_facts` | `operation_id`, `habit_day_id`, `kind` (`mark/unmark`), `occurred_at`, `time_context`, `accepted_revision` | PK `(user_id,operation_id)`; um fato por intenção aceita; append-only durante vida da conta |
| `habit_mark_context` | `mark_operation_id`, `undo_operation_id` | PK das três colunas com `user_id`; referências a fatos da mesma conta/dia, com tipos conferidos pelo domínio. Materializa `observedUndoIds`; sem inferir contexto por timestamp |
| `xp_award_decisions` | `source_type`, `source_id`, `outcome` (`granted/limit_reached`), `xp_event_id` nullable, `revision` | PK `(user_id,source_type,source_id)`; primeira avaliação elegível imutável. `granted` exige concessão; `limit_reached` não permite criar uma no refazer |
| `xp_events` | `id`, `source_type`, `source_id`, `amount`, `day_key`, `module`, `budget_cost`, `active`, `revision` | PK `(user_id,id)`; UNIQUE `(user_id,source_type,source_id)`; no M1 origem `habit_log` aponta a `habit_day_states.id`. Valor, dia e custo originais imutáveis; `amount>0` |
| `xp_transitions` | `operation_id`, `xp_event_id`, `kind` (`grant/reverse/restore`), `accepted_at`, `revision` | UNIQUE `(user_id,operation_id,xp_event_id)`; mudança de estado e histórico na mesma transação. Sem apagar concessão ao desfazer |
| `xp_daily_budgets` | `day_key`, `module`, `consumed`, `revision` | PK `(user_id,day_key,module)`; `consumed>=0`, derivável de concessões originais/custos; reversão/restauração não alteram consumo. Fórmula do limite em REQ-GAM-002 |
| `sync_account_state` | `last_revision`, `feed_epoch` | PK `user_id`; linha bloqueada durante cada aceitação. Revisão atribuída após lock, sem publicar operação ainda não confirmada |
| `sync_operation_receipts` | `operation_id`, `device_id`, `client_sequence`, `payload_hash`, `outcome`, `accepted_revision`, `result`, `processed_at` | PK `(user_id,operation_id)`; UNIQUE `(user_id,device_id,client_sequence)`; conteúdo e resultado imutáveis. Rejeição definitiva também tem recibo; falha transitória/dependência ausente não encerra operação |
| `sync_changes` | `revision`, `committed_at`, `envelope` | PK `(user_id,revision)`; envelope imutável com todos os efeitos e resultados públicos das operações de origem. Sem senhas/tokens/hashes privados; paginação nunca corta uma transação |
| `sync_deleted_ids` | `entity_kind`, `entity_id`, `deleted_revision` | PK `(user_id,entity_kind,entity_id)`; informação mínima impede recriação por clientes antigos após expirar o feed |

`sync_changes` e o protocolo **não** expõem tabelas inteiras. Perfil, hábito, cumprimento com contexto, concessões/transições e consumo de orçamento têm representações próprias permitidas. O orçamento consumido não é um total de XP editável pelo cliente; `user_progress` continua cache local derivado.

O feed retém tombstones por 90 dias. Recibos mínimos e IDs excluídos sobrevivem a essa janela enquanto a conta existir, sem reter payloads sensíveis desnecessários; a exclusão confirmada da conta abrange também esses dados. O expurgo diário de §12.12 apaga todas essas representações da conta excluída (feed, recibos, lotes, snapshots e IDs excluídos). A compactação de fatos/contextos depende de prova de preservação da reconciliação; não descartar contexto porque seu dia é antigo.

Cadastro/login/reset antecedem a autenticação e usam repositórios privados de Identity com consultas restritas à operação. Não aceitar `user_id` externo para contornar RLS. Definir/testar a role desses acessos separadamente da role de domínio; a conexão comum não deve ser superusuária, dona das tabelas ou ter `BYPASSRLS`. Policies de domínio cobrem leitura e escrita. O DDL e seus testes devem demonstrar essa fronteira.

### 12.3 SQLite e SecureStore: cópia permitida e intenções locais

Um banco por conta, selecionado somente após autenticar o `accountId`; depois, a sessão local mantida permite uso offline. Logout fecha seu acesso e troca de conta nunca mescla bases. A identidade da instalação fica separada da identidade da conta.

| Representação local | Conteúdo e regra |
|---|---|
| `account_profile` | Somente campos públicos necessários ao app: `id`, nome, fuso/início do dia, plano, onboarding e consentimento de telemetria, com revisão. Sem `password_hash`, tokens ou segredos de revogação |
| `canonical_habits` | Snapshot confirmado dos campos de hábito de §12.2 e revisão; novas criações offline ainda não confirmadas pertencem às intenções/projeções |
| `canonical_habit_days` | Chave hábito/dia, ID canônico quando conhecido, `done`, `known_undo_ids`, revisão; as marcações pendentes conservam o contexto de quando foram feitas |
| `canonical_xp_events` / `canonical_xp_transitions` | Concessões/histórico confirmados; `amount`, dia, origem, custo, estado e revisões recebidos somente do servidor |
| `canonical_xp_decisions` | Avaliação confirmada por origem, incluindo ausência de prêmio por limite; necessária para não projetar novo prêmio no refazer |
| `canonical_xp_budgets` | Consumo confirmado por dia/módulo e revisão; base para projeção offline, nunca enviado como fato calculado pelo cliente |
| `sync_mutations` | `operation_id` PK, `device_id`, `client_sequence` único na conta/instalação, envelope e dependências, estado (`pending/in_flight/retry_wait/deferred/blocked_local/rejected/acknowledged`), `attempts`, `next_attempt_at`, erro tipado e resultado confirmado. `in_flight` volta a retry após reinício, com mesmo conteúdo/ID. Desde a migration SQLite 0012: `operation_hash` (prova conferida) e `acknowledged_at`; confirmações com mais de 90 dias passam a `sync_compacted_operations` (abaixo) |
| `sync_state` | Cursor de pull opaco, versão local, próxima sequência, progresso de onboarding e referência à recuperação em curso. Ack isolado não avança cursor |
| `habit_views` / `xp_view` | Projeções de base canônica mais intenções ainda pendentes; reconstruíveis. Ação rejeitada sai da projeção aplicada, mas seu conteúdo continua recuperável na fila |
| Staging de snapshot | Outra base da mesma conta, associada a snapshot/cursor `H`; não substitui a fila. Troca apenas após validar a cópia completa, com recuperação de interrupção |
| SecureStore | Access/refresh da sessão ativa e credencial limitada de revogação pendente. SQLite contém somente referências opacas; nenhum segredo no envelope de sync |

Nas bases canônicas, comparar revisões por entidade antes de substituir dados; uma página de pull antiga não regride um fato mais novo já recebido por ack. Na aplicação da página, atualizar base, confirmações de operações, projeções e cursor atomicamente. No snapshot, consultar os recibos pendentes vinculados ao corte `H` antes de recompor a projeção (spec/13 §7). Registro local cria intenção e projeção na mesma transação. As credenciais no SecureStore exigem rotina de recuperação própria; não alegar transação atômica entre SecureStore e SQLite.

Concretização do retry em 28/09/2026: antes do push, `attempts` e `next_attempt_at` são persistidos junto ao estado `in_flight`; um reinício conserva o envelope e a espera. Até dez tentativas transitórias, usar `retry_wait` (ou `deferred` para dependência ainda ausente); ao esgotar, `blocked_local` com `error.code = retry_exhausted` representa o estado público `failed`. Esse bloqueio não é rejeição do servidor: mantém intenção e projeção pendentes. O `Retry-After` recebido na décima falha continua em `next_attempt_at`, mesmo em `blocked_local`; esgotamento não dispensa a espera mínima de spec/06 §3.1. Vencer esse prazo não reativa automaticamente o envio. A ação explícita, permitida somente depois do prazo, restaura `pending`, zera tentativas/erro/prazo das intenções elegíveis e conserva ID, sequência, conteúdo e dependências. Rejeições definitivas não são reativadas por essa ação. Usa os campos e estados existentes, sem mudança de schema ou migration.

Recuperação local em 28/09/2026: `error` também comporta `resolution: {kind: "discarded"}` ou `resolution: {kind: "corrected", replacementOperationId: UUID}`. Esse metadado é exclusivo do cliente, não integra erro/recibo HTTP; `result` conserva o recibo do servidor, e o envelope antigo nunca é reescrito. `rejected` identifica rejeição recebida; `blocked_local`/`dependency_rejected` identifica filha impedida localmente; `blocked_local`/`context_limit_reached` preserva intenção acima de 4096 referências, fora da projeção e do envio. A resolução retira o item dos avisos em aberto, sem apagar silenciosamente as filhas ou o histórico. Repetição de recibo preserva essa resolução.

Novas operações de correção, sequências, vínculos e projeções são gravados na mesma transação SQLite. Remapear `dependsOn`, `observedUndoIds` e o hábito de uma criação substituta, incluindo correção da filha em sessão posterior. Preservar `occurredAt` original por padrão; correção explícita pode fornecer instante corrigido, sujeito à validação normal. Nenhuma data é reinterpretada automaticamente. A implementação usa os campos existentes; não houve mudança de schema ou migration neste incremento.

Compactação local em 19/12/2026 (G267/Q347, [auditoria de 18/12/2026](../docs/analises/2026-12-18-auditoria-seguranca.md), migration SQLite `0012_confirmed_compaction`). `sync_mutations` ganha `operation_hash` (hash SHA-256/JCS do envelope, preenchido quando o recibo comprova a intenção; nulo até a prova) e `acknowledged_at` (instante local da confirmação). A migration data as confirmações existentes com o instante da atualização, e a abertura seguinte grava o hash comprovado delas uma vez; depois disso a abertura não recalcula o hash de confirmações já comprovadas, só o de resultados sem prova gravados por um cliente anterior e o dos recibos a que uma identidade bloqueada ainda se refere. Uma operação `acknowledged` com prova e confirmada há mais de 90 dias sai de `sync_mutations` e vira `sync_compacted_operations(account_id, operation_id, operation_hash)`, PK `(account_id, operation_id)`. Esse registro mínimo basta para reconhecer a repetição de um recibo (uma confirmação já comprovada ignora recibos posteriores, como antes) e, por um trigger `BEFORE INSERT`, impede reusar o id numa nova intenção ou correção. `rejected`, `blocked_local` e pendentes nunca são compactadas, nem a confirmação que um bloqueio de identidade ainda usa como recibo original. A compactação roda em lotes de até 500 operações na abertura da conta e ao fim de um pull completo. O histórico do painel de sincronização deixa de listar as confirmações compactadas.

Essa proposta substitui, no M1, `habit_logs` como única fonte de histórico e o antigo `sync_state.last_pulled_at` como cursor. O ID canônico preserva o papel lógico de `source_type=habit_log`; nomes físicos podem ser ajustados no DDL sem mudar o comportamento.

Concretização do staging em 28/09/2026: `snapshot_staging` recebe cada página validada na mesma transação que avança `sync_state.snapshot_cursor`. Os campos existentes `snapshot_id`, `snapshot_revision` e `snapshot_expires_at` identificam a cópia; cursor nulo indica que as páginas terminaram. A quantidade esperada vem do manifesto da execução e é conferida novamente contra o staging antes do swap. Não há coluna nova. Depois de interrupção, solicitar manifesto novo e substituir somente o staging; não retomar uma cópia antiga usando metadados incompletos. Base, confirmações, projeções e cursor mudam numa transação final. [Evidências](../docs/analises/2026-09-28-snapshots-e-migrations.md).

### 12.4 Critérios antes das migrations

1. Schemas completos dos comandos/respostas, limites de campos, normalização/hash canônicos e política para dependências rejeitadas; exemplos devem usar revisões string.
2. DDL com constraints e FKs por conta; índices para consulta do Briefing, fatos/contextos, recibos e feed. Consultas representativas e teste de isolamento das roles, incluindo escrita indevida.
3. Snapshot estável e recuperação documentados: formato/token, persistência/expiração no servidor e retomada/swap no aparelho. Não paginar uma leitura viva como se fosse snapshot consistente.
4. Fixtures compartilhadas entre domínio Java/TypeScript e migrations locais de recuperação. A proposta não prova que implementações nas duas linguagens concordam.
5. Revisar política de XP quando o saldo não comporta o prêmio nominal (§5 do contrato) antes de implementar casos que a tornem observável.

Ficam fora do schema do M1: contribuições quantitativas, versões de agenda/meta, proteções de ofensivas, séries de tarefas, Agenda, IA e notificações. Desde 15/11/2026 (Q94–Q176) eles pertencem aos incrementos da Fase 1 posteriores ao M1, com representação em §13; cada incremento traz sua migration Flyway/Drizzle e atualiza §13 no mesmo commit. Não são requisitos esquecidos nem módulos autorizados a surgir incompletos ou antes da fatia correspondente.

### 12.5 Concretização da baseline m1.1

Os arquivos de contrato acima são parte deste modelo, não tabelas criadas fora dele. O DDL explicita nullability, defaults, chaves e índices. A versão refinada acrescenta:

| Representação | Detalhe físico |
|---|---|
| Normalização de conta/hábito | `users.email_key`; `habits.title_key` e `normalization_version=1`; regras em contracts/primeiro-marco/README.md |
| Contexto de marcação | `habit_mark_context.habit_day_id` participa das duas FKs, impedindo referenciar fatos de outro dia/conta; tipos mark/unmark continuam validados no domínio |
| Orçamento | `xp_daily_budgets.due_habit_count`; limite calculado por `max(150,15N)`, consumo persistido separado de XP válido |
| Recibo | `affected_keys` identifica projeções a reler num retry sem reter versões antigas de todos os payloads |
| `sync_batches` | PK `(user_id,batch_id)`, `payload_hash` SHA-256 e `created_at`; detecta corpo diferente com a mesma chave de lote, mesmo após aceitação parcial |
| `sync_snapshots` | PK `(user_id,id)`, revisão H, época do feed, expiração e quantidade de entidades; manifesto só publicado após materialização consistente |
| `sync_snapshot_items` | PK `(user_id,snapshot_id,position)` e entidade permitida em JSON; FK composta para o manifesto, exclusão ao expirar |

No SQLite, os nomes `canonical_*` de §12.3 descrevem representações lógicas. A implementação física do contrato usa `canonical_entities(account_id,kind,entity_key,revision,payload)` e `projected_views`; schemas tipados de cada `kind` continuam obrigatórios. Isso não cria uma API de CRUD genérico. `account_storage` impõe uma conta por banco e FKs impedem anexar intenções de outra conta. `snapshot_staging` reside nesse mesmo banco, permitindo trocar base/cursor/confirmações numa transação, sem depender de renomear arquivos WAL.

Um armazenamento separado de controle da instalação contém somente `selected_account_id`, `session_generation`, `session_state` (`active/logging_out/locked`) e referências opacas às chaves do SecureStore, além da identificação da instalação. Nunca contém senha ou token. Sua representação/migration é local e segue o procedimento de recuperação definido no contrato; não é sincronizado.

O DDL Postgres inclui policies de domínio com `USING` e `WITH CHECK`, mas não grants permissivos de produção. Roles, acesso pré-autenticação de Identity e seus testes fazem parte da primeira migration executável. SQL foi analisado sintaticamente; policies e transações Postgres ainda precisam ser exercitadas no banco real. SQLite foi executado em memória com verificações de constraints e rollback, sem validar o adapter Expo.

Fechamento dos itens de §12.4: schemas/exemplos e estratégia de snapshot documentados; política de saldo parcial demonstrada fora do caminho válido do M1, que só concede 10 XP por hábito diário sem reduzir N. Testes Java/TypeScript, migrations, roles e build continuam trabalho da implementação. Não marcar essa implementação concluída por ter validado os contratos.

### 12.6 Aplicação inicial de migrations e permissões

Em 25–26/09/2026, V1 Flyway e a migration 0000 Drizzle concretizaram o DDL da §12.5. V2 separou grants de `ritmo_identity` e `ritmo_domain`, ativou RLS de perfil em `users` e restringiu domínio às colunas públicas do perfil. Roles não são donas das tabelas; somente Identity acessa hashes/sessões. Migração de domínio e contexto de conta são independentes do caminho pré-autenticado. Evidências e limites: [primeiro recorte executável](../docs/analises/2026-09-26-primeiro-recorte-executavel.md). Nenhum campo de domínio adicional foi introduzido.

### 12.7 Controle local de sessão — 26/09/2026

A migration `app/drizzle-control/0000_installation.sql` cria um SQLite separado (`installation.db`). `installation_control` tem `singleton=1`, `device_id`, `selected_account_id`, `session_generation`, `session_state`, `credentials_key` e `revoke_key`. `protected_keys(key,purpose,account_id,session_id)` registra referências opacas antes de gravar no SecureStore, para limpar escritas interrompidas e manter revogações pendentes. Não armazena senha, access, refresh nem segredo de revogação; não participa de sync. A geração avança ao encerrar/ativar uma sessão; cada conjunto renovado usa outra chave protegida. IDs de conta e sessão permitem conferir o conjunto antes de reabrir a conta.

Durante o refresh, `credentials_key` continua apontando para o conjunto atual; uso local permanece `active`. O novo conjunto é gravado em outra chave e só então seu ponteiro é publicado. Se a resposta se perde, o servidor responde `429`/`503` ou a gravação falha, o refresh atual continua guardado e é reenviado depois, inclusive após reinício; o servidor o aceita de novo por cerca de 60 s enquanto o par filho não foi usado (Q342, 19/12/2026, substitui a regra anterior de login online). Só uma recusa definitiva (`401`) faz `credentials_key` passar a null e exige login online, preservando dados locais. O registro de revogação original permanece independente desse ponteiro. Escritas de SecureStore são serializadas; o fence SQLite de logout acontece antes de qualquer espera. Falha nesse fence não é anunciada como logout concluído.

São migrations locais, sem alteração do schema do servidor; nenhuma Flyway vazia foi adicionada. Os bancos por conta existentes não são apagados nem recriados.

Recuperação concretizada em 27/09/2026 sobre `identity_password_resets` já existente na V1: token somente como hash, consumo dos links e revogação das famílias na transação da senha. Nenhuma coluna/tabela nova. [Evidências e limitações](../docs/analises/2026-09-27-recuperacao-de-senha.md).


### 12.8 Compatibilidade da aplicação — implementação de 29/09/2026

Concretização de REQ-SYN-014: a migration local `drizzle-control/0001_client_compatibility.sql` acrescenta `installation_control.blocked_client TEXT NULL`. O valor identifica o par versão/protocolo que recebeu exigência de atualização, sem credenciais ou dados de domínio. Restrição vale para a instalação, persiste no logout e não apaga bancos por conta. Um build diferente conserva somente leitura até validar uma resposta compatível; só então limpa o campo. O mesmo build bloqueado não contorna a restrição por retry ou reinício. Só o sinal explícito do servidor (`426` com `unsupported_version`) grava `blocked_client`; resposta `200` ilegível ou fora do schema é falha temporária (`invalid_response`), tratada com espera crescente e aviso de servidor com problema, sem gravar a restrição nem avançar o cursor (Q341, 19/12/2026).

No servidor, `app_compatibility(singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK(singleton), min_supported_version TEXT NOT NULL DEFAULT '0.1.0')` armazena a versão mínima estável no formato major.minor.patch (componentes de até seis dígitos, sem zeros à esquerda). É configuração global sem dados pessoais, consultada antes da autenticação; não é uma tabela de domínio por usuário e não é sincronizada. Flyway V3 cria a linha única. `ritmo_domain` tem somente SELECT; a role de migração/operação pode atualizar a política. Comparar componentes numericamente, ignorar metadados de build e considerar pré-release abaixo da versão estável de mesmo núcleo. Falha ao consultar configuração retorna indisponibilidade, sem prosseguir com versão mínima presumida.


### 12.9 Exclusão de hábito — 30/09/2026

O incremento usa os campos/tabelas existentes; sem novo DDL. Marcar `habits.deleted_at`, `updated_at` e `revision`; gravar `(user_id,habit,id,revision)` em `sync_deleted_ids`; invalidar `habit_day_states.done` e reverter somente `xp_events.active` ainda ativo. Uma transição `reverse` por concessão ativa e intenção de exclusão, sem novo fato de desfazer. Preservar identidade/dia/valor/custo, decisões originais, consumo, fatos/contextos e recibos técnicos. Q30 altera o caso antigo de XP preservado após exclusão; não disponibilizar o histórico do hábito como produto. Q31 aprova prêmio inteiro ou nenhum XP.

A API mantém o soft delete e consulta também `sync_deleted_ids` antes de criar: remover/expirar o feed não autoriza reutilizar ID. Snapshots incluem a invalidação e os fatos técnicos necessários a interpretar XP. Tombstone/recibo/extensão do envelope: spec/13 §18. A limpeza física/compactação de registros técnicos continua condicionada à preservação das invariantes; não foi adicionada rotina de expurgo neste recorte.


### 12.10 Estado operacional de WAL — 02/10/2026

Flyway V4 acrescenta `ritmo_wal_status(target pg_lsn) RETURNS jsonb`, função operacional sem tabela/campo de produto. Retorna `{position, durable}` para a barreira de publicação do spec/13 §20; posição é metadado do cluster, não cursor de conta. SECURITY DEFINER, search_path pg_catalog, sem SQL dinâmico; PUBLIC sem EXECUTE, ritmo_domain com EXECUTE. Dono de migrations precisa de visibilidade das estatísticas de replicação; runtime não recebe pg_read_all_stats nem REPLICATION. A função pode emitir um marcador operacional vazio/não transacional no WAL com flush local; nenhum acesso a tabelas de domínio/identidade ocorre nela. Configuração e arquivo físico de WAL não são dados sincronizados nem dispensam RLS nas consultas de negócio.

### 12.11 Retenção física do feed — 04/10/2026

Flyway V5 acrescenta em sync_account_state: feed_compacted_through BIGINT NOT NULL DEFAULT 0, com 0 ≤ limite ≤ last_revision; retention_next_at TIMESTAMPTZ NOT NULL DEFAULT '-infinity'; retention_completed_at TIMESTAMPTZ NULL. RLS/FORCE e grants existentes continuam válidos. Migration não remove o feed existente; o cleaner atualiza o limite junto ao prefixo removido. Não muda época, mensagens m1.1 ou schema SQLite.

ritmo_expire_sync(p_user UUID,p_now TIMESTAMPTZ,p_next TIMESTAMPTZ,p_limit INTEGER) RETURNS JSONB é SECURITY INVOKER, search_path pg_catalog, sem SQL dinâmico; PUBLIC sem EXECUTE, ritmo_domain com EXECUTE. Exige p_user igual a app.user_id e usa filtro explícito em todas as tabelas de domínio. Trava a linha da conta; processa apenas prefixo contíguo elegível e respeita H de snapshots válidos. Remove itens de cópias expiradas em lotes limitados; só remove manifestos vazios, sem cascata grande. Índice snapshots_account_expiry(user_id,expires_at,id) delimita a busca por conta. Identity enumera somente IDs com seu login existente; nenhum privilégio runtime novo sobre dados pessoais.

Agenda diária por conta e limites: [runbook](../api/ops/sync-retention.md). Falha não publica limite; batches incompletos permanecem devidos. Estado canônico, recibos, hashes, IDs excluídos, fatos/contextos, XP e orçamento não são objetos do expurgo.


### 12.12 Exclusão de conta e expurgo — V32, 19/12/2026

REQ-CTA-011 (Q169, Q349–Q353, G269–G273). Flyway V32:

- `users.purged_at timestamptz NULL`, com CHECK `purged_at IS NULL OR deleted_at IS NOT NULL`; índices parciais `users_pending_purge(deleted_at,id) WHERE deleted_at IS NOT NULL AND purged_at IS NULL` e `users_purged(id) WHERE purged_at IS NOT NULL`.
- `identity_web_contexts.close_reason` aceita também `deletion`.
- `DELETE` concedido a `ritmo_domain` em `streak_protections`, `user_achievements`, `habit_rules`, `habit_contributions`, `habit_streaks`, `calendar_accounts` e `calendars`, que não tinham. O expurgo roda com o login de domínio, `app.user_id` da conta e RLS/FORCE; a linha de outra conta continua fora de alcance. Nenhuma rotina de produto apaga essas linhas fora do expurgo.
- Sem objeto novo para a checagem de Q352: o login de domínio já lê `users.deleted_at` da própria conta desde V2 (grant de coluna e policy `account_profile` sobre `app.user_id`).

**Na confirmação**, numa transação de Identity: `email` e `email_key` viram `deleted:` + SHA-256 hexadecimal de `id:email_key` (sem `@`, então nunca colide com uma chave real e o mesmo e-mail pode cadastrar outra conta na hora); `password_hash` vira `!` (inutilizável); `display_name` vira `Conta excluída`; `timezone`, `day_start_hour`, `onboarded_at`, `analytics_consent_at`, `streaks_enabled`, `streak_reminder_time`, `ai_consent_at` e `ai_consent_provider` voltam ao padrão ou a nulo; `deleted_at=now()`. Todas as sessões e refresh tokens ficam revogados (as linhas ficam), os links de recuperação são apagados e os contextos web da conta são fechados com `deletion`. Depois do commit, o evento `AccountDeleted` faz a Agenda apagar o `refresh_token_ciphertext` e os canais da conexão viva (linha marcada `disconnected`/`deleted_at`, sem publicar no feed) e revogar o token no Google em segundo plano; falha no Google não desfaz nem atrasa a exclusão. BYOK (`ai_provider_credentials`, §13.5) e a pessoa no PostHog entram nesse mesmo evento quando suas fatias existirem.

**Expurgo** (job diário, Q350): para cada conta com `deleted_at` e sem `purged_at`, a Agenda tenta de novo a revogação (sem efeito se já feita) e, numa única transação de domínio da conta, cada módulo apaga as próprias tabelas: Gamificação (`user_achievements`, `xp_award_decisions`, `xp_transitions`, `xp_events`, `xp_daily_budgets`, `streak_protections`, `habit_streaks`; antes dos hábitos, porque `habit_streaks` referencia `habits` sem cascata), Hábitos, Tarefas, Agenda, Assistente (`assistant_actions`, `ai_usage_quota`, `ai_interpret_requests`, V34) e Sync (`sync_*`, inclusive `sync_deleted_ids`). Em seguida Identity apaga links de recuperação, contextos web da conta (ou de reserva que a esperava) e as instalações que só eles usavam, e grava `purged_at`. Uma falha deixa a conta pendente para o próximo lote.

**Registro mínimo:** sobrevivem a linha de `users` (id, hash do e-mail, `created_at`, `deleted_at`, `purged_at` e valores neutros) e as linhas de `identity_sessions`/`identity_refresh_tokens`, já revogadas e sem dado pessoal, só para responder `401 account_deleted` a outro aparelho. Quando a sessão e todos os seus refresh vencem, uma execução seguinte do job as apaga. Nenhuma tabela com `user_id` guarda outra linha da conta depois do expurgo; o teste `AccountPrivacyTests` verifica isso pelo catálogo, cobrindo tabelas futuras.

### Correspondência e diagnóstico de identidade — 07/10/2026

`sync_operation_receipts.payload_hash` existente fornece `operationHash` em respostas, inclusive registros antigos. `sync_mutations.error` guarda diagnóstico limitado com hashes/tipo e até um recibo original/um efêmero; `result` conserva o recibo conhecido sem substituí-lo por tentativa divergente. Dependentes incertas usam `identity_dependency_unresolved`. [Formatos/regras](13-contrato-primeiro-marco.md#concretização-da-correspondência--recorte-1-07102026). Nenhuma coluna nova ou migration; V1–V5 imutáveis.


## Preferência visual da instalação — Q56/Q58, 12/10/2026

Contrato local de REQ-DS-001, confirmado por Pedro: banco separado `ritmo-preferences.db`, sem identidade de conta ou segredo. Usar `SQLiteStorage` de `expo-sqlite/kv-store` já instalado, como exceção delimitada à persistência Drizzle para esta configuração key/value; domínio e controle de sessão conservam Drizzle. Tabela interna da biblioteca: `storage(key TEXT PRIMARY KEY NOT NULL,value TEXT)`. Uma chave `appearance` guarda JSON `{version:1,skin:"holo"|"cockpit"|"neo",mode:"system"|"light"|"dark"}`; validar tipos, versão e somente esses campos. Versão do envelope é distinta do `PRAGMA user_version` da biblioteca.

Ausência da chave usa Holograma/seguir sistema sem gravar implicitamente. Preferência pertence ao aparelho: reinício, logout e troca de conta preservam; outro aparelho é independente. Reinstalação usa padrão, mantendo bancos SQLite fora de backup/transferência nas regras Android atuais. Auditar as regras empacotadas; iOS tem aceite posterior próprio.

Leitura indisponível/ilegível/versão desconhecida preserva valor/arquivo, aplica padrão em memória e oferece aviso/nova tentativa explícita; edição da preferência fica bloqueada até leitura válida. Não apagar/resetar nem sobrescrever valor desconhecido. Falha de gravação mantém escolha confirmada; mudança só é aplicada após sucesso da gravação, e nova tentativa explícita preserva a intenção. Nenhum erro desse armazenamento muda sessão, hábitos, XP, filas ou compatibilidade. Sem migração Flyway ou campo de perfil/feed: representação exclusivamente local gerenciada pela biblioteca. [Contrato e testes previstos](../.scratch/interface-m1/preferencias.md).

## Fronteira de armazenamento web — Q69, 21/10/2026

Pedro aprovou controle de instalação e dados de domínio no mesmo banco IndexedDB por instalação web, obrigatoriamente particionados e filtrados por conta. Aparência permanece em banco separado/versionado conforme Q58. Essa fronteira permite validar proprietário/conta/geração na mesma transação do comando; não transfere o desenho físico SQLite de um banco por conta para o navegador. [ADR-021](../docs/adr/0021-fronteira-de-sessao-e-armazenamento-web.md).

Não define ainda nomes de stores/campos/índices ou migrations de produto. O inventário lógico da baseline permanece referência; as tabelas reduzidas da prova não são schema funcional aprovado. Falha estrutural do banco pode bloquear todas as contas locais, preservando dados; problema recuperável restrito a uma conta deve bloquear só o seu escopo. Credenciais web continuam fora desse banco conforme Q68; referências públicas não concedem autorização. Contratos detalhados e provas continuam na tarefa02.

## Representação web especificada em02a — 22/10/2026

Q75=A confirmou o entendimento e autorizou especificar02a. Esta seção especifica a representação para as provas02b. V6 (`api/src/main/resources/db/migration/V6__opaque_web_contexts.sql`) aplica as duas tabelas privadas e a função restrita de autorização web. O IndexedDB abaixo ainda não foi aplicado ao produto. Complementa a fronteira Q69, sem alterar tabelas nativas. Contrato executável: [PWA M1](../contracts/pwa-m1/README.md), com OpenAPI, schemas e cenários negativos. Aplicação física exige nova Flyway e atualização desta seção no mesmo commit do schema; V6 é usada pelos adapters de sessão web e pelos ensaios reais do recorte09.

### Postgres — somente Identity, antes de autenticar domínio

| Representação especificada | Campos/tipos |
|---|---|
| `identity_web_installations` | `installation_id uuid PK`, `created_at timestamptz NOT NULL`; lock de reserva/limite por instalação. Identidade pública não autoriza consultar/fechar contexto |
| `identity_web_contexts` | `context_id uuid PK`, `installation_id uuid FK NOT NULL`, `attempt_id uuid NOT NULL`, `expected_account_id uuid NULL`, `user_id uuid NULL`, `state text NOT NULL` (`reserved/authenticated/closed/expired`), `close_secret_hash bytea NULL` (preenchido uma única vez no prepare; limpo após vencer close), `auth_secret_hash bytea NULL`, `ticket_issued_at`, `reservation_expires_at`, `close_expires_at` (timestamptz NOT NULL), `authenticated_at`, `last_seen_at`, `absolute_expires_at`, `closed_at` (timestamptz NULL), `owner_epoch bigint NOT NULL DEFAULT0`, `owner_tab_id uuid NULL`, `close_reason text NULL` (`logout/recovery/reset/expiry/deletion`; `deletion` desde a V32) |

Constraints: UNIQUE(installation_id,attempt_id); hashes únicos quando não nulos, SHA-256 com32bytes; epoch entre0 e9223372036854775807. FKs de user/expectedAccount para users; account pode ser nulo em reserva, mas não após autenticar. `reserved` não tem auth hash/tempos de autenticação; `authenticated` exige user/auth hash/tempos/tab/época positiva. Transição terminal retém vínculo/hashes até close_expires_at; depois, limpar hashes e manter IDs/vínculo/estado/prazos mínimos sem expurgo automático no M1, para recuperação de journal antigo. Reserva nunca autenticada mantém prova mínima de expired_unbound, sem conta inventada. Exclusão de conta futura abrange registros vinculados. Expiração sem autenticação não inventa conta; close de reserva pode ser closed com user nulo. `authenticated_at <= last_seen_at < absolute_expires_at` enquanto válido, absoluto=authenticated_at+90dias e anterior a close_expires_at. Ticket5min, reserva10min e close91dias desde emissão; checar com relógio servidor. Ler vencimento efetivo mesmo se o job de limpeza ainda não atualizou state.

Índices: UNIQUE(installation_id,attempt_id), UNIQUE(close_secret_hash) e UNIQUE(auth_secret_hash), parciais não nulos; (installation_id,state), (user_id,state), (reservation_expires_at) e (close_expires_at) para batches de manutenção. Challenge toma lock de installation, conta contextos remotos não terminais e insere a reserva sem segredos apenas se abaixo de quatro; prepare só atualiza a reserva existente, nunca cria por referência desconhecida; reserva vencida nunca autenticada pode ser classificada terminal na mesma transação. Journal local tem sua própria contagem conservadora e não é apagado por isso.

Essas tabelas **não entram no feed/snapshot/perfil público**. Somente role Identity acessa hashes/registros pré-autenticados; `ritmo_domain` não ganha SELECT nessas tabelas. Queries de contexto vinculado incluem user_id derivado da credencial; referências públicas não escolhem usuário. Queries pré-auth usam contexto+capacidade ou prova da conta, sem endpoint de enumeração de contas por instalação.

Para comando web e barreira remota, contrato exige lock/autorização no **mesmo commit Postgres do domínio**, inclusive conexão. A implementação02b deve oferecer autorização pelo módulo Identity sem abrir seus repositórios: operação restrita `identity_authorize_web_context(context_id,auth_hash,expected_user_id,owner_epoch,owner_tab_id)`, com retorno apenas de user_id/erro tipado, nunca hashes. Pode ser função SQL com SECURITY DEFINER, search_path fixo e nomes qualificados, EXECUTE revogado de PUBLIC e concedido somente ao papel necessário; não conceder leitura direta ao domínio. Lock de usuário antes de contexto e revalidação de estado/prazo/posse sob lock são obrigatórios. Chamada do filtro em outra conexão seguida de commit de domínio **não cumpre** o contrato. Grants/RLS e isolamento A/B precisam de teste na migration de implementação.

Login/register/reset/close devem respeitar a mesma ordem de locks aplicável. Comparação de senha precisa do hash atual sob proteção do usuário; senha verificada antes de um reset não pode vincular contexto depois dele. Reset já trava users no código atual; acrescentar contextos web à revogação atômica sem alterar os prazos nativos. Recuperação de desastre/quarentena deve invalidar também contextos web antes da liberação, conforme spec/13 §19.

### IndexedDB principal — `ritmo-main`, versão1

Banco por instalação/contêiner, sem nome derivado de conta/segredo. Não converter fixtures de `ritmo-synthetic-probe` em usuário real. Valores JSON estruturados, não JSON strings como conveniência do SQLite. Tipos/required/additionalProperties dos registros: [local.schema.json](../contracts/pwa-m1/local.schema.json). Entidades, envelope Operation, recibos e revisões mantêm schema m1.1; números de sequência continuam inteiros seguros, revisão/época decimal não passam por Number.

| Store / chave primária | Campos e índices |
|---|---|
| `installation_control` / `singleton=1` | `installation_id`, `schema_version=1`, `session_state`, `session_generation`, `selected_account_id`, `selected_context_id`, `owner_tab_id`, `owner_epoch`. Controle global não é autoridade de outra conta. active exige seleção válida; locked/logging_out têm seleção nula |
| `auth_journal` / `attempt_id` | `context_id` inicialmente nulo, `installation_id`, `expected_account_id`, `account_id`, `session_generation`, `owner_epoch`, `owner_tab_id`, `prepare_dispatched`, `phase`, `reservation_expires_at`, `close_cookie_expires_at`, `terminal_proof`. Índices únicos context_id quando presente e índice phase. Sem segredo/ticket/senha/hash de login |
| `build_compatibility` / `[build_id,protocol_version,schema_version]` | `state unknown/compatible/upgrade_required`, `checked_at`. Build novo não libera flag de outro build em execução |
| `account_storage` / `account_id` | `state ready/blocked`. Não copiar singleton=1 do banco nativo por conta. Conta bloqueada preservada não pode ser lida por outra conta |
| `canonical_entities` / `[account_id,kind,entity_key]` | `revision`, `payload Entity`; índice account_id. kind/chave/revisão precisam corresponder ao payload; entidade profile deve ser da conta da chave |
| `sync_mutations` / `[account_id,operation_id]` | `device_id`, `client_sequence`, `envelope Operation`, `dependencies`, `status`, `attempts`, `next_attempt_at`, `error`, `result`. Índice único `[account_id,device_id,client_sequence]`, índice `[account_id,status,client_sequence]`. Status e recuperação da baseline nativa preservados |
| `sync_state` / `account_id` | `cursor`, `next_sequence`, `onboarding_step`, `snapshot_id`, `snapshot_revision`, `snapshot_cursor`, `snapshot_expires_at`. Próxima seq nunca reservada fora do commit da intenção |
| `snapshot_staging` / `[account_id,snapshot_id,kind,entity_key]` | `revision`, `payload Entity`; índice `[account_id,snapshot_id]`. Não muda a base atual antes do swap completo/classificado em H |
| `projected_views` / `[account_id,kind,entity_key]` | `payload`: hábito `{habitId,title,done}` ou XP `{totalXp}`, derivados da função project existente. Índice account_id. Não é fonte de XP definitivo |

IndexedDB não oferece FK SQL: repositório deve conferir conta/controle e integridade das referências na mesma transação. Não usar consulta global toArray() de domínio, nem liveQuery sem filtro/guarda. Resultado de tipo/chave divergente é falha preservada, não descarte silencioso. Conta inferida exclusivamente da sessão local ativa; conta enviada por componente não autoriza acesso.

Journal: `challenging/preparing/reserved/active/close_pending/recovery_required/terminal`. Só terminal com prova válida deixa de contar nas quatro vagas. `not_dispatched` exige prepare_dispatched=false; depois de marcado true, rede incerta não volta a false. `expired_unbound` exige prova do servidor de que nunca houve autenticação. Prova closed_unbound também pode encerrar reserva nunca autenticada. Prova terminal de contexto vinculado (closed/expired/recovered) exige capacidade ou autenticação da conta original;404 sozinho não basta. Seleção ativa aponta para contexto vinculado à mesma instalação/conta; demais contextos preservam suas pendências. Não gravar texto de formulário como intenção.

Transações de comando/ack/pull/swap incluem installation_control, compatibilidade do build e stores de conta afetadas. Toda mutação revalida dono/época, sessão/geração e versão dentro da transação. Não usar consulta feita antes do commit como guarda. Auth_journal não consome sequência de domínio. Recuperação/correção preserva envelopes enviados; nenhuma falha ou troca de conta reescreve intenção para obter outra identidade.

### IndexedDB visual — `ritmo-appearance`, versão1

Store `preferences`, chave `appearance`; valor `{version:1,skin:holo|cockpit|neo,mode:system|light|dark}`. Sem conta ou segredo, sem sincronização. Mesma política Q58: leitura falha preserva/pausa seletores e usa padrão Holograma+sistema; gravação só publica após commit. Banco separado não participa do fence transacional do principal: após crash, gravação já iniciada pode confirmar/abortar, e retomada relê resultado real. Não bloquear hábitos para impor transação entre bancos.

### Migração e compatibilidade

Produto inicia bancos V1 próprios; prova usa outro nome. Evolução física exige versão IndexedDB nova, adaptação atômica e ensaio de abort/retomada. versionchange fecha handles sem aguardar o gate global; migrador não apaga dados para resolver blocked. Versão desconhecida preserva e bloqueia o escopo, incluindo controle ilegível. Nenhum adapter/schema foi aplicado em02a;02b deve implementar e verificar os comportamentos/índices acima com migrations/grants reais no mesmo recorte correspondente.

22/10/2026 — Aplicação do servidor no recorte09: V6 concretiza instalações/contextos e `identity_authorize_web_context(uuid,bytea,uuid,bigint,uuid,boolean)`. A função SECURITY DEFINER tem search_path fixo em pg_catalog, nomes qualificados, EXECUTE revogado de PUBLIC e concedido só a ritmo_domain. Retém locks de usuário/contexto até o commit do comando; primeira chamada valida, segunda renova após a quota. Policy exclusiva do dono da migration permite FORCE RLS sem SUPERUSER/BYPASSRLS, sem SELECT adicional ao runtime. Cadastro trava a reserva antes de inserir a conta nova; login/autorizações de conta existente travam usuário antes do contexto. Limpeza em lotes de500 não elimina registros mínimos. O [relatório09](../docs/analises/2026-10-22-prova-sessao-web.md) delimita evidência/pendências; IndexedDB continua no recorte10.

23/10/2026 — O recorte10 aplica o adapter assíncrono V1 em `web/src/local`, com os nove stores principais e preferências em outro banco, sem migrar a prova01 ou adicionar SQL/Flyway. Validação preserva registros ilegíveis e confere chave/kind/revisão/partição; transporte tolera metadados opcionais e persiste somente os campos conhecidos em V1. `Mutation.result` e evidências de identidade aceitam os recibos de rejeição já existentes, corrigindo o schema local; envelopes e semântica m1.1 não mudam. Posse/conta/geração/build são revalidados no commit; swap inclui a classificação de todas as intenções vigentes em H. [Provas e limites](../docs/analises/2026-10-23-prova-coordenacao-web.md). Adapter técnico não aceita jornada de produto ou Safari.


## 13. Incrementos da Fase 1 após o M1 — decisões de 15/11/2026

Origem: rodadas de decisão G1–G96 aprovadas por Pedro em 15/11/2026, registradas como Q81–Q176 na [entrevista](../.scratch/fundacao/entrevista.md). Esta seção fixa o modelo dos incrementos da Fase 1 posteriores ao M1; não autoriza criá-los antes da fatia correspondente (CLAUDE.md §1). Valem as convenções de §1 e §12.1: `user_id` em toda tabela de domínio, `ENABLE ROW LEVEL SECURITY` + `FORCE` com policies `USING`/`WITH CHECK` sobre `app.user_id`, FKs compostas com `user_id`, enums em `text` com `check`, `revision` atribuída na aceitação e tombstone por `deleted_at` somente em entidades mutáveis (§12.1; fatos e transições seguem retenção própria). Contrato de sync correspondente: [spec/06 §8](06-sincronizacao.md#8-contrato-aditivo-da-fase-1--15112026).

### 13.1 Tarefas

| Tabela | Campos essenciais | Chave e garantia |
|---|---|---|
| `tasks` | `id`, `title`, `notes`, `status` (`todo/doing/done/canceled/skipped`), `priority` (`none/low/medium/high`), `due_date date`, `due_at timestamptz`, `parent_id`, `series_id`, `series_position`, `generated_untouched`, `reminder_enabled`, `completed_at`, `withdrawn_at timestamptz null`, `sort_order`, `created_at`, `updated_at`, `deleted_at`, `revision` | PK `(user_id,id)`. `CHECK (num_nonnulls(due_date,due_at) <= 1)` (Q94); `notes` ≤ 5.000 pontos de código e no máximo 50 subtarefas por pai (Q201 (15/11/2026)); `withdrawn_at` marca a sucessora retirada pelo desfazer (Q195 (15/11/2026)); `due_is_all_day` derivado. `UNIQUE (user_id,series_id,series_position)` sem filtro de exclusão, para posição consumida não ser reaproveitada (Q101). Subtarefa: `parent_id` aponta tarefa sem `parent_id` (um nível), e `CHECK` impede prazo/série em subtarefa (Q108). `created_at`/`completed_at` vêm do cliente; o servidor recusa instantes no futuro (Q96), salvo até 5 min à frente do aceite, gravados como o aceite (Q263) |
| `task_series` | `id`, `rrule`, `anchor_date date`, `until_date date null`, `count int null`, `ended_at timestamptz null`, `end_reason text null` (`split`/`ended`, Q243), campos-modelo `template_title`, `template_notes`, `template_priority`, `template_tag_ids uuid[]`, `template_due_time time null` (hora local do prazo), `template_subtasks jsonb` (lista ordenada de títulos de subtarefas-modelo), `created_at`, `updated_at`, `deleted_at`, `revision` | PK `(user_id,id)`; no máximo um entre `until_date` e `count`. Campos-modelo com os mesmos limites de `tasks` (Q193 (15/11/2026)). COUNT compara com `series_position`, inclusive posições puladas (REQ-TAR-005a). Recorrência sem prazo ancora em hoje, só data (Q105). "Esta e as próximas" encerra a série antiga antes da posição atual e cria nova série a partir da ocorrência, com a regra editada e o COUNT restante (Q103). "Excluir a série" grava `ended_at` e preserva as ocorrências concluídas (Q106) |
| `tags` | `id`, `name`, `color`, `created_at`, `updated_at`, `deleted_at`, `revision` | PK `(user_id,id)`; entidade própria (Q108). `name` com 1–40 caracteres, único entre etiquetas ativas pela normalização `title_key` dos hábitos; `color` = `colorToken` da paleta spec/11 (Q201 (15/11/2026)) |
| `task_tags` | `task_id`, `tag_id` | PK `(user_id,task_id,tag_id)`; FKs compostas. No protocolo é o campo-conjunto `tagIds` da tarefa, LWW do conjunto inteiro (Q108). Exclusão de etiqueta remove suas associações na mesma transação (exclusão vence). No máximo 20 etiquetas por tarefa (Q201 (15/11/2026)) |

Regras de geração (Q102, Q104): concluir uma ocorrência gera a sucessora na mesma transação, com `generated_untouched = true`, herdando título, notas, prioridade, etiquetas, hora do prazo e subtarefas reabertas; mudanças "só esta" não propagam. A herança vem dos campos-modelo de `task_series`: "esta e as próximas" atualiza o modelo; "só esta" altera só a ocorrência (Q193 (15/11/2026)). O ID da sucessora e os das subtarefas copiadas são UUID v7 gerados no cliente e enviados em `task.complete` (`successorTaskId`, IDs das subtarefas); se a posição já foi gerada por outro aparelho, prevalece a sucessora canônica (`reconciled`, spec/06 §8) (Q194 (15/11/2026)). Retirar a sucessora no desfazer grava `withdrawn_at`, sem `deleted_at` nem `sync_deleted_ids`; refazer limpa `withdrawn_at` e restaura a mesma linha, ID e posição, ainda `generated_untouched` (Q195 (15/11/2026)). Sucessora retirada não aparece em listas nem conta como ocorrência aberta. Qualquer mutação do usuário na sucessora limpa a marca definitivamente. Desfazer a conclusão anterior só é aceito se o servidor ainda vê a marca (REQ-TAR-005b). "Pular esta" consome a posição sem XP e gera a próxima (Q106).

XP de tarefa (Q95): `xp_events.source_type = task_completion`, `module = tasks`. Excluir ou cancelar tarefa concluída reverte o XP se dentro de 24 h de `completed_at`; depois disso preserva. `canceled` nunca concede XP. Subtarefas não geram XP.

**Físico aplicado — Flyway V12 (fatia 4, ofensivas).** `tasks.completion_day_key date null` mantém o `dayKey` aceito da conclusão atual, inclusive para subtarefas e `limit_reached`. Repetir uma conclusão conserva o primeiro dia aceito. Reabrir ou cancelar limpa o dia. O backfill usa a concessão original quando `xp_events.anchor_at = tasks.completed_at` e a transição `grant` tem a revisão da tarefa, com junções por usuário. O histórico restante fica com `null`, conforme decisão de 26/11/2026. Em SQLite, `completionDayKey` fica no envelope e na projeção existentes. A V12 também aplica `users.streaks_enabled boolean NOT NULL DEFAULT true` de Q125 com acesso por coluna e RLS existente.

Ocorrência pulada (Q106, Q177 (15/11/2026)): `tasks.status = 'skipped'`, com a posição na série preservada. Não conta como concluída, não aparece em "Concluídas" e não concede XP.

Exclusão da tarefa-pai (Q178 (15/11/2026)): `task.delete` da tarefa-pai exclui as subtarefas em cascata, na mesma transação. A confirmação informa "e N subtarefas" e o desfazer de 5 s restaura a tarefa-pai e todas as subtarefas.

**Físico aplicado — Flyway V7 (fatia 6, issue 01, 15/11/2026).** `V7__tasks_foundation.sql` cria `task_series`, `tasks`, `tags` e `task_tags` sem alterar V1–V6, com `ENABLE`+`FORCE ROW LEVEL SECURITY`, policy `account_isolation` e grants só a `ritmo_domain`. FKs compostas com `user_id` (`tasks.parent_id`, `tasks.series_id`, `task_tags`), todas `ON DELETE CASCADE` a partir de `users`. CHECKs: `title` 1–500 caracteres (edge case 7 de spec/03), `notes` ≤ 5.000, `status`/`priority` como acima, `num_nonnulls(due_date,due_at) <= 1`, `series_id` e `series_position` juntos (posição ≥ 1), subtarefa sem prazo nem série, `UNIQUE (user_id,series_id,series_position)` sem filtro; `task_series` com no máximo um entre `until_date` e `count` (`count` ≥ 1). Garantias entre linhas por trigger (`23514`): subtarefa só de tarefa sem `parent_id` e tarefa com subtarefas não vira subtarefa; no máximo 50 subtarefas ativas por pai; no máximo 20 etiquetas por tarefa. `tags.name_key` guarda a normalização `title_key` dos hábitos calculada pelo servidor, com índice único parcial entre etiquetas ativas (`deleted_at is null`), no mesmo padrão de `habits.title_key`; `tags.color` é o `colorToken` (nulo = sem cor). Índices `tasks (user_id,status,due_at)`, `tasks (user_id,revision)`, `tasks (user_id,parent_id)` e `task_tags (user_id,tag_id)`. Os campos-modelo de `task_series` (Q193) e `tasks.withdrawn_at` (Q195) ficam para V8. V7 também amplia: `xp_events.source_type` `habit_log|task_completion`, `module` `habits|tasks`, valor por origem (`habit_log`: 10/10; `task_completion`: 5, 8 ou 12 com `budget_cost` igual ao valor ou o dobro, REQ-GAM-006); `xp_award_decisions.source_type`; `xp_daily_budgets.module` `habits|tasks` (sem `achievements`, fatia 4); `sync_deleted_ids.entity_kind` `habit|task|tag`. Os recibos aceitos antes de V7 têm a chave `xpBudget:<dia>` reescrita para `xpBudget:<dia>:habits` em `affected_keys`, para o replay continuar devolvendo a projeção do teto. Local: Drizzle `0001_tasks.sql` reconstrói `canonical_entities` (kinds `task`, `taskSeries`, `tag`) e `projected_views` (`task`, `tag`) e reescreve as chaves de `xpBudget` da base e do staging de snapshot; o índice local de busca (Q204) fica para a issue 05.

**Físico aplicado — Flyway V7.1 (fatia 6, issue 03, 16/11/2026).** `V7_1__task_xp_anchor.sql` acrescenta `xp_events.anchor_at timestamptz`: o `completed_at` do cliente na conclusão que gerou a concessão de tarefa, âncora da janela de 24 h (Q96, Q196). Uma reconclusão posterior não move a âncora. `CHECK`: nulo em `habit_log`, obrigatório em `task_completion`. Issue 11 (20/11/2026): o pull envia a coluna como `anchorAt` no `xpGrant` de tarefa (spec/06 §8.2.1), para a projeção offline usar a mesma âncora do servidor; sem migration nova. Numerada 7.1 para manter V8 reservada aos campos-modelo da série (issues 07/08).

**Físico aplicado — Flyway V8 (fatia 6, issue 07, 16/11/2026).** `V8__task_series_template.sql` acrescenta a `task_series` os campos-modelo de Q193: `template_title` (obrigatório, 1–500), `template_notes` (≤ 5.000), `template_priority` (`none/low/medium/high`, default `none`), `template_tag_ids uuid[]` (≤ 20, default vazio), `template_due_time time` (hora local em minutos inteiros; nulo = prazo só com data) e `template_subtasks jsonb` (array de títulos, ≤ 50, default `[]`), e o índice `task_series (user_id,revision)`. Acrescenta também `tasks.withdrawn_at timestamptz` (Q195), usado pela issue 08 (16/11/2026): o desfazer aceito grava o instante na sucessora e nas subtarefas dela; o refazer o limpa. Sem migration nova. O modelo é copiado da ocorrência como ela está quando a série nasce (`task.create` com `series` ou `series.split`): título, notas, prioridade, etiquetas ativas, hora local do prazo no fuso do perfil e títulos das subtarefas ativas, na ordem. `tag.delete` retira a etiqueta dos modelos na mesma transação. Sem tabela nova: RLS, grants e inventário de V7 continuam valendo.

**Físico aplicado — Flyway V9 (fatia 6, issue 11, 20/11/2026).** `V9__task_series_end_reason.sql` acrescenta `task_series.end_reason text null`, `CHECK (end_reason IN ('split','ended'))` e `CHECK (end_reason IS NULL OR ended_at IS NOT NULL)` (Q243 (20/11/2026)). `series.split` grava `split`, também quando a série já estava encerrada por "Não repete" (a ocorrência deixada nela sai pelo split); `series.end` grava `ended`. Séries encerradas antes de V9 ficam com `null`: nenhum dado distingue com segurança um split de um encerramento, e `null` segue o desfazer comum. Q242: sem ocorrência posterior, desfazer a anterior de uma série com `end_reason = 'split'` é recusado com `successor_in_use`. Sem tabela nova: RLS, grants e inventário de V7 continuam valendo.

### 13.2 Hábitos ampliados

| Tabela | Campos essenciais | Chave e garantia |
|---|---|---|
| `habits` (acréscimos) | `type` (`binary/quantitative/negative`), `unit text null` (`char_length <= 20`), `reminder_times text[]` (default `{}`, `cardinality <= 3`), `archived_at timestamptz null` | Título único somente entre ativos não arquivados (Q134). Tipo e unidade fixos após o primeiro registro: mudança recusada (REQ-SYN-017) se já houver registro na aceitação; o app oferece arquivar e criar outro (Q130). Lembretes LWW (Q112). Q248 (21/11/2026): `reminder_times` antecipado para a fatia 8 (Flyway V10, só hábito binário diário), itens `HH:MM` no fuso do perfil (Q250, Q260); os demais acréscimos seguem em Hábitos ampliados |
| `habit_rules` | `id`, `habit_id`, `schedule_kind`, `weekdays`, `times_per_week`, `interval_days`, `target_amount numeric(12,3) null`, `proposed_at` (cliente), `accepted_at` (servidor), `effective_day_key`, `revision` | PK `(user_id,id)`; FK composta para `habits`. Versão de agenda/meta (Q129, ADR-018). `effective_day_key` é calculado pelo servidor na aceitação (próximo dia lógico; transição de agenda semanal na próxima segunda-feira lógica) e é imutável. Regra vigente num dia = versão aceita de maior `effective_day_key` ≤ dia. Uma proposta pendente por hábito: a proposta não enviada fica só na fila local e é substituída pela seguinte. A criação do hábito gera a primeira versão com vigência em `start_day_key`. `interval` conta a partir do `effective_day_key` da regra, fixo no calendário (Q131) |
| `habit_contributions` | `id` (UUID v7 do cliente), `habit_id`, `day_key`, `amount numeric(12,3)` (> 0), `occurred_at`, `reverted_at null`, `revision` | PK `(user_id,id)`; fato append-only cujo único estado mutável é `reverted_at` (Q127). Total do dia = soma das contribuições não revertidas; `done` é derivado da meta vigente no dia. XP ao cruzar a meta; cair abaixo reverte; recruzar restaura (REQ-GAM-003a). Reenvio não soma de novo; reverter retira só a contribuição identificada |
| `habit_streaks` (recorde) | `habit_id`, `longest_streak`, `kept_days`, `revision` | PK `(user_id,habit_id)`; materializado pelo servidor e enviado pelo pull (Q135). Reativar hábito arquivado inicia nova série preservando o recorde (Q134). Ofensiva atual continua local, janela de 400 dias |

A V16 aplica o recorte quantitativo diário. Acrescenta `habits.unit`, permite o tipo `quantitative` com agenda `daily` e cria `habit_rules` e `habit_contributions` com RLS. A primeira regra do quantitativo vigora em `start_day_key`. Hábitos binários legados continuam com a agenda diária implícita. As contribuições referenciam o estado diário canônico pela chave composta da conta, do hábito e do dia. A soma de valores em vigor determina se esse cumprimento está ativo e conserva a identidade usada pela concessão de XP.

A V17 preserva versões aceitas de metas com o mesmo `effective_day_key`, identificadas também pela revisão. A seleção usa a maior data efetiva menor ou igual ao dia de destino e, no empate, a maior revisão. A edição calcula a próxima virada lógica na data da aceitação e, se o hábito ainda não começou, a vigência mínima é `start_day_key`. A migration SQLite 0007 guarda `sync_mutations.rule_dispatched` ao iniciar o primeiro despacho de uma proposta, para conservar suas identidades mesmo se a contagem de tentativas voltar a zero.

A V18 permite a agenda `weekdays` para hábitos binários. `habit_rules.weekdays` guarda de um a sete dias ISO (segunda = 1, domingo = 7) e o contrato exige valores distintos. A regra binária usa `target_amount = null`. Uma agenda binária inicial diária pode ser implícita e `habit_rules` é a fonte das versões vigentes. A mudança de frequência preserva a identidade dos registros e as versões anteriores. Um registro em folga continua sendo um fato binário de atividade, sem concessão de XP diário.

A V19 permite a agenda `interval` para hábitos binários (Q277/Q278). `habit_rules.interval_days` aceita um inteiro entre 2 e 365 quando `schedule_kind = 'interval'`, com `weekdays` e `target_amount` nulos; nas demais agendas é nulo. A regra é ancorada em `effective_day_key` (Q131): um dia é devido quando a distância em dias civis até a vigência é múltipla de N. O registro retroativo em folga conserva a identidade binária do dia de destino e conta para a ofensiva global sem concessão de XP de cumprimento.

A V20 permite a agenda `times_per_week` para hábitos binários (Q286). `habit_rules.times_per_week` aceita um inteiro de 1 a 6 quando `schedule_kind = 'times_per_week'`, com `weekdays`, `interval_days` e `target_amount` nulos; nas demais agendas é nulo. A semana lógica vai de segunda a domingo. Uma regra que entra, sai ou altera a frequência semanal vigora na segunda-feira lógica seguinte ao aceite (Q29); a criação vigora em `start_day_key`, com a primeira semana parcial elegível a XP e fora da avaliação de ofensiva e marcos (Q279). As vagas de XP da semana são as decisões `granted` de `habit_log` entre os dias do hábito na semana, na ordem de aceite (Q280). Uma decisão concedida continua ocupando a vaga depois de desfeita (Q284). O cumprimento extra recebe `xp_award_decisions.outcome = 'limit_reached'` sem `xp_events`, sem nova restrição de domínio. Os marcos semanais usam `source_type = streak_milestone` com os códigos lógicos `weeks_4`, `weeks_13` e `weeks_52`.

A V21 cria `habit_streaks(user_id, habit_id, longest_streak, revision)` com RLS e chave `(user_id, habit_id)`, referenciando `habits`. O servidor recalcula o recorde junto da gamificação, em dias para as agendas diárias, de dias fixos e por intervalo, ou em semanas para `times_per_week`, conforme a agenda vigente (Q295). As proteções ligam as lacunas da série diária. A entidade `habitStreak` segue pelo mesmo canal das conquistas no pull, no push e no snapshot, e não vai para o contrato legado da PWA. No app, a migration SQLite 0008 aceita o novo tipo no cache canônico.

A V22 acrescenta `habits.archived_at` e `habits.series_start_day_key` e restringe o índice de título único a hábitos ativos não arquivados (Q134). `habit.patchMetadata` arquiva com `archivedAt` no instante do cliente. `archivedAt: null` reativa e grava `series_start_day_key` com o dia lógico do aceite (Q301). A reativação recusa `title_unavailable` quando o título final está em uso por outro ativo (Q298). O título novo pode seguir no mesmo patch. Enquanto arquivado, o hábito não tem dia devido a partir do dia lógico do arquivamento: a ofensiva congela e não usa proteção. Depois da reativação, os dias entre o último cumprimento e o início da nova série também não são devidos. A série nova é avaliada à parte, e um marco de ofensiva continua pago uma vez por hábito (Q119). O teto diário não conta hábitos arquivados. O contrato legado da PWA não recebe hábitos arquivados nem reativados.

A V23 acrescenta `habits.reactivated_at` e mantém `archived_at` na reativação (Q304, Q317, Q318). O hábito está arquivado quando `archived_at` não é nulo e é posterior a `reactivated_at`, ou este é nulo; o índice de título único, o teto diário e a projeção `archivedAt` usam essa definição. Os dois instantes vêm do relógio do aparelho e cada um é gravado no mínimo 1 µs depois do que substitui. Um registro é recusado (`day_invalid`) quando ocorreu enquanto o hábito estava arquivado. Depois da reativação, só alcança dias a partir de `series_start_day_key`; até o aceite, um aparelho que reativou offline registra os próprios dias desde a reativação. O registro aceito de um dia anterior à nova série pertence à série antiga e concede o XP correspondente (Q301). Hábitos reativados antes da V23 ficam com `reactivated_at` nulo e seguem o dia lógico da ocorrência (Q309). O contrato não mudou na V23; `previousArchivedAt` entrou com a V24.

Hábito negativo (Q133): o registro do dia tem estado `resisted` (10 XP) ou `relapse`, exclusivos; vale a última ação aceita. Ausência de registro não é nenhum dos dois. Recaída zera a ofensiva sem reverter XP. A identidade lógica continua `(user_id,habit_id,day_key)` de §12.1; a migration do incremento estende a representação de §12.2 sem criar outra identidade de cumprimento.

A V24 (REQ-HAB-012) aceita `type='negative'`, sem unidade e só com `schedule_kind='daily'` (`habits_negative_daily_check`, Q310). `habit_day_states.status` guarda `resisted` ou `relapse` em vigor no dia e fica nulo nos outros tipos; `done` é verdadeiro só com `resisted`. Cada registro aceito permanece em `habit_binary_facts`, cujo `kind` passa a aceitar também `resisted` e `relapse`. Excluir o hábito limpa o `status`. A ofensiva do negativo é derivada dos dias com recaída, do início da série e do arquivamento vigente; não há coluna para o dia sem registro. Uma recaída nunca diminui o recorde materializado nem reverte XP (Q133, Q316). A projeção `habit` nativa de todos os tipos traz `previousArchivedAt` depois da reativação. App e servidor usam a mesma regra: os dias do arquivamento até a nova série não são devidos, e um registro próprio feito offline nesse intervalo, depois de reativar (Q318), pertence à série antiga. Só o último arquivamento é conhecido (Q309): depois de um segundo, os dias da primeira pausa de um negativo aparecem como dias sem recaída. Um cumprimento aceito para um dia já arquivado não concede XP nem reverte o que o dia já tinha recebido.

A V25 (REQ-HAB-007, Q323–Q326) acrescenta `type_corrected_at`, `type_revision` e `type_start_day_key` em `habits`, os três nulos ou os três preenchidos, e `habit_streaks.kept_days`. A correção é recusada (`habit_type_locked`) quando existe qualquer linha do hábito em `habit_day_states`, inclusive a de um registro desfeito (Q324). Aceita, ela troca `type`, `unit` e `schedule_kind`, grava `start_day_key` com o dia lógico da correção no aparelho (nunca antes do início anterior nem depois da aceitação) e `series_start_day_key` com o dia lógico da aceitação, e insere a nova versão em `habit_rules` quando o tipo novo tem meta ou a agenda não é diária. `habit_rules` continua imutável: as versões aceitas antes da correção permanecem gravadas e são ignoradas pela revisão, qualquer que fosse a vigência delas. `kept_days` guarda o recorde em dias alcançado antes da correção (Q325). Ele é o piso do recorde nas agendas contadas em dias e não entra no recorde em semanas; volta a valer se o hábito voltar a uma agenda em dias. Os dias sem recaída até a correção são avaliados antes dela, na mesma transação. Como os dias anteriores deixam de ser devidos, um dia passado em que só este hábito faltava pode virar Dia perfeito, do mesmo modo que na exclusão de um hábito. Um registro do tipo anterior que chega depois é recusado com `habit_type_changed` (Q326); como dois quantitativos só diferem na unidade, um lançamento é atribuído à unidade anterior quando ocorreu antes de `type_corrected_at`.

`times_per_week` (Q132): extras após a cota não geram XP e nunca contam como folga. Fuso (Q137): "Manter" no banner preserva o fuso do perfil e só afeta registros futuros; `effective_day_key` já gravado não muda.

Origem do registro binário (Q259 (21/11/2026), fatia 8): `habit_binary_facts` (§12.2) ganha `source text not null default 'manual'` com `check (source in ('manual','notification'))` em Flyway V11. O comando `habit.mark` aceita `source` opcional (ausente = `manual`). Os valores `assistant_text`/`assistant_voice` de §3 entram na V38 (issue assistente/06, 21/12/2026), que amplia o CHECK para `('manual','notification','assistant_text','assistant_voice')`: o app envia `assistant_voice` quando o texto do pedido veio da voz, mesmo editado, e `assistant_text` nos demais pedidos ao assistente. Só o registro binário leva origem; `habit.recordNegative` continua `manual`, e contribuições não têm a coluna. Nesses casos a origem é lida em `assistant_actions` (`input_mode` e entidade). A ação rápida marca o dia lógico lembrado, dentro da janela retroativa de 7 dias (Q257).

Marca "Manter fuso" (Q179 (15/11/2026)): fica por instalação, no armazenamento local do aparelho, e guarda o fuso recusado. Não é sincronizada nem cria coluna no servidor. O banner volta quando o aparelho mudar para outro fuso diferente do recusado.
Físico (REQ-HAB-011, 16/12/2026): a migration da instalação `0003_timezone_prompt.sql` cria `timezone_prompt` (`singleton = 1`, `kept_timezone text null`). Guarda só o último fuso recusado. A marca é apagada quando o aparelho volta ao fuso do perfil (Q328).

### 13.3 Gamificação

| Tabela | Campos essenciais | Chave e garantia |
|---|---|---|
| `xp_events` (ampliação) | `module` passa a aceitar `habits/tasks/achievements` | Marcos de ofensiva e conquistas usam `achievements` e não consomem teto (Q121); `xp_daily_budgets` continua só para `habits` e `tasks` |
| `streak_protections` | `id`, `day_key`, `created_at`, `released_at null`, `revision` | PK `(user_id,id)`; `UNIQUE (user_id,day_key)` (Q123). Calculada exclusivamente pelo servidor: dois dias protegidos por conta por mês civil do `day_key`, sem acúmulo (REQ-GAM-011). Correção retroativa que elimina toda dependência grava `released_at` e devolve a unidade ao mês original (REQ-GAM-011a). Nunca recebe comando do cliente; o app só projeta proteção provisória offline |
| `user_achievements` | `id`, `code`, `unlocked_at`, `day_key`, `xp_event_id null`, `revision` | PK `(user_id,id)`; `UNIQUE (user_id,code)` (Q124). Concedida pelo servidor após reavaliação, com XP idempotente; nunca revogada. Avaliação local celebra na hora; sem confirmação a conquista fica "pendente" sem XP, somente na projeção local |

Marcos de ofensiva (Q119, Q120): 7/30/100/365 dias por hábito; para `times_per_week`, 4/13/52 semanas com 50/200/500 XP. Pagos uma vez por hábito na vida: `source_type = streak_milestone`, identidade lógica `(user_id,habit_id,marco)`; o mapeamento físico para `source_id` é fixado na migration do incremento, sem permitir segunda concessão após arquivar/reativar. Marcos da ofensiva global são conquistas.

**Físico aplicado — Flyway V13 e Drizzle 0004 (proteções).** `streak_protections` aplica as chaves e a RLS de Q123. O servidor preserva o ID da reserva ao liberar ou reativar o dia e publica cada alteração sob a revisão do envelope. A migration local aceita `streakProtection` em `canonical_entities` e guarda `sync_state.streak_protections_through`, o último dia avaliado no pull completo. O saldo é derivado dos dias ativos do mês.

**Físico aplicado — Flyway V14 e Drizzle 0005 (recompensas).** V14 insere o espelho do catálogo `achievements`, aplica RLS a `user_achievements` e vincula o prêmio a `xp_events` pela conta e pela origem. Marcos usam `source_id` UUIDv3 determinístico por ID do hábito, unidade e limiar, protegido pela unicidade de `xp_events`. Prêmios confirmados são ativos e têm `budget_cost = 0`. O XP permanente é representado pela concessão vinculada à avaliação do servidor. A migration local aceita `achievement` em `canonical_entities` e mantém `local_pending_achievements` por conta e código, como projeção persistente sem XP.

Catálogo inicial (Q122), `code` estável no seed: primeira semana (50); ofensiva global 7/30/100 (50/200/500); 100 hábitos registrados (100); 100 tarefas (100); 500 tarefas (300); dia perfeito (30); 30 dias lógicos com registro explícito (200). Conquista de voz entra na fatia 10. Nível (Q118): nível 1 = 0 XP; `100·n^1,5` arredondado à dezena mais próxima é o XP acumulado para chegar ao nível n; continua derivado em `user_progress`, nunca sincronizado.

Preferências do perfil (Q125): `users.streaks_enabled` (default `true`) e `users.streak_reminder_time` (default nulo = desligado), sincronizadas por patch de perfil.

**Físico aplicado — Flyway V15.** `streak_reminder_time` é `time without time zone` com precisão de minuto e pertence ao perfil da conta. O módulo Identity conserva a RLS e os grants por coluna. O SQLite usa a projeção canônica do perfil. O diário integrado inclui `0003_notifications`, `0004_streak_protections` e `0005_achievement_rewards`. A abertura reconhece a prévia da gamificação que já aplicou `0004` ou `0005` sem `0003` e aplica em uma transação a migration independente de notificações.

Card "Bom te ver de volta" (Q126, Q180 (15/11/2026)): aparece após ≥ 7 dias lógicos sem registro explícito na conta. O critério é derivado dos dados sincronizados, sem campo novo e sem instante de última abertura.

### 13.4 Agenda

Substitui a tabela de `specs/12-agenda.md` §7 como fonte do schema (Q143). Todas com `user_id`, RLS e FKs compostas. Tokens e segredos nunca vão ao app, ao feed ou a snapshots.

| Tabela | Campos essenciais | Chave e garantia |
|---|---|---|
| `calendar_accounts` | `id`, `provider` (`google`), `external_account_id`, `refresh_token_ciphertext bytea`, `scopes text[]`, `status` (`active/disconnected/error`), `sync_token`, `created_at`, `updated_at`, `deleted_at` | PK `(user_id,id)`; `UNIQUE (user_id,provider,external_account_id)`. Refresh token em AES-256-GCM com chave `RITMO_CALENDAR_TOKEN_KEY` e prefixo de key id para rotação preguiçosa (Q142). Privada do servidor: nunca entra no pull |
| `calendars` | `id`, `account_id`, `external_id`, `name`, `color`, `is_primary`, `is_selected`, `watch_channel_id`, `watch_resource_id`, `watch_channel_token_hash bytea`, `watch_expires_at`, `revision` | PK `(user_id,id)`; `UNIQUE (user_id,account_id,external_id)`. Ao conectar, só o primário fica selecionado (Q138). `is_selected` muda pelo comando `calendar.select`, LWW. Canal `watch` do Google por calendário selecionado, com segredo guardado só como hash e validado contra `X-Goog-Channel-Token` (Q141); os campos `watch_*` são privados do servidor e nunca entram no pull |
| `calendar_events` | `id`, `calendar_id`, `external_id`, `title`, `description`, `location`, `starts_at`, `ends_at`, `is_all_day`, `timezone`, `status` (`confirmed/tentative/cancelled`), `recurring_event_id`, `origin` (`google/local`), `sync_status` (`pending/failed` null, Q192), `revision` | PK `(user_id,id)`; `UNIQUE (user_id,calendar_id,external_id)`. Cache do Google, não fonte da verdade (REQ-AGD-017). Pull só na janela −30/+90 dias; no SQLite é cache somente leitura (Q143). "Hoje" e horários de eventos usam o fuso do aparelho (Q144) |

Fluxo de conexão (Q140): `state` assinado e vinculado à sessão; não exige tabela própria. Exclusão de conta revoga o token Google (Q169).

Criação de evento pelo assistente (Q192 (15/11/2026)): `calendar_events` ganha `origin` (`google/local`, default `google`) e `sync_status` (`pending/failed`, nulo para `origin = google`). A tool `create_event` gera, após confirmação, um evento local com `origin = local` e `sync_status = pending`, enviado pelo comando de sync `event.create`. O escopo de escrita é pedido na primeira confirmação. Recusa do escopo ou falha no Google marca `sync_status = failed`, com as ações "conceder acesso" e "tentar de novo". O cache somente leitura (REQ-AGD-017a) aceita `origin = local` só nesses dois estados; após a criação no Google, o evento passa a ser a linha do cache com `origin = google`.

**Aplicado na issue 04 do assistente (21/12/2026), sem coluna nova em `calendar_events`.** O `id` vem do cliente (UUID v7) e o `external_id` é gravado no push como o mesmo UUID em hexadecimal minúsculo, sem hífens, que o Google aceita como id definido pelo cliente. A linha nasce `origin = local` com `sync_status` `pending`, ou `failed` quando a conexão não tem o escopo de escrita ou está `disconnected`. Criada no Google, passa a `origin = google` com `sync_status` nulo. A carga completa (410) não remove linha local. Desconectar a conta remove os eventos do Google e mantém os locais não enviados como `failed`; uma nova tentativa os leva ao calendário primário da conexão atual. Também sem conexão, um evento não enviado sai do servidor 60 dias depois de terminar. No aparelho não há tabela nem migration nova: o evento que ainda está na fila é lido de `sync_mutations` e mostrado junto do cache.

Estado da conexão Google (Q181 (15/11/2026)): kind de pull `calendarAccount`, sem segredos, com `id`, `provider`, `status`, e-mail exibido e `scopes`. Tokens, `sync_token` e dados do canal de watch continuam fora do pull.

**Físico aplicado — Flyway V26 (Agenda issue 01, 16/12/2026).** `calendar_accounts` ganha `revision bigint` para entrar no feed. `external_account_id` é o id do calendário primário, que é o e-mail da conta Google e o "e-mail exibido" do pull, legível só com `calendar.readonly`. As unicidades valem para a conexão viva: índices únicos parciais `(user_id,provider,external_account_id)` e `(user_id)` (uma conta Google por conta, Q335), ambos `WHERE deleted_at IS NULL`. Desconectar preenche `deleted_at` e apaga, na mesma linha, `refresh_token_ciphertext`, `sync_token` e os dados do canal (CHECK); por isso o token é anulável, obrigatório só na conexão viva. Reconectar cria uma linha nova (Q334). O kind `calendarAccount` usa a chave `calendarAccountId`. `calendars` e `calendar_events` entram nas migrations das issues 02 e 03. SQLite `0009_calendar_account` aceita o kind no cache.

**Físico aplicado — Flyway V27 (Agenda issue 02, 16/12/2026).** `calendars` ganha `deleted_at`, como as demais entidades mutáveis sincronizadas: calendário removido no Google ou pela desconexão chega aos aparelhos como a mesma projeção com `deletedAt`. A unicidade `(user_id,account_id,external_id)` vale para a linha viva (índice parcial); um calendário que volta ao Google é linha nova. `name` tem até 200 caracteres (`summaryOverride` ou `summary`, senão o id). `color` guarda a cor do Google (`#rrggbb` ou nula) só como informação: o app pinta os calendários selecionados com a paleta (Q337). Kind `calendar` com chave `calendarId`; comando `calendar.select` (`calendarId`, `selected`). SQLite `0010_calendars` aceita o kind.

**Físico aplicado — Flyway V28 (Agenda issue 03, 16/12/2026).** O `syncToken` do Google pertence à lista de eventos de cada calendário, então `calendars` ganha `sync_token` (privado do servidor, nunca no pull); `calendar_accounts.sync_token` fica sem uso. Só calendários selecionados são sincronizados; desmarcar guarda os eventos (o app os esconde) e o token, para retomar incrementalmente. `calendar_events` segue §13.4 com estes acréscimos: `cancelled_at` (momento em que o servidor viu o cancelamento, para o "riscado por 24h" de spec/12 §8.3, com CHECK `status='cancelled'` ⇔ `cancelled_at` preenchido), `deleted_at` (remoção sem conteúdo: título, descrição e local são apagados, CHECK) e `revision` anulável: nula enquanto o evento nunca entrou no feed, porque está além de +90 dias ou terminou antes de −30. Evento que já entrou no feed publica toda mudança; o ciclo de atualização publica os que passam a caber na janela. Evento de dia inteiro guarda as datas civis como meias-noites UTC (fim exclusivo, `timezone` nulo); evento sem fim tem `ends_at` nulo (o app estima 1 h, §8.12). A unicidade `(user_id,calendar_id,external_id)` vale para a linha viva. O cache do servidor descarta eventos terminados há 60 dias e remoções após os 90 dias de retenção do feed (`DELETE` concedido a `ritmo_domain`). Kind `calendarEvent` com chave `calendarEventId`; o pull não leva ids do Google nem `recurring_event_id`. SQLite `0011_calendar_events` aceita o kind.

**Físico aplicado — Flyway V29 (Agenda issue 08, 16/12/2026).** O Google observa os eventos de um calendário por canal (`events.watch`), então o canal sai de `calendar_accounts` e vai para `calendars`, um por calendário selecionado (decisão de Pedro, 16/12/2026). `calendar_accounts` perde `watch_channel_id`, `watch_channel_token_hash` e `watch_expires_at`. O CHECK da conexão removida passa a cobrir só `refresh_token_ciphertext` e `sync_token`. `calendars` ganha:

- `watch_channel_id`: 43 caracteres base64url, com o id da conta e 16 bytes aleatórios; índice único parcial `(user_id,watch_channel_id)`;
- `watch_resource_id`: o id que o Google devolve e pede, com o id do canal, para fechar o canal;
- `watch_channel_token_hash`: SHA-256 do segredo de 32 bytes;
- `watch_expires_at`.

Os quatro campos ficam todos preenchidos ou todos nulos (CHECK). Calendário removido não guarda canal (CHECK). Nada disso entra no pull nem em snapshot.

**Físico aplicado — Flyway V30 (auditoria de 18/12/2026).** Índice parcial `calendar_events(user_id,external_id) WHERE deleted_at IS NULL`, para as buscas do ciclo de atualização que procuram o mesmo evento em outro calendário da conta (evento movido, cópia cancelada). Sem coluna nova nem mudança de contrato.

**Físico aplicado — Flyway V31 (G265/Q345, 19/12/2026).** `sync_snapshots.variant text` anulável, com CHECK `^p?r?a?w?$`: as streams da cópia (proteções, recompensas, Agenda, forma legada da PWA). Uma cópia só é reusada para o mesmo pedido de streams; linhas anteriores, sem variante, nunca são reusadas e expiram como antes. Regra de reuso e limite: spec/13, parágrafo do snapshot completo.

### 13.5 Assistente

| Tabela | Campos essenciais | Chave e garantia |
|---|---|---|
| `assistant_actions` | campos de §6 sem `before_snapshot`, mais `provider` (configuração efetiva, Q158) | PK `(user_id,id)`. Gravada pelo servidor no `/interpret`; o desfecho chega por `assistantAction.report` (Q155). Trilha privada: **nunca** entra no pull nem em snapshot. `status` mantém os valores de §6 |
| `ai_usage_quota` | `period_day_key`, `requests_count`, `tokens_total` | PK `(user_id,period_day_key)`. 50 requisições/dia com o provedor do servidor (Q156); com chave própria não conta para esse limite, mas o rate limit de abuso Bucket4j continua (Q161). Privada do servidor |
| `ai_provider_credentials` | `provider` (`openrouter/openai/anthropic/deepseek`), `model`, `key_ciphertext bytea`, `key_last4`, `created_at`, `updated_at` | PK `user_id`: uma configuração própria por conta (Q160). Chave enviada uma vez ao backend, cifrada em AES-GCM no padrão de Q142, nunca volta ao app (só os últimos 4). Sem linha, vale o provedor padrão do servidor. Exclusão de conta apaga a chave imediatamente (Q169). Privada do servidor: nunca entra no pull, feed, snapshot ou exportação |

Consentimento (Q157, Q164): `users.ai_consent_at`; o consentimento mostra o provedor efetivo e é refeito ao trocar de provedor.

Provedor consentido (Q184 (15/11/2026)): `users.ai_consent_provider text null`, gravado junto de `ai_consent_at`. Trocar o provedor efetivo zera os dois campos, o que exige novo consentimento. Registro e revogação seguem `PUT /api/v1/me/consents` (Q185, spec/06 §8).

Revogação pendente no app (Q185, 20/12/2026): a migration da conta `0013_assistant_consent.sql` cria `assistant_consent_revocation` (`account_id` PK → `account_storage`, `revoked_at text not null`). A linha existe só enquanto a revogação feita no aparelho ainda não foi confirmada por `PUT /api/v1/me/consents`. Com ela, o app trata o consentimento como desligado, mesmo offline. A linha sai quando o servidor confirma ou quando há novo consentimento. Não é sincronizada nem cria coluna no servidor.

Aviso da voz online no app (Q187, 21/12/2026): a migration da conta `0014_voice_online_notice.sql` cria `voice_online_notice` (`account_id` PK → `account_storage`, `accepted_at text not null`). A linha registra que esta conta já leu, neste aparelho, que a voz vai para o Google quando não há modelo pt-BR instalado. Nada do que foi dito fica gravado. Não é sincronizada nem cria coluna no servidor.

Dia de referência da cota (Q182 (15/11/2026)): `ai_usage_quota.period_day_key` usa o dia lógico do perfil (fuso e início de dia de `users`), não o dia UTC.

**Físico aplicado — Flyway V34 (issue assistente/02, 20/12/2026).**

- `users.ai_consent_at timestamptz null` e `users.ai_consent_provider text null`, com CHECK de par (os dois nulos ou os dois preenchidos) e CHECK do id `^[a-z][a-z0-9_-]{0,39}$`; SELECT/UPDATE dessas colunas para `ritmo_domain`. O `AccountProfile` nativo os expõe como `aiConsentAt`/`aiConsentProvider`; a sessão, o snapshot e o pull web não. Mudança de consentimento publica o perfil sozinho num envelope do servidor, entregue só ao pull nativo. Provedor efetivo diferente do gravado (Q184): a primeira leitura de `/ai/status` ou `/ai/interpret` que perceber a troca zera os dois campos e publica o perfil.
- `assistant_actions` com as colunas de §6 (sem `before_snapshot`), PK `(user_id,id)`, CHECKs de `input_mode`, `status`, `entity_type` (`task`/`habit`/`habitContribution`, em par com `entity_id`), `tool_name` `^[A-Za-z0-9_.-]{1,64}$`, `transcript` de 1 a 2.000 caracteres, `tap_to_saved_ms` de 0 a 3.600.000; índice parcial `(user_id,created_at)` das linhas que ainda têm texto ou argumentos.
- `ai_usage_quota(user_id, period_day_key date, requests_count, tokens_total, updated_at)`, PK `(user_id,period_day_key)`. O pedido é reservado antes de chamar o modelo; falha do modelo conta. Tokens somados depois.
- `ai_interpret_requests(user_id, id, payload_hash bytea(32), response jsonb, created_at)`, PK `(user_id,id)`: a `Idempotency-Key` do `/interpret` (spec/13 §24). Mesma chave e mesmo corpo devolvem a resposta guardada, sem modelo e sem cota; corpo diferente é `409 idempotency_key_conflict`. Erros não são guardados. Sai após 90 dias.
- As três tabelas com RLS/FORCE (`account_isolation` sobre `app.user_id`), `REVOKE ALL FROM PUBLIC` e SELECT/INSERT/UPDATE/DELETE para `ritmo_domain`. Nenhuma entra no pull, feed, snapshot ou exportação.
- Flyway V37 (issue 04 do assistente, 21/12/2026): o CHECK de `entity_type` passa a aceitar também `calendarEvent`, para o relatório de `create_event`.
- Retenção (G280): a rotina diária de retenção, por conta e em lotes de `ritmo.sync-retention.batch-records`, anula `transcript` e `tool_args` com mais de 90 dias e apaga `ai_interpret_requests` da mesma idade. `ai_provider_credentials` não tem prazo: sai quando a pessoa remove a chave ou exclui a conta.

**Físico aplicado — Flyway V35 (issue assistente/08, 21/12/2026).** `users.ai_consent_fallback text null`: o provedor reserva mostrado no consentimento (REQ-IA-023), com CHECK do id e CHECK de que só existe junto de `ai_consent_provider`; SELECT/UPDATE para `ritmo_domain`. É gravado e apagado com o consentimento, e zerado na exclusão da conta. Privado do servidor: não entra no `AccountProfile`. O consentimento vale enquanto todo provedor efetivo estiver entre os dois gravados.

**Físico aplicado — Flyway V36 (issue assistente/05, 21/12/2026).** `V36__assistant_own_key.sql` cria `ai_provider_credentials` com os campos da tabela acima e PK `user_id`: uma chave por conta, e salvar outra substitui a anterior. CHECKs do provedor, do modelo e dos 4 últimos caracteres. RLS/FORCE (`account_isolation` sobre `app.user_id`), `REVOKE ALL FROM PUBLIC` e SELECT/INSERT/UPDATE/DELETE para `ritmo_domain`. `key_ciphertext` traz o key id, e o id da conta é dado associado: o valor copiado para outra conta não abre. A exclusão da conta apaga a linha logo após a confirmação; o expurgo diário cobre uma falha nesse passo. A tabela não entra no pull, feed, snapshot ou exportação.

Chave de cifragem da BYOK (Q183 (15/11/2026)): chave própria `RITMO_AI_CREDENTIAL_KEY`, em AES-GCM com prefixo de key id no padrão de Q142. Não reutiliza `RITMO_CALENDAR_TOKEN_KEY`.

### 13.6 Perfil e briefing

`users` ganha `streak_reminder_time time null` (Q125), `briefing_layout jsonb` (lista ordenada `{card, hidden}`, LWW, card novo entra no fim visível, Q146) e `briefing_time time null` (default `07:00`, nulo = desligado; ligado por padrão quando a permissão já existe, Q148). `streaks_enabled`, `ai_consent_at` e `ai_consent_provider` (Q184) passam a constar em §12.2. Todos com default, conforme REQ-SYN-014, e expostos no perfil público do pull, exceto credenciais. O texto da manchete matinal é calculado no aparelho a cada abertura/sync e não é persistido no servidor. A V33 (20/12/2026, Q361–Q364) cria `briefing_layout jsonb null` (check: nulo ou array; nulo = ordem automática) e `briefing_time time null default '07:00'` (precisão de minuto; nulo = desligado), com SELECT/UPDATE para `ritmo_domain`. O `AccountProfile` do primeiro marco os expõe como `briefingLayout` e `briefingTime`; a sessão e o sync web não os expõem. A exclusão de conta zera os dois.

### 13.7 Representações somente locais (cliente)

Não sincronizadas, sem tabela no Postgres; seguem as regras de migration local de spec/06 §5:

- **Mapa de notificações agendadas** por instalação: identificador do agendamento do sistema ↔ entidade de origem (hábito/tarefa/briefing/ofensiva) e horário previsto. Serve para cancelar/reagendar sem duplicar e para o orçamento de 64 agendamentos (até 40 para hábitos e 24 mais a sobra de hábitos para tarefas, Q276). A migration local `0003_notifications.sql` guarda `notification_schedule` com chave `(account_id, notification_id)`, `notification_payload` para o item planejado e `profile_timezone` usado no conteúdo. A projeção permite reconstruir o mapa. Q256: logout e troca de conta cancelam as notificações da conta e ignoram ações antigas de outra conta.
- **Deduplicação do lembrete de ofensiva**: a chave `streak:<dia lógico>` usa o mesmo mapa local por conta. As entradas recentes que já chegaram ao horário programado continuam no mapa para evitar outro aviso do mesmo dia após reabrir ou trocar o horário. A reconciliação descarta entradas anteriores aos dois dias lógicos anteriores quando volta a atualizar o agendamento.
- **Permissão e aviso de negação**: a migration da instalação `0002_notification_permission.sql` guarda `notification_permission` com `prompt_handled` e `denied_notice_shown`. A confirmação do pedido registra a tentativa antes do diálogo do sistema. O aviso aparece uma vez por instalação (Q115/Q191/Q255). O item permanente fica em Ajustes.
- **Conquistas pendentes**: celebração local sem XP até a confirmação do servidor (Q124), na projeção, não na base canônica.
- **Proteções provisórias**: projeção offline até o pull de `streakProtection` (Q123).
- **Índice local de busca de tarefas** (Q204 (15/11/2026)): tabela local com o texto normalizado (sem acento, minúsculas, emoji preservado) de título, notas e etiquetas de todas as tarefas não excluídas, inclusive concluídas, canceladas, puladas e subtarefas (exibidas com o pai). Usa FTS5 se o `expo-sqlite` empacotado suportar; senão tabela normalizada com consulta por prefixo. Reconstruível a partir da projeção; migration Drizzle própria. Implementado na migration Drizzle `0002_task_search.sql` (issue 05 da fatia 6): `task_search_documents` (`doc_id`, `account_id`, `task_id`, `owner_id` = pai da subtarefa ou a própria tarefa, `source` JSON com o que a linha exibe, `text` normalizado; `UNIQUE (account_id, task_id)`) e a tabela virtual FTS5 `task_search` de conteúdo externo com tokenizer `trigram` (busca por substring), mantida por gatilhos. O `expo-sqlite` 57 compila com `SQLITE_ENABLE_FTS5`. Consultas com menos de 3 pontos de código usam `LIKE` sobre o mesmo texto normalizado. O store atualiza o índice na mesma transação da projeção e só renormaliza tarefas cujo `source` mudou.
