# Fase 1 — inventário de lacunas de decisão (15/11/2026)

Origem: Q80 (M1 só Android, PWA pausada) e pedido de Pedro para fechar as decisões em rodadas de grill antes de orquestrar a implementação. Levantamento feito por leitura dos specs e do código; nenhuma decisão aqui está tomada. Cada item vira pergunta de grill e, respondido, Q<n> na entrevista e atualização do spec canônico.

## Processo — rodada 1 respondida por Pedro em 15/11/2026 (todas = sim)

- G1. Ordem: Tarefas (6→7) → Notificações (8, spike primeiro) → Gamificação (4) → Hábitos ampliados → Agenda (2.5) → Briefing completo → Assistente texto (9) → voz (10) → Acabamento/LGPD (10.9).
- G2. Publicar no teste interno da Play Store assim que a API estiver em produção, com o M1 atual; cada fatia vira build novo.
- G3. Manter gate ADR-019 (VPS secundária + WAL + backup restaurado) antes de dados reais; provisionar em paralelo; teste interno com conta sintética até lá.
- G4. Por fatia: branch, agentes, checks completos, revisão independente, jornada Android visível, merge em main pelo agente com relatório; Pedro valida no aparelho ao fim da fatia.
- G5. Uma fatia por vez, paralelismo interno.
- G6. 3–5 subagentes por fatia; Workflow maior só com pergunta prévia.
- G7. Lacuna surgida na implementação pausa só a parte afetada e volta a Pedro em formato BLOQUEIO.

## Publicação Android (Play Store, teste interno)

Fatos: sem `eas.json`; release assinado com debug keystore; build APK x86_64 local; sem `versionCode` no config Expo; sem ícone/adaptive/splash; sem intent filter `https` + `autoVerify`; sem `assetlinks.json`; `EXPO_PUBLIC_RITMO_API_ORIGIN` de produção indefinido; sem URL pública de política/termos; Sentry/PostHog ausentes; permissões padrão (SYSTEM_ALERT_WINDOW, storage) e `networkSecurityConfig` herdado do harness.

Decisões: EAS Build vs gradle local; Play App Signing/keystore; estratégia de versionCode; identidade visual do ícone; hospedagem de política/termos; Sentry/PostHog antes do teste interno ou não.

## Tarefas (spec/03)

1. Representação do prazo só com data civil (`due_is_all_day`) — 03:74, 00:97-98.
2. Modelo de série recorrente: sucessora intocada, contagem COUNT, unicidade — 03:62, 00:217, 00:304.
3. "Esta e as próximas" divide a série? conflito `recurrence_parent_id` × uma ocorrência aberta — 03:49, 00:102.
4. XP ao excluir/cancelar tarefa; janela de 24 h conta de qual relógio — 03:24, 03:38, 00:95.
5. Regra dos 10 s (REQ-GAM-006): relógio cliente ou servidor; `budget_cost` 2× vs CHECK V1 — 04:41, V1:64.
6. Comandos/tipos de sync para task/tag/subtask/series; `sync_deleted_ids` só aceita habit — 13:185-186, V1:112.
7. Status `doing` na lista e na troca rápida.
8. Desfazer 5 s na exclusão: atraso de enfileiramento ou compensação — 03:24.
9. Telas sem definição visual (lista, edição, concluídas, lote) — 11:26.
10. PRD Q4: sobreposição hábito × tarefa recorrente.

## Hábitos ampliados (spec/02)

1. Lançamentos quantitativos e reversões (005) — 02:82, 00:73, 00:215.
2. Proposta/aceitação/vigência de agenda e meta (007a/b, ADR-018) — 02:122.
3. Origem da contagem do `interval` — 02:39, 00:61.
4. Exibição de `times_per_week` e dia de folga — 02:43, 02:54.
5. Hábito negativo: três estados e "recaída" — 02:154-161, 00:72.
6. Arquivar/reativar (`archived_at`, tela) — 02:100, 02:185.
7. Heatmap e janela de 400 dias vs recorde materializado — 11:81, 02:188.
8. Troca de fuso: texto/tela e regras agendadas — 02:150.
9. Ação rápida da notificação para quantitativo.

## Gamificação (spec/04)

1. XP do nível 1 e arredondamento — 04:66-74.
2. Marcos de ofensiva: por hábito/global, repetição, teto, unidade semanal — 04:22.
3. Dados e sync das proteções (congelamento) — 00:83, 04:92, 06:91.
4. Histórico de transições "em revisão"; saldo insuficiente — 00:113, 00:125.
5. Conquista/marco no teto e `module` (CHECK só `habits`) — 00:117-120.
6. Catálogo de conquistas, `xp_reward`, critérios — 04:23, 04:112.
7. Sync de `user_achievements` e avaliação retroativa (REQ-GAM-016).
8. `streaks_enabled` e horário do lembrete de ofensiva em `users` — 04:98, 04:120.
9. Telas de celebração e retorno acolhedor — 04:78, 04:122, 11:95.

## Notificações locais

1. PRD Q6 / spike REQ-HAB-008b (agora só Android por Q80).
2. Orçamento 40/24: sobra compartilhada? prioridade entre tarefas — 02:132.
3. Agrupamento: texto, ação, toque — 02:136.
4. Persistência local dos agendamentos — 00:304.
5. Valor da ação rápida no quantitativo.
6. Aviso de permissão negada "uma vez": por instalação ou conta — 02:130.
7. Hora padrão; silêncio noturno vale para hábitos/tarefas? — 03:71, 04:126.

## Agenda (spec/12)

1. PRD Q8: calendários incluídos — 12:29.
2. Projeto Google Cloud, consentimento, modo Testing (refresh 7 dias/100 testadores) vs verificação; redirect URI/deep link — 12:17-19.
3. Webhook `watch`: rota, `X-Goog-Channel-Token`, dependência de proxy/TLS — 12:23.
4. Cifragem do refresh token: algoritmo, chave, rotação — 12:17, 07:84.
5. Tabelas de agenda fora do spec/00; eventos `origin=local` — 12:59-63.
6. Tipos de sync de agenda e `event.create`; seleção de calendário sincroniza? — 06, 13:83.
7. Escopo de escrita para `create_event`: gatilho e estados — 12:19, 12:47-49.
8. Fuso do card "hoje": dispositivo vs perfil — 12:41, 08:59.
9. ADR-013 sem arquivo próprio em docs/adr (só PRD:189).

## Briefing completo (spec/08)

1. Ordem/ocultação dos cards: por conta (sync) ou por instalação — 08:39.
2. Fechamento do dia: regra quando incompleto; 21h civil ou lógica; configurável — 08:55.
3. Briefing matinal: onde guardar horário; conflito com silêncio noturno — 08:75-77.
4. Texto da manchete calculado antes do agendamento — 08:75.
5. Gatilhos de reconstrução na virada (dia lógico, meia-noite civil, fuso da agenda) — 04:55, 08:59.

## Assistente (spec/05)

1. Provedor/modelo LLM, escalonamento, `max_tokens`, opt-out de treino — 05:27, 05:101-103.
2. PRD Q2: STT (nativo Android vs API; áudio pelo backend contradiz nativo) — 05:66.
3. Inconsistências: "edge function"/Supabase/Zod vs Spring AI; "sete" vs oito tools; JWT — PLANO:132, 05:35, 05:103.
4. Tools sem módulo de destino; schema de `query_data` — 05:37-46.
5. `assistant_actions`/`ai_usage_quota`: convenções e sync; `ai_consent_at` ausente em users §12.2 — 00:140-158, 00:43.
6. Teto mensal em dinheiro, alerta, dashboard, feature flag remota — 05:107-109, 07:156.
7. Undo de 10 s com `before_snapshot` × ADR-017 — 05:54.
8. Consentimento de IA no onboarding (teto de 5 telas) — 05:76, 01:65.

## Acabamento/LGPD (spec/07)

1. Sentry: SaaS/self-host, região, PII, toggle — 07:72, 07:131.
2. PostHog: local do opt-in, cloud US/EU/self-host, revogação — 07:73.
3. Exportação: formato, canal, prazo, abrangência — 01:79.
4. Job de exclusão: anonimização, agendador, backups/PITR, revogação Google, Sentry/PostHog — 01:81, 07:56, 07:120.
5. Política de privacidade/subprocessadores depende de assistente/Sentry/PostHog — 07:122.
6. Exportação local automática a cada 7 dias: formato/rotação — 07:44.

## Já implementado (M1)

Hábito binário diário (criar, marcar, desmarcar, editar metadados, excluir com reversão de XP); XP básico com idempotência, teto adaptativo de habits, reversão/restauração; dia lógico e virada com app aberto. V1 trava `type='binary'` e `schedule_kind='daily'`; SQLite local usa tabelas genéricas (`canonical_entities`, `projected_views`).

## Rodada 2 — respondida por Pedro em 15/11/2026 (todas = sim)

- G8. EAS Build: perfis `preview` (APK) e `production` (AAB); `eas submit` para teste interno.
- G9. Play App Signing; chave de upload gerada/guardada pelo EAS; SHA-256 do app signing key no `assetlinks.json`.
- G10. `versionCode` com autoIncrement remoto do EAS; `version` semântico manual (0.2.0 = M1 publicado; minor por fatia).
- G11. Agente cria ícone/adaptive/splash pela identidade spec/11 e traz para aprovação (ou usa arte fornecida por Pedro).
- G12. Política/termos estáticos em `https://ritmo.phsdev.com/privacidade` e `/termos`, no Nginx do deploy; texto cobre o M1, revisado a cada fatia com subprocessador novo; agente redige, Pedro aprova.
- G13. Primeiro teste interno sem Sentry/PostHog; ficam na 10.9; crashes via Android vitals.
- G14. `tasks.due_date date` XOR `tasks.due_at timestamptz` (CHECK no máximo um); `due_is_all_day` derivado.
- G15. Excluir/cancelar tarefa concluída: reverte XP em até 24 h de `completed_at`, preserva depois; `canceled` nunca concede XP.
- G16. Janelas de 24 h e 10 s usam `created_at`/`completed_at` do cliente; servidor recusa valores no futuro.
- G17. Troca rápida na lista só aberta ↔ concluída; `doing`/`canceled` só na edição; `doing` mostra indicador no grupo de prazo.
- G18. Exclusão fica local por 5 s antes de entrar na fila; desfazer cancela sem envio.
- G19. Telas de Tarefas compostas com componentes Ritmo-App existentes; aprovação por screenshot do emulador antes do merge.
- G20. PRD Q4: hábito e tarefa recorrente coexistem sem aviso na v1; reavaliar no uso real.

## Rodada 3 — respondida por Pedro em 15/11/2026 (todas = sim)

- G21. `task_series` (rrule, âncora, until/count, ended_at); ocorrências em `tasks` com `series_id` + `series_position`; `UNIQUE (series_id, series_position)`; COUNT compara com a posição; substitui `recurrence_parent_id`.
- G22. Sucessora com `generated_untouched = true`, limpo definitivamente por qualquer mutação do usuário; desfazer da anterior só se o servidor ainda vê a marca.
- G23. "Esta e as próximas" divide a série: antiga encerra antes da posição atual; nova começa na ocorrência com regra editada e COUNT restante. "Só esta" muda só a ocorrência aberta.
- G24. Sucessora herda título, notas, prioridade, etiquetas, hora do prazo e subtarefas reabertas; mudanças "só esta" não propagam.
- G25. Recorrência sem prazo ancora em hoje (só data), editável no formulário.
- G26. Exclusão em recorrente: "Pular esta" (consome posição sem XP, gera próxima) ou "Excluir a série" (encerra, informa concluídas preservadas).
- G27. Sync aditivo sem /v2: `task.create/patch/complete/uncomplete/delete`, `task.skipOccurrence`, `series.split/end`, `tag.create/patch/delete`; pull `task`, `taskSeries`, `tag`; `sync_deleted_ids` aceita task/tag; padrão dos hábitos (idempotência, revisão, LWW por campo, exclusão vence).
- G28. Subtarefas = `tasks` com `parent_id` (um nível, sem prazo/XP); etiquetas entidade própria; `task_tags` como conjunto de IDs no patch da tarefa (LWW do campo).

## Rodada 4 — respondida por Pedro em 15/11/2026 (todas = sim)

- G29. PRD Q6 redefinida para Android: spike REQ-HAB-008b no aparelho físico em release; se falhar, ação abre o app e registra na abertura; iOS reabre com a rota nativa.
- G30. Teto global 64 mantido; 40 hábitos / 24 tarefas com empréstimo de sobra; tarefas por proximidade, desempate por prioridade.
- G31. Agrupada ("3 hábitos pendentes hoje") sem ação rápida; toque abre Briefing.
- G32. `reminder_times` opcional no hábito, até 3, vazio por padrão, sincronizado (LWW); não dispara se cumprido no dia lógico.
- G33. Tarefa com prazo notifica por padrão (09:00 só data; horário se com hora), com toggle "Lembrete" na edição; subtarefas não notificam.
- G34. Alarme inexato, sem SCHEDULE_EXACT_ALARM; REQ-TAR-006 passa a "no horário, com tolerância de alguns minutos".
- G35. Aviso de permissão negada uma vez por instalação (local, não sincronizado) + item permanente em Ajustes; permissão pedida ao configurar o primeiro lembrete.
- G36. Silêncio 22:00–07:00 só para lembretes de gamificação.
- G37. Lembrete de hábito quantitativo abre o app no registro do valor, sem ação rápida.

## Rodada 5 — respondida por Pedro em 15/11/2026 (todas = sim)

- G38. Nível 1 = 0 XP; `100·n^1,5` = XP acumulado para chegar ao nível n, arredondado à dezena mais próxima.
- G39. Marcos 7/30/100/365 por hábito, pagos uma vez por hábito na vida; marcos da ofensiva global viram conquistas.
- G40. Hábitos `times_per_week`: marcos 4/13/52 semanas, XP 50/200/500.
- G41. Marcos e conquistas não consomem teto; módulo próprio `achievements` (CHECK ampliado).
- G42. Catálogo inicial: primeira semana (50); ofensiva global 7/30/100 (50/200/500); 100 hábitos registrados (100); 100 tarefas (100); 500 tarefas (300); dia perfeito (30); 30 dias usando o app = 30 dias lógicos com registro explícito (200). Voz na fatia 10.
- G43. Proteções calculadas pelo servidor em `streak_protections` (UNIQUE user, day_key); pull `streakProtection`; projeção provisória offline.
- G44. Conquista avaliada localmente e celebrada na hora; servidor reavalia e concede XP idempotente (UNIQUE user, code); nunca revogada; sem confirmação fica "pendente" sem XP.
- G45. `users.streaks_enabled` (default true) e `users.streak_reminder_time` (default nulo = desligado), sincronizados, em Ajustes.
- G46. Celebração: banner ≤ 1,5 s, toque dispensa, fila. Retorno após ≥ 7 dias sem abrir: card "Bom te ver de volta" no Briefing sem contagem de dias perdidos.

## Rodada 6 — respondida por Pedro em 15/11/2026 (todas = sim)

- G47. `habit_contributions` (id cliente, hábito, day_key, amount, reverted_at); total = soma vigente; `done` derivado da meta do dia; XP ao cruzar a meta; cair abaixo reverte; recruzar restaura (GAM-003a).
- G48. `amount numeric(12,3)`, vírgula ou ponto; unidade texto livre ≤ 20; sheet com campo numérico e atalho do último valor.
- G49. `habit_rules` versionada (agenda, meta, proposed_at, accepted_at, effective_day_key calculado pelo servidor); uma proposta pendente por hábito; effective_day_key imutável.
- G50. Mudança de tipo/unidade recusada (REQ-SYN-017) se já existe registro na aceitação; app oferece arquivar e criar outro.
- G51. `interval` ancorado no effective_day_key da regra; fixo no calendário.
- G52. `times_per_week` aparece todo dia até cumprir a cota; depois recolhido "meta da semana cumprida", extras sem XP; nunca é folga.
- G53. Negativo: status `resisted` (10 XP) e `relapse`; exclusivos no dia, vale a última ação; recaída zera ofensiva sem reverter XP.
- G54. `archived_at`; seção "Arquivados" na Gestão; reativar inicia nova série preservando recorde; título único só entre ativos.
- G55. Tela de detalhe: heatmap 12 meses, taxa sobre dias devidos, ofensiva atual e recorde; recorde materializado no servidor (`habit_streaks.longest_streak`) via pull; atual local em janela de 400 dias.
- G56. Retroativo pelo heatmap do detalhe (últimos 7 dias); card do Briefing só hoje.
- G57. Fuso: banner no Briefing ao voltar ao foreground ("Atualizar"/"Manter"); "Manter" silencia até nova mudança; só registros futuros; effective_day_key preservado.

## Rodada 7 — respondida por Pedro em 15/11/2026 (todas = sim)

- G58. PRD Q8: só calendário primário marcado ao conectar; demais (aniversários, feriados, assinaturas) desmarcados.
- G59. Google Cloud: consentimento External publicado "In production" sem verificação (aviso de app não verificado, ≤ 100 usuários, refresh token sem expiração); Pedro cria projeto/credenciais com roteiro do agente; verificação oficial só ao virar produto.
- G60. Conexão: `expo-web-browser` → `/api/v1/agenda/google/connect` → consentimento → callback `https://ritmo.phsdev.com/api/v1/agenda/google/callback` → `ritmo://agenda/connected`; `state` assinado e vinculado à sessão.
- G61. Webhook `POST /api/v1/agenda/google/notifications`, valida `X-Goog-Channel-Token` (segredo por canal guardado como hash), rate limit; polling 15 min até HTTPS de produção.
- G62. Refresh token AES-256-GCM, chave `RITMO_CALENDAR_TOKEN_KEY`, prefixo de key id para rotação preguiçosa.
- G63. `calendar_accounts`/`calendars`/`calendar_events` no spec/00 com user_id e RLS; pull `calendar`/`calendarEvent` janela −30/+90 dias, cache somente leitura no SQLite; comando `calendar.select`; tokens nunca vão ao app.
- G64. Eventos e "hoje" da agenda no fuso do aparelho; tarefas no fuso do perfil.
- G65. Criar `docs/adr/0013-agenda-google-calendar.md` com PRD + G58–G64.
- G66. `users.briefing_layout` (lista ordenada `{card, hidden}`, LWW, sincronizada); card novo entra no fim visível.
- G67. Fechamento do dia literal: após 21:00 civil do perfil, só se tudo devido cumprido; some na virada lógica.
- G68. Briefing matinal: `users.briefing_time` (07:00), ligado por padrão quando a permissão já existe, desligável; texto pré-calculado (evento > tarefas > hábitos), recalculado a cada abertura/sync.

## Rodada 8 — respondida por Pedro em 15/11/2026 (sim, com ajuste)

- G69. Anthropic aceita como provedor, **mas não exclusivo** (ver ajuste).
- G70. Opus 5.5 esforço `low` como modelo inicial com medição de latência; cascata Haiku possível por configuração.
- G71. Interface interna de modelo no backend; detalhe de bibliotecas revisto pelo ajuste (rodada 9).
- G72. STT nativo Android (`expo-speech-recognition`) único na v1; falha cai para texto; sem STT externo até a spike mostrar necessidade.
- G73. Limpar spec/05: sem edge function/Supabase, oito tools, prompts versionados em `api/src/main/resources/prompts/`, Zod no RN, bearer JWT nativo.
- G74. `query_data`: intents `habits_status|tasks_due|xp_summary|agenda_day`, range `today|yesterday|week|date`, resposta local por template.
- G75. Desfazer = comando de domínio inverso; `assistant_actions` gravado no servidor no `/interpret`; desfecho via `assistantAction.report`, sem pull.
- G76. 50 req/dia no servidor; limite de gasto no console do provedor (US$ 10/mês na Anthropic); custo semanal no relatório; dashboard antes de abrir a terceiros.
- G77. Consentimento de IA no primeiro toque do FAB; `users.ai_consent_at` no §12.2; revogável em Ajustes.

**Ajuste de Pedro (15/11/2026):** não fechar em um modelo/provedor. Criar padrão adapter de IA para trocar de API sem impacto: Codex, OpenAI, Anthropic, DeepSeek e OpenRouter (principal), inclusive permitindo que a pessoa use a própria chave do OpenRouter para escolher o modelo.

## Rodada 9 — respondida por Pedro em 15/11/2026 (todas = sim)

- G78. `AssistantModelPort` + dois adapters de protocolo: `anthropic-messages` (SDK Java Anthropic) e `openai-compatible` (SDK Java OpenAI, `baseUrl` configurável: OpenAI, DeepSeek, OpenRouter). Provedor = configuração (`protocol`, `baseUrl`, `model`, `apiKeyRef`, parâmetros).
- G79. "Codex" = modelos da OpenAI escolhidos por configuração (Pedro confirmou: só queria incluir os modelos da OpenAI); sem login de assinatura ChatGPT.
- G80. BYOK em Ajustes → Assistente: provedor (OpenRouter padrão), chave e modelo; chave enviada uma vez ao backend, cifrada AES-GCM (padrão G62), nunca volta ao app (só últimos 4); sem chave própria usa o provedor padrão do servidor.
- G81. Com chave própria não vale o limite de 50/dia; mantém rate limit de abuso Bucket4j (ex.: 30/min).
- G82. Lista de modelos via `GET /models` do provedor, filtrada por suporte a tool calling; modelo que falha no teste de tools é recusado. Padrão do servidor: `anthropic / claude-opus-5-5`, esforço `low`.
- G83. Contrato normalizado (tool_calls, erros tipados, uso/latência); LLM só propõe; Bean Validation + Zod; um reparo de JSON; timeout 8 s.
- G84. Consentimento mostra o provedor efetivo e é refeito ao trocar; política lista provedores possíveis; OpenRouter com `data_collection: "deny"` por padrão; DeepSeek com aviso explícito de processamento na China.
- G85. Testes de contrato com fixtures por protocolo, sem rede no CI; security test sobre o contrato normalizado; teste ao vivo opcional por provedor com chave do cofre.

## Rodada 10 — respondida por Pedro em 15/11/2026 (todas = sim)

- G86. Sentry SaaS região UE (`de.sentry.io`, free 5k/mês) no app e no backend; `sendDefaultPii=false` + `beforeSend` removendo títulos/e-mail/corpos; ligado por padrão (legítimo interesse), desligável em Ajustes.
- G87. PostHog Cloud UE, opt-in; card não-bloqueante no Briefing a partir do 2º dia + controle em Ajustes; revogar apaga a pessoa via API.
- G88. Exportação `ritmo-export-v1` (JSON de todas as entidades e histórico; sem cache de eventos Google, só calendários conectados); gerada no servidor, baixada pela sessão e compartilhada pela folha nativa; formato em `docs/export-v1.md`.
- G89. Exclusão: imediata (confirmação por digitação, login bloqueado, sessões/refresh revogados, token Google revogado, chave BYOK apagada, e-mail em hash, pessoa apagada no PostHog); job diário `@Scheduled` apaga fisicamente em ≤ 30 dias, monitorado pelo detector; backups PITR expiram em 30 dias, declarado na política.
- G90. Exportação local automática de 7 dias retirada da v1.
- G91. Com chave própria, política de treino é da conta da pessoa; aviso na tela BYOK e na política.
- G92. Agente redige `docs/ops/plano-de-incidente.md`; Pedro aprova.
- G93. Build de produção sem `SYSTEM_ALERT_WINDOW`, permissões de armazenamento e `networkSecurityConfig` do harness (sem cleartext); agente prepara rascunho de Segurança dos dados e classificação de conteúdo para Pedro preencher.

## Rodada 11 — respondida por Pedro em 15/11/2026 (todas = sim)

- G94. API lê `CF-Connecting-IP` só quando o peer é faixa oficial da Cloudflare; `RITMO_TRUSTED_PROXY_PEERS` mantido para o Traefik; teste de spoofing.
- G95. Exceção explícita para teste interno com conta sintética antes da VPS secundária: `RITMO_REQUIRE_WAL=false`, banco descartável, backup lógico diário no R2, banner "ambiente de teste"; removida e banco recriado antes de qualquer dado real.
- G96. Arranque: (1) consolidar G1–G95 em specs/ADRs/entrevista/PRD/CLAUDE.md num commit de documentação; (2) em paralelo, trilha Play e Fatia 6 Tarefas; (3) infra externa de Pedro por roteiros, avisando quando virar bloqueio.

## Numeração canônica

Na entrevista (`.scratch/fundacao/entrevista.md`), cada G<n> deste arquivo é registrado como **Q<n+80>** (G1 = Q81 … G96 = Q176).

## Rodada 12 — lacunas residuais da consolidação, respondida por Pedro em 15/11/2026 (todas = sim)

Numeração: G97–G112 = Q177–Q192.

- G97. Ocorrência pulada = `tasks.status = 'skipped'`, posição preservada, não conta como concluída, fora de "Concluídas", sem XP.
- G98. Excluir tarefa-pai exclui subtarefas em cascata; confirmação informa "e N subtarefas"; desfazer de 5 s restaura tudo.
- G99. "Manter fuso" por instalação, guardando o fuso recusado; banner volta quando o aparelho mudar para outro fuso.
- G100. Card de retorno: ≥ 7 dias lógicos sem registro explícito na conta, derivado de dados sincronizados, sem campo novo.
- G101. Pull `calendarAccount` sem segredos (status, e-mail exibido, escopos).
- G102. Limite de 50 req/dia de IA pelo dia lógico do perfil.
- G103. Chave própria `RITMO_AI_CREDENTIAL_KEY` (AES-GCM com key id) para BYOK.
- G104. `users.ai_consent_provider` junto de `ai_consent_at`; troca de provedor efetivo zera ambos.
- G105. Consentimentos via `PUT /api/v1/me/consents` com horário do servidor; revogação offline vale localmente na hora e é registrada ao voltar a rede.
- G106. `RITMO_CLOUDFLARE_RANGES` (mesma lista do `cf-origin-lock`); check semanal contra `cloudflare.com/ips` alerta divergência, sem auto-atualizar.
- G107. STT no aparelho (`requiresOnDeviceRecognition`) quando há modelo pt-BR; senão reconhecimento online do Google, declarado como subprocessador de voz.
- G108. Card de analytics no 2º dia lógico distinto com app aberto; "Agora não" volta uma única vez após 30 dias; depois só Ajustes.
- G109. "Primeira semana" = 7 dias lógicos distintos com registro explícito, não consecutivos, desde a criação da conta.
- G110. Onboarding sem pedidos de permissão; notificação no primeiro lembrete, microfone no primeiro uso de voz; tela 5 sai se só servia para isso.
- G111. Salvar a primeira tarefa com prazo conta como primeiro lembrete; sheet explicativo antes do pedido do sistema.
- G112. `create_event`: escopo de escrita pedido na primeira confirmação; evento local `pending` via `event.create`; recusa/falha = `failed` com "conceder acesso / tentar de novo"; cache aceita `origin=local` só nesses estados.

## Rodada 13 — lacunas do plano de Tarefas, respondida por Pedro em 15/11/2026 (todas = sim)

Numeração: G113–G129 = Q193–Q209. Lacunas L1–L17 de `.scratch/fatia-06-tarefas/spec.md`, todas com a recomendação aceita.

- G113 (L1). `task_series` guarda campos-modelo (título, notas, prioridade, etiquetas, hora do prazo, subtarefas-modelo); "esta e as próximas" atualiza o modelo; "só esta" só a ocorrência.
- G114 (L2). `task.complete` leva `successorTaskId` e IDs das subtarefas copiadas, gerados no cliente; posição já gerada por outro aparelho = `reconciled`, sucessora local trocada pela canônica, pendências no ID local viram rejeição recuperável (REQ-SYN-017).
- G115 (L3). Sucessora retirada via `withdrawn_at`; refazer restaura a mesma linha/ID/posição.
- G116 (L4). Janela de 24 h ancorada no `completed_at` da conclusão que gerou a concessão.
- G117 (L5). Custo dobrado (< 10 s) precisa caber inteiro no teto; senão `limit_reached`.
- G118 (L6). Vencida = data civil < hoje; diária 08:00 de ontem concluída hoje 10:00 gera a de hoje.
- G119 (L7). Reagendar em lote: só data → hoje; com hora → mesmo horário hoje; em recorrente = "só esta" + intervenção.
- G120 (L8). Expressão: primeiro `=` até próximo `=` ou fim; só a primeira; `.`/`,` decimais, sem milhar; ÷0 inválida; resultado pt-BR (inteiro sem casas, senão 2 casas).
- G121 (L9). Notas ≤ 5.000; etiqueta 1–40, única entre ativas pela normalização `title_key`; cor por `colorToken`; ≤ 20 etiquetas/tarefa; ≤ 50 subtarefas/pai.
- G122 (L10). `canceled` sai da lista principal e aparece em Concluídas com rótulo "Cancelada" por 30 dias.
- G123 (L11). Diálogo "Concluir todas" / "Só a tarefa" / "Cancelar"; desmarcar pai não reabre subtarefas; concluir todas as subtarefas não conclui o pai.
- G124 (L12). Busca em todas as não excluídas (inclui concluídas, canceladas, subtarefas com o pai); índice local normalizado, FTS5 se suportado; tabela local registrada em spec/00 §13.7.
- G125 (L13). Card de tarefas sempre presente com criação rápida; prioridade baixa quando nada vence.
- G126 (L14). Sem protocolo novo: deploy da fatia sobe `app_compatibility.min_supported_version` (426 para builds antigos).
- G127 (L15). Arrastar só entre tarefas do mesmo grupo, prioridade e horário; fora disso recusa com háptico leve.
- G128 (L16). RRULE: `BYDAY` só com `WEEKLY` sem ordinais; `MONTHLY` só por `BYMONTHDAY`; `WKST=MO`; editor Diária/Semanal(dias)/Mensal(dia) + intervalo + fim (nunca/após N/até data).
- G129 (L17). "Tudo concluído hoje" = nenhuma aberta em Atrasadas e Hoje e ≥ 1 concluída hoje (data civil do perfil).

## Rodada 14 — lacunas do plano de publicação Android, respondida por Pedro em 15/11/2026 (todas = sim)

Numeração: G130–G141 = Q210–Q221. Lacunas L1–L12 de `.scratch/publicacao-android/spec.md`, todas com a recomendação aceita.

- G130 (L1). API usa `CF-Connecting-IP` só quando o peer ∈ `RITMO_TRUSTED_PROXY_PEERS` e o único `X-Forwarded-For` ∈ `RITMO_CLOUDFLARE_RANGES`; senão comportamento atual; Traefik sem `trustedIPs`.
- G131 (L2). Certificado de origem por ACME Let's Encrypt do Coolify (HTTP-01 via Cloudflare na porta 80 liberada às faixas).
- G132 (L3). Check semanal no GitHub Actions contra lista versionada no repositório (fonte canônica das faixas). Depende de remoto GitHub, a criar por Pedro.
- G133 (L4). Banner por flag de build `EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT=1`; faixa fixa não dispensável "Ambiente de teste — os dados podem ser apagados".
- G134 (L5). Único testador: limpar dados/reinstalar com o build que remove a exceção; rever se houver outros testadores.
- G135 (L6). `RITMO_RECOVERY_QUARANTINE=false` restrito à exceção Q175, documentado junto.
- G136 (L7). `preview` com pacote `dev.ritmo.preview`, mesma origem, sem App Links verificados.
- G137 (L8). `/password-reset` na web = página estática sem JS ("abra no Android com o Ritmo instalado"); fragmento não lido nem consumido.
- G138 (L9). Política aberta no app via `expo-web-browser`.
- G139 (L10). Controlador: Pedro pessoa física; contato `privacidade@phsdev.com` (caixa criada por Pedro, MX Hostinger).
- G140 (L11). Teste interno sem exclusão no app; página `/excluir-conta` com pedido por e-mail atendido manualmente; REQ-CTA-011 obrigatório antes de faixa fechada/aberta.
- G141 (L12). Backup R2 sintético com retenção de 7 dias e uma restauração de prova no primeiro backup.

## Rodada 15 — bloqueios da implementação, respondida por Pedro em 16/11/2026 (todas = recomendação)

Numeração: G142–G158 = Q222–Q238.

- G142. Âncora fora da regra: posição 1 = primeira data ≥ âncora que casa com a regra; prazo da ocorrência aberta vira essa data.
- G143. Grupos: Atrasadas, Hoje, Amanhã, Próximos 7 dias (hoje+2 … hoje+7), Mais tarde (> hoje+7), Sem data.
- G144. Mesma prioridade: com hora primeiro por instante; sem hora depois por `sort_order`.
- G145. Resultado da expressão sem separador de milhar.
- G146. Controlador na política: Pedro Henrique Rodrigues dos Santos (pessoa física), contato `privacidade@phsdev.com`.
- G147. Pedidos de exclusão pela página `/excluir-conta` atendidos em até 15 dias.
- G148. Foro dos termos: domicílio do usuário.
- G149. Bases legais: consentimento; execução de contrato (art. 7º, V) para conta/sync; legítimo interesse (art. 7º, IX) para Sentry.
- G150. Backup do ambiente sintético pelo backup S3 nativo do Coolify para o R2, conferindo que o `pg_dump` não usa `--no-acl`; restauração de prova confirma GRANTs.
- G151. Busca: abertas primeiro, depois concluídas/canceladas/puladas; alfabética dentro de cada bloco.
- G152. Resultado de busca fora da lista e da aba de 30 dias abre só para leitura.
- G153. Com texto na busca, o filtro por etiqueta fica oculto; volta ao limpar.
- G154. Arrastar desligado com filtro por etiqueta ativo.
- G155. Reagendar em lote respeita o filtro ativo ("reagendar estas N"); sem filtro, todas as atrasadas.
- G156. Tarefa na janela de desfazer de 5 s fica fora da busca, do arrastar e do lote.
- G157. Cancelar a ocorrência aberta de uma série gera a próxima (como "pular esta").
- G158. "Pular esta" tem desfazer de 5 s, como a exclusão.

- G159 (= Q239, 16/11/2026). Política mantém legítimo interesse (art. 7º, IX) para uso do IP no limite de tentativas/abuso (Bucket4j).

- G160 (= Q240, 20/11/2026). `done → canceled` numa série mantém a sucessora; a regra de retirar/recusar (REQ-TAR-005b) vale só ao reabrir (`todo`/`doing`).
- G161 (= Q241, 20/11/2026). Concluir uma ocorrência `canceled` que já tem sucessora marca `done` com XP normal, sem gerar nova sucessora.

- G162 (= Q242, 20/11/2026). Desfazer a conclusão da anterior é recusado (`successor_in_use`, com explicação) quando a série dela foi encerrada por `series.split` depois da conclusão; o split é edição da sucessora (REQ-TAR-005b). Sem migration nova.

- G163 (= Q243, 20/11/2026). Split reconhecido por coluna explícita `task_series.end_reason` (`split` | `ended`, text + check), migration V9, gravada pelo comando; substitui a comparação `created_at = ended_at`.
- G164 (= Q244, 20/11/2026). "Excluir a série" visto após snapshot: aceita-se a divergência transitória (projeção reabre, servidor recusa, REQ-SYN-017 reconcilia); tombstone não muda.

- G165 (= Q245, 21/11/2026). Série encerrada com "Não repete" que depois sofre split passa a `end_reason = split` (vale o último encerramento); desfazer da anterior é recusado (REQ-TAR-005b).

## Rodada 16 — lacunas do plano de Notificações, respondida por Pedro em 21/11/2026 (todas = recomendação)

Numeração: G166–G180 = Q246–Q260. Lacunas L1–L14 de `.scratch/fatia-08-notificacoes/spec.md`, todas com a recomendação aceita, mais a confirmação de quatro suposições do plano.

- G166 (L1). Spike REQ-HAB-008b aprova só com 40/40 (4 cenários × 10 ações: segundo plano, removido dos recentes, após reinício, Doze/economia de bateria) e sem duplicata; senão vale o fallback Q109. "Forçar parada" fica documentada fora do protocolo.
- G167 (L2). Atraso do alarme inexato só medido (mediana e p95 por cenário), sem gate; Q114 só é reaberta por Pedro.
- G168 (L3). Lembrete de hábito entra na fatia 8: `habits.reminder_times` (V10), `reminderTimes` em `habit.create` e `habit.patchMetadata`, campo no formulário; só hábito binário diário. Hábitos ampliados estende para os demais tipos/agendas.
- G169 (L4). Até a fatia 4, desempate entre hábitos do mesmo dia por horário e `sort_order`; a ofensiva entra depois como entrada opcional do planejador.
- G170 (L5). Horário de lembrete de hábito no fuso do perfil.
- G171 (L6). Hábitos excedentes ao orçamento viram uma agrupada por dia, no horário do primeiro excedente; tarefas nunca são agrupadas.
- G172 (L7). Título = nome do hábito/tarefa; corpo curto (hábito) ou prazo (tarefa); visível na tela bloqueada; textos redigidos pelo agente e aprovados por Pedro.
- G173 (L8). Dois canais Android: "Hábitos" e "Tarefas".
- G174 (L9). Toque em lembrete de hábito binário abre o Briefing; em tarefa, a tela de edição.
- G175 (L10). Aviso de negação inline no formulário, com "Abrir ajustes"; o app não volta a pedir sozinho, só pelo item de Ajustes.
- G176 (L11). Logout e troca de conta cancelam todas as notificações da conta; ações antigas de outra conta são ignoradas.
- G177 (L12). Ação rápida marca o dia lógico lembrado, dentro da janela retroativa de 7 dias; fora dela, nada.
- G178 (L13). Tarefa com subtarefas abertas não tem ação rápida; o toque abre a edição.
- G179 (L14). `habit_binary_facts.source` (text + check, `manual`/`notification`, default `manual`) e campo opcional `source` em `habit.mark`, por migration nova.
- G180. Suposições confirmadas: cumprimento em outro aparelho só cancela o lembrete local quando este app abrir (sem background, spec/07); só instantes futuros são agendados; só a ocorrência aberta de série notifica; horário do hábito é texto `HH:MM`.
- G181 (= Q261, 21/11/2026). Q136 restringe só o card do Briefing; a ação rápida da notificação (Q257) é exceção explícita de registro retroativo, dentro da janela de 7 dias.
- G182 (= Q262, 21/11/2026). Q206 ampliada: o deploy que acrescenta campos a kinds de sync existentes também sobe `app_compatibility.min_supported_version` (builds antigos recebem 426), para um app antigo não regravar o hábito perdendo `reminderTimes`/`source`.

- G183 (= Q263, 21/11/2026). Resolve o BLOQUEIO Q96/REQ-TAR-001 da issue 09 da fatia 6: o servidor aceita `createdAt`/`completedAt` de tarefa até 5 min à frente do instante de aceite e grava `min(cliente, aceite)`; acima de 5 min continua `day_invalid`. Vale só para tarefas; hábitos não usam a regra de Q96.

- G184 (= Q264, 21/11/2026). Confirma a suposição de Q263: em `task.complete`, a validação do `dayKey` e a data civil da sucessora de série usam o `completedAt` enviado pelo aparelho; os instantes gravados (`completed_at`, âncora do XP, janela de 10 s, `createdAt` da sucessora) usam o valor limitado ao aceite. Divergência de até 5 min entre o dia e o instante gravado é aceita, para não recusar conclusões feitas perto da meia-noite.

- G185 (= Q265, 21/11/2026). Q263/Q264 valem para todos os comandos de tarefa com instante do cliente: além de `task.create` e `task.complete`, `task.skipOccurrence` (pular esta), o cancelamento de ocorrência por `task.patch` e `task.uncomplete` (desfazer). Acima de 5 min à frente do aceite, recusa (`day_invalid`); a data civil (`dayKey`, data da sucessora) sai do instante informado pelo aparelho; o instante gravado é `min(cliente, aceite)`. O app projeta pela mesma regra.
- G186 (= Q266, 21/11/2026). Corrida pular × concluir: ocorrência `skipped` que recebe `task.complete` (outro aparelho offline) é aceita como Q241: marca `done` com XP normal, sem gerar nova sucessora. O app converge.
- G187 (= Q267, 21/11/2026). Ordem da busca (Q231): abertas em ordem alfabética, depois concluídas, canceladas e puladas juntas num bloco único alfabético.
- G188 (= Q268, 21/11/2026). A busca inclui o nome de etiqueta, além de título e notas.
- G189 (= Q269, 21/11/2026). Progresso de subtarefas exclui as canceladas do total: 2 feitas de 5 com 1 cancelada = "2/4".
- G190 (= Q270, 21/11/2026). Horário inexistente por salto de horário de verão avança pela duração do salto (02:30 → 03:30, padrão `ZonedDateTime`), igual no prazo digitado e na hora do prazo das ocorrências de série.

- G191 (= Q271, 21/11/2026). Resolve o BLOQUEIO `successorGone`/`undoBlocked` da issue 12 com a opção (a): o tombstone de tarefa ganha `seriesId` e `seriesPosition` opcionais no contrato (sem migration), o servidor os preenche, e a projeção aplica a regra exata do servidor (linha posterior não livre, inclusive excluída, ou split). Sai a estimativa por `plannedSuccessor` sobre o `completedAt` canônico e o uso de `updatedAt` na cancelada.
- G192 (= Q272, 21/11/2026). Reabrir por `task.patch` (`done` → `todo`/`doing`) e excluir tarefa concluída seguem Q263/Q265: recusa acima de 5 min à frente; o instante gravado (reversão de XP) é `min(cliente, aceite)`.
- G193 (= Q273, 21/11/2026). `done → canceled` por `task.patch` segue Q272: recusa instante mais de 5 min à frente (`day_invalid`) e reverte o XP em `min(cliente, aceite)`.

- G194 (= Q274, 21/11/2026). Varredura de dependências: aceito como risco residual `decode-uri-component` 0.2.2 (via `expo-router>query-string@7.1.3`; CVE-2026-45822 e CVE-2026-118664, DoS local por URI malformada). A versão corrigida (0.5.1) é só ESM e quebra `queryString.parse` em rotas com query string. Rever quando o Expo atualizar `expo-router`/`query-string`.
- G195 (= Q275, 22/11/2026). Resolve o BLOQUEIO do agrupamento da issue 03 da fatia 8 com a opção (b), horizonte de 7 dias: lembretes de hábito são planejados só para os próximos 7 dias lógicos (hoje + 6, no fuso e início de dia do perfil), constante única. Se os lembretes de hábito desse horizonte passam de 40, cada dia com excesso ganha uma agrupada no horário do primeiro excedente desse dia (Q251), com a vaga reservada antes dos individuais, dentro das 40. Vagas de hábito não usadas no horizonte podem ir para tarefas, como no empréstimo. Tarefas continuam sem horizonte e nunca agrupadas; o total nunca passa de 64.
- G196 (= Q276, 22/11/2026). Restringe Q110 só no sentido tarefa→hábito: teto fixo de 40 para hábitos (individuais + agrupadas), mesmo sem tarefas; hábitos não tomam emprestadas vagas de tarefas. Tarefas continuam podendo usar vagas de hábito não usadas (24 + sobra de hábito); o total nunca passa de 64.

## Rodada 17 — Hábitos ampliados e primeiro teste interno, respondida em 06/12/2026

Pedro respondeu “Sim para todas”. As sete perguntas desta rodada correspondem a Q277–Q283.

- G197 (= Q277). Agenda `interval` aceita N inteiro de 2 a 365 dias. O intervalo de um dia é a agenda diária. A âncora continua a data de vigência da regra (Q131).
- G198 (= Q278). Registro retroativo em folga de `interval` segue a regra aprovada para dias fixos. Conta como atividade explícita para a ofensiva global, sem XP de cumprimento nem avanço da ofensiva do hábito.
- G199 (= Q279). Na primeira semana parcial de um hábito semanal recém-criado, registro e elegibilidade a XP já funcionam. A avaliação da meta para ofensiva e marcos começa na primeira semana lógica completa.
- G200 (= Q280). Os primeiros N cumprimentos válidos elegíveis para XP semanal são definidos pela ordem de aceite no servidor. Registro retroativo posterior preserva as concessões já feitas. Q284 complementa a decisão para o caso de desfazer.
- G201 (= Q281). Bater a meta de um hábito semanal fica fora dos pré-requisitos da conquista Dia perfeito.
- G202 (= Q282). Dia perfeito exige `resisted` explícito para um hábito negativo devido. A ausência de recaída continua suficiente para o avanço automático da ofensiva do hábito.
- G203 (= Q283). Preparar o primeiro teste interno da Play a partir da `main` integrada, com textos legais e formulários alinhados às capacidades do build enviado. Mantêm-se o teste interno sintético e seus gates (Q93, Q175, Q220).

Entregas: [hábitos binários por intervalo](../habitos-ampliados/issues/04-habitos-em-intervalos.md), [frequência semanal](../habitos-ampliados/issues/05-habitos-com-frequencia-semanal.md) e [publicação Android](../publicacao-android/spec.md).

### Complemento sobre XP semanal, respondido em 06/12/2026

- G204 (= Q284). Ao desfazer um cumprimento semanal que deu XP, sua vaga fica reservada. Refazer o mesmo cumprimento restaura a concessão original. Outro registro da semana conserva sua própria elegibilidade a XP.
- G205 (= Q285). Um hábito semanal entra na contagem de hábitos devidos do teto de XP em todos os dias lógicos em que estiver ativo, inclusive depois de cumprir a meta semanal.

## Rodada 18 — frequência semanal, respondida por Pedro em 08/12/2026 (todas = recomendação)

- G206 (= Q286). `times_per_week` aceita N inteiro de **1 a 6** no formulário e na API. Sete vezes por semana fica com a agenda Diária.
- G207 (= Q287). Lembretes de hábito semanal tocam nos horários configurados em cada dia lógico enquanto a cota da semana não foi cumprida. Cumprida a cota, param até a próxima segunda-feira lógica.
- G208 (= Q288). A ofensiva semanal soma a semana corrente assim que a cota é atingida. Enquanto a cota não é atingida, a série não quebra até a semana lógica terminar, como acontece com o dia de hoje nos hábitos diários.
- G209 (= Q289). Com a cota cumprida, o item recolhido do Briefing mostra o progresso da semana (ex.: 3/3) e continua tocável para registrar ou desfazer o dia de hoje. O registro extra é aceito sem XP.

Entrega: [frequência semanal](../habitos-ampliados/issues/05-habitos-com-frequencia-semanal.md).

## Rodada 19 — detalhe do hábito e heatmap, respondida por Pedro em 09/12/2026 (todas = recomendação)

- G210 (= Q290). O sexto recorte de hábitos ampliados é o detalhe do hábito com heatmap, estatísticas e registro retroativo (REQ-HAB-009/006). Arquivamento, hábito negativo e banner de fuso vêm depois.
- G211 (= Q291). Em `times_per_week`, a taxa de cumprimento é o percentual das semanas lógicas completas avaliadas que atingiram a cota. A semana parcial inicial fica fora (Q279).
- G212 (= Q292). A taxa usa a janela dos 12 meses do heatmap, a partir do início do hábito. O dia ou a semana em aberto entra só se já foi cumprido.
- G213 (= Q293). Em hábito quantitativo, tocar um dos últimos 7 dias no heatmap abre a folha de quantidade daquele dia, com a meta vigente nele, para somar ou reverter lançamentos.
- G214 (= Q294). O heatmap é uma grade compacta de 12 meses, só de leitura e com descrição acessível por mês. Acima dela, uma faixa com os últimos 7 dias em células de 44 pt recebe o toque do registro retroativo.
- G215 (= Q295). O servidor materializa um único `habit_streaks.longest_streak` por hábito, na unidade da agenda vigente: dias para as agendas diárias, de dias fixos e por intervalo; semanas para `times_per_week`. O app exibe o recorde nessa unidade.
- G216 (= Q296). Na gestão, o detalhe abre por um botão próprio de 44 pt ("Histórico de X") ao lado de ↑ e ↓. Tocar a linha continua abrindo a edição.

Entrega: [detalhe do hábito e heatmap](../habitos-ampliados/issues/06-detalhe-e-heatmap.md).

## Rodada 20 — arquivamento de hábitos, respondida por Pedro em 09/12/2026 (todas = recomendação)

- G217 (= Q297). O sétimo recorte de hábitos ampliados é o arquivamento (REQ-HAB-007/Q134). Hábito negativo e banner de fuso vêm depois.
- G218 (= Q298). Reativar um hábito cujo título já está em uso por outro hábito ativo pede um novo título com aviso de título em uso. Só reativa com um título livre.
- G219 (= Q299). Na seção Arquivados, o hábito abre o histórico só para leitura, sem registro retroativo, e oferece Reativar e Excluir. A ofensiva fica congelada.
- G220 (= Q300). Arquivar fica na tela de edição, ao lado de Excluir, sem confirmação. A gestão mostra um aviso com Desfazer.
- G221 (= Q301). A coluna `habits.series_start_day_key` guarda o dia lógico da reativação aceita pelo servidor. A ofensiva atual conta a partir dela, e o recorde anterior fica preservado.
- G222 (= Q302). Depois de reativar, a janela de registro retroativo começa em `series_start_day_key`. Dias do período arquivado ficam só de leitura no histórico.

Entrega: [arquivamento de hábitos](../habitos-ampliados/issues/07-arquivamento.md).


## Rodada 21 — fechamento de hábitos ampliados e hábito negativo, respondida por Pedro em 09/12/2026 (todas = recomendação)

Origem: pendências do [relatório de fechamento](../../docs/analises/2026-12-09-habitos-ampliados.md).

- G223 (= Q303). Criar a jornada Android visível do hábito quantitativo (criar, somar, reverter, editar meta offline, reiniciar e sincronizar) antes do primeiro build da Play.
- G224 (= Q304). Acrescentar `habits.reactivated_at timestamptz`. A recusa de registro tardio usa o instante da reativação em vez do dia lógico, para que um registro offline anterior ao arquivamento continue aceito mesmo com arquivar e reativar no mesmo dia (Q302).
- G225 (= Q305). O detalhe do hábito exibe o recorde como `max(habit_streaks.longest_streak, ofensiva atual)`: o recorde nunca aparece menor que a ofensiva enquanto a sincronização não chega.
- G226 (= Q306). Dos achados de estilo da revisão, corrigir agora só a regra de "devido" duplicada em Java, SQL e TS e o nome `isDue` com sentidos diferentes. O resto fica para quando o código for tocado.
- G227 (= Q307). O hábito negativo entra agora, como recorte de hábitos ampliados. Banner de troca de fuso e ação rápida para quantitativo vão para a fatia de acabamento. Depois, Agenda.
- G228 (= Q308). Ordem: refatoração da regra de devido, `reactivated_at`, jornada Android do quantitativo, com merge parcial em `main`; depois o hábito negativo e o fechamento com revisão. O grill da Agenda vem em seguida.
- G229 (= Q309). `reactivated_at` guarda só a última reativação. Linhas reativadas antes da migration ficam com valor nulo e seguem a regra pelo dia lógico.
- G230 (= Q310). Hábito negativo só tem agenda diária no v1. O formulário esconde as outras agendas para o tipo negativo.
- G231 (= Q311). No histórico do negativo, o dia passado sem registro conta como cumprido na taxa e na ofensiva, com estado visual próprio "sem recaída", distinto de "resisti". Hoje só conta após a virada ou com `resisted` explícito.
- G232 (= Q312). O item do negativo tem "Resisti hoje" e "Tive uma recaída". A recaída não pede confirmação, mostra aviso com Desfazer de 5 s (padrão Q98) e não usa texto de julgamento. O retroativo usa a janela de 7 dias com os mesmos dois estados.
- G233 (= Q313). O negativo aceita até três horários de lembrete, com texto neutro ("Como foi hoje com <título>?"), e o lembrete não toca no dia com registro explícito.
- G234 (= Q314). O dia da criação conta para a ofensiva do negativo quando vira sem recaída ou com `resisted`. Dias anteriores à criação nunca contam.
- G235 (= Q315). Depois de "Resisti hoje" o item recolhe como feito. Depois de "Tive uma recaída" mostra "Recaída registrada" com ofensiva 0. Tocar o item reabre as duas opções; vale a última ação e o XP concedido é mantido (Q133).
- G236 (= Q316). Recaída retroativa quebra a série naquele dia; a ofensiva atual conta do dia seguinte e o recorde materializado permanece se a série anterior era maior. App e servidor recalculam pela mesma regra.

- G237 (= Q317, respondida em 11/12/2026 após BLOQUEIO da issue 10). A reativação mantém `archived_at`. O hábito está arquivado quando `archived_at` não é nulo e é posterior a `reactivated_at` (ou este é nulo). Assim o servidor conserva o instante do último arquivamento e aplica Q304 inteira sem coluna adicional.

- G238 (= Q318, respondida em 12/12/2026 após novo BLOQUEIO da issue 10: opção a). `reactivated_at` grava o instante do aparelho (`occurredAt` da reativação), como `archived_at`, e não o do aceite. Corrige a redação de Q304/Q309 ("aceita"). A reativação nunca fica antes do arquivamento que desfaz (piso de 1 µs). `series_start_day_key` continua sendo o dia lógico do aceite (Q301). Consequências aplicadas na implementação, pela mesma razão: o piso vale também para um arquivamento aceito depois da reativação, e o registro feito offline no próprio dia, depois de reativar, é aceito mesmo se a sincronização ocorrer num dia lógico seguinte.

- G239 (= Q319, respondida em 13/12/2026 durante a issue 12: opção a). A recaída registrada conta. Ela zera a ofensiva do próprio hábito e não dá XP, mas o dia vale para a ofensiva global e para as contagens de registros de hábito e de dias ativos. Resolve a diferença entre REQ-GAM-010 ("registro explícito") e a redação anterior de `specs/00` §11.

- G240 (= Q320, respondida em 13/12/2026 após a segunda revisão: opção a). Sair do app ou fechá-lo nos 5 s após "Tive uma recaída" grava a recaída, em vez de descartá-la.
- G241 (= Q321, respondida em 13/12/2026: opção b). Corrigir o tipo do hábito antes do primeiro registro (R6-Q26) fica para a fatia de acabamento, com o banner de fuso e a ação rápida de quantitativo (Q307).
- G242 (= Q322, respondida em 13/12/2026: opção a). Uma recaída registrada depois não diminui o recorde já alcançado (Q316), mesmo que o valor varie conforme a ordem de sincronização.

Entrega: issues 09 a 12 de [hábitos ampliados](../habitos-ampliados/spec.md).

## Rodada 22 — corrigir o tipo antes do primeiro registro, respondida por Pedro em 13/12/2026 (todas = recomendação)

Origem: item 3 da fatia de acabamento (Q321), depois de BLOQUEIO sobre Q130.

- G243 (= Q323, opção a). A correção vale a partir do dia lógico em que o servidor a aceita, e os dias anteriores não contam, como na reativação. No aparelho, o novo tipo aparece na hora, mesmo offline.
- G244 (= Q324, opção a). Registro desfeito conta como primeiro registro e fixa o tipo. Recaída desfeita nos 5 s não conta, porque não é gravada.
- G245 (= Q325, opção a). Um hábito "Evitar" só com dias sem recaída, sem registro, pode mudar de tipo. A ofensiva recomeça; o recorde e o XP de marcos já ganhos ficam.
- G246 (= Q326, opção a). Um registro no tipo anterior que chega depois da correção é recusado e aparece nas pendências com a explicação de que o tipo mudou.

Entrega: [corrigir tipo antes do primeiro registro](../habitos-ampliados/issues/14-corrigir-tipo-antes-do-registro.md).

## Rodada 23 — banner de fuso, respondida por Pedro em 16/12/2026 (todas = recomendação)

Origem: item 1 da fatia de acabamento (Q307, REQ-HAB-011), depois de BLOQUEIO sobre "a troca não pode quebrar a ofensiva".

- G247 (= Q327, opção a). "Atualizar" vale na hora. O dia lógico encerrado antes do registro por uma troca para um fuso à frente continua registrável pelo histórico, na janela retroativa de 7 dias. Sem folga automática nem histórico de trocas de fuso.
- G248 (= Q328, opção a). Quando o aparelho volta ao fuso do perfil, a marca de "Manter" é apagada. Uma nova viagem ao mesmo fuso volta a perguntar.
- G249 (= Q329, opção a). O fuso do aparelho é lido ao abrir o app e ao voltar do segundo plano.
- G250 (= Q330, opção a). Texto do banner e do aviso depois de "Atualizar", como em spec/02. Padrões aplicados: só depois do onboarding, "Atualizar" mantém a hora de início do dia, comparação pelo identificador IANA.

Entrega: [banner de fuso](../habitos-ampliados/issues/15-banner-de-fuso.md).

## Rodada 24 — ação rápida para quantitativo, respondida por Pedro em 16/12/2026

Origem: item 2 da fatia de acabamento (Q307), depois de BLOQUEIO: Q117 já exclui a ação rápida do quantitativo, e nenhuma ação rápida está no produto até a prova no aparelho físico (Q109, issue 02 da fatia 8).

- G251 (= Q331, opção a). O item fica encerrado sem código novo. Vale Q117: o toque no lembrete do quantitativo abre o registro do valor. Em seguida, a entrevista da Agenda.

## Rodada 25 — entrevista da Agenda, respondida por Pedro em 16/12/2026 (todas = recomendação)

Origem: Q331 e o inventário "Agenda (spec/12)" acima. Q138–Q144, Q181 e Q192 já cobriam integração, dados, sync e fuso.

- G252 (= Q332, opção a). Desenvolver e testar com um Google simulado; aceite com o Google real quando Pedro criar o projeto, com roteiro do agente.
- G253 (= Q333, opção a). Quinta aba "Agenda", ao lado do Briefing; adaptar o rótulo das abas para a fonte em 200%.
- G254 (= Q334, opção a). Conectar em Ajustes; aba Agenda com estado vazio e "Conectar Google Agenda"; o Briefing não convida.
- G255 (= Q335, opção a). "Desconectar" em Ajustes revoga o token e apaga calendários e eventos, no servidor e no aparelho.
- G256 (= Q336, opção a). Folha de detalhe só de leitura: título, horário, local, descrição e calendário.
- G257 (= Q337, opção a). Cor do calendário vem da paleta do app, na ordem; a cor do Google é ignorada.
- G258 (= Q338, opção a). Dia inteiro numa linha compacta no topo do card, fora do limite de 4 eventos com horário.
- Padrões aplicados: uma conta Google por conta do Ritmo na Fase 1; sem notificações de evento.

Entrega: [Agenda](../agenda/spec.md).

## Rodada 26 — achados 6 e 7 da rodada visual Android, respondida por Pedro em 17/12/2026 (todas = recomendação)

Origem: [rodada visual de 16/12/2026](../../docs/manual/rodada-visual-2026-12-16.md), achados 6 e 7, levados como BLOQUEIO.

- G259 (= Q339, opção b). A linha da lista de tarefas ganha uma segunda linha discreta com prazo, prioridade e etiquetas. O prazo omite a data já dita pelo grupo (Hoje, Amanhã) e mostra só a hora; nos outros grupos mostra DD/MM e a hora, se houver. Prioridade "Nenhuma" e tarefa sem etiqueta não ocupam espaço.
- G260 (= Q340, opção b). No detalhe do compromisso, o calendário principal aparece como "Principal", e não pelo nome que o Google devolve (o e-mail da conta).

Entrega: branch `fix/rodada-visual`.

## Rodada 27 — decisões da auditoria de segurança, respondida por Pedro em 19/12/2026 (todas = recomendação)

Origem: [auditoria de 18/12/2026](../../docs/analises/2026-12-18-auditoria-seguranca.md).

- G261 (= Q341). Bloqueio de atualização persistido só com o pedido explícito do servidor (HTTP 426 / `update_required`). Resposta ilegível ou fora do schema vira falha temporária com espera crescente e aviso de "servidor com problema"; o servidor governa a quebra de contrato pela versão mínima (REQ-SYN-014).
- G262 (= Q342). Renovação de sessão: se o servidor respondeu claramente que não renovou (429, 503 da própria API), o app guarda o refresh token e tenta depois. Para resposta perdida (timeout, queda de rede), o servidor aceita o refresh já usado por ~60 s depois da rotação e emite um par novo, invalidando o par perdido. Substitui a regra de spec 13 §49 (login online após resposta perdida).
- G263 (= Q343). Reuso de refresh token já usado, fora da janela de G262, revoga a sessão inteira.
- G264 (= Q344). Lembretes de hábitos e tarefas seguem a configuração do Android na tela de bloqueio (`PRIVATE` com versão pública genérica "Lembrete do Ritmo").
- G265 (= Q345). Snapshot: o servidor reusa um snapshot válido da conta na mesma revisão; no máximo 3 vivos por conta, e um 4º pedido recebe "tente mais tarde" até o mais antigo expirar.
- G266 (= Q346). O estado "bloqueado" da sincronização ganha a ação "Tentar de novo", que reenvia as pendências; sem retry automático em loop.
- G267 (= Q347). Operações locais confirmadas há mais de 90 dias viram registro mínimo (id + hash), suficiente para reconhecer repetições; recusadas e pendentes nunca são compactadas.
- G268 (= Q348). Passo 2 inclui varredura das imagens Docker da API na máquina, atualização de digests se houver correção e `HEALTHCHECK`; o deploy continua com Pedro.

Entrega: passos 2 e 3 da auditoria.

## Rodada 28 — fatias restantes da Fase 1 (LGPD, telemetria, Assistente, Briefing), respondida por Pedro em 19/12/2026 (todas = recomendação)

Origem: levantamento das lacunas que sobraram depois de Q168/Q169 (LGPD), Q166/Q167 (telemetria), Q150–Q165 (Assistente) e Q146–Q148 (Briefing).

LGPD (REQ-CTA-011, REQ-CTA-012):
- G269 (= Q349). Confirmar a exclusão exige a senha atual e digitar `EXCLUIR`.
- G270 (= Q350). A exclusão física roda na próxima execução do job diário (até 24 h), sem volta; o prazo de até 30 dias de Q169 vira teto.
- G271 (= Q351). Outro aparelho que descobre a exclusão apaga os dados locais daquela conta e mostra "Esta conta foi excluída" (edge case 5 de spec/01).
- G272 (= Q352). `ritmo-export-v1` leva perfil, preferências, hábitos e registros, tarefas, séries, etiquetas, XP, ofensivas, proteções, conquistas e calendários conectados (sem eventos). Ficam de fora senha, sessões, aparelhos e registros técnicos de sincronização.
- G273 (= Q353). O mesmo e-mail pode criar conta nova logo após a exclusão; a conta nova começa vazia.

Telemetria (REQ-NFR-003):
- G274 (= Q354). Desligar o Sentry é preferência por instalação, válida antes do login; os eventos não levam o ID da conta, então a exclusão não precisa limpar o Sentry.
- G275 (= Q355). O tempo do toque no assistente até o registro salvo (meta de 6 s no p75) vai no `assistantAction.report` e fica em `assistant_actions` como dado operacional.
- G276 (= Q356). Sentry coleta só erros e sessões; sem tracing e sem replay.

Assistente (spec/05):
- G277 (= Q357). Baixa confiança e pedido fora de escopo usam uma saída `clarify` com candidatos e texto, resolvida no app por botões, sem nova chamada à IA.
- G278 (= Q358). Os argumentos das tools espelham os payloads de sync das telas (prazo só com data, hábito negativo, quantitativo, frequência). Em tarefa recorrente o assistente age só na ocorrência aberta; mudança na série só pela tela.
- G279 (= Q359). Ações sem comando inverso no servidor (excluir hábito, criar evento) ficam 10 s na fila local antes do envio; desfazer cancela sem enviar (padrão de G18).
- G280 (= Q360). `transcript` e `tool_args` de `assistant_actions` são apagados após 90 dias; ficam tempo, custo e resultado.
- Decisão técnica sem pergunta: um pedido com várias ações tem um ID do cliente (chave de idempotência); cada linha de `assistant_actions` recebe ID derivado desse pedido e do índice da ação.

Briefing (spec/08):
- G281 (= Q361). Sem ajuste, a ordem dos cards é automática. Depois que a pessoa reordena, a ordem dela fica fixa e a prioridade só decide se o card aparece; há "Voltar à ordem automática". Saudação e avisos ficam sempre no topo, fora da configuração.
- G282 (= Q362). "Tudo feito" no fechamento do dia segue a regra do Dia perfeito para hábitos e inclui as tarefas com prazo hoje; atrasadas de dias anteriores não bloqueiam. Dia sem nada devido mostra o card de folga.
- G283 (= Q363). O briefing matinal agenda só o próximo dia, em uma vaga reservada, reagendado a cada abertura ou mudança; canal privado (padrão G264).
- G284 (= Q364). Dia sem evento, tarefa ou hábito devido não gera notificação matinal.

Entrega: LGPD primeiro (branch `feat/lgpd-exclusao-exportacao`); telemetria, Briefing e Assistente em fatias seguintes.

## Rodada 29 — telas novas da Fase 1, respondida por Pedro em 29/12/2026 (todas = recomendação)

Origem: diferenças entre o desenho novo e os specs, e cortes sugeridos pela revisão independente. Valem para as telas novas; o app muda quando cada tela for aprovada no Paper e implementada.

- G285 (= Q365). "Importante" liga e desliga no lugar das quatro prioridades.
- G286 (= Q366). O "Andamento" sai da tela da tarefa, junto com a opção "Cancelada" que ficava nele.
- G287 (= Q367). A tarefa salva sozinha ao fechar.
- G288 (= Q368). Excluir tarefa simples não pede confirmação e dá 6 segundos para desfazer.
- G289 (= Q369). A tarefa é editada na própria folha, sem tela separada.
- G290 (= Q370). Hoje mostra até 3 compromissos, ou 2 e "Mais N".
- G291 (= Q371). O topo de Hoje mostra só a data, sem o nome.
- G292 (= Q372). Nível e conquistas ficam em Você.
- G293 (= Q373). Tarefas antigas: prioridade baixa ou média aparece sem marca, "Em andamento" aparece como aberta, "Cancelada" continua em Concluídas. Nada muda no banco, e o assistente passa a usar só "Importante".
- G294 (= Q374, aprovada em 30/12/2026). Entrada, primeiro dia, folga, aparelho novo, conta excluída e link vencido mostram o prédio aberto em cômodos, com letreiro e gato, no lugar da fachada fechada.

Mantido: a conta escrita no nome da tarefa.
