# Fatia 8 — Notificações locais (Android)

Status: lembretes de tarefa e hábito implementados na branch da fatia em 26/11/2026. O aceite no emulador segue os critérios das issues 04 e 05. Pedro manteve Q109 e adiou a ativação da ação rápida para depois da prova no aparelho físico. Lacunas L1–L14 resolvidas em 21/11/2026 (Q246–Q260), ver §11.

Fontes canônicas: [spec/02 REQ-HAB-008/008a/008b](../../specs/02-habitos.md) (linhas 134–149), [spec/03 REQ-TAR-006/010](../../specs/03-tarefas.md) (linhas 96–104, 147–156, edge cases 11–12), [spec/00 §13.2 e §13.7](../../specs/00-modelo-de-dados.md), [spec/06 §8](../../specs/06-sincronizacao.md#8-contrato-aditivo-da-fase-1--15112026), [spec/01](../../specs/01-conta-e-onboarding.md) (linhas 62 e 80), [spec/07](../../specs/07-nao-funcionais-e-lgpd.md) (linha 14), [spec/11](../../specs/11-design-system.md), [PRD §5 e ADR-003](../../PRD.md) e [inventário de lacunas](../fase1-fatias/lacunas.md) (G1, G29–G37, G110, G111). Esta especificação organiza a entrega; não cria uma segunda versão dos contratos. Formato espelhado no plano aprovado da [fatia 6](../fatia-06-tarefas/spec.md).

Base: branch `feat/fatia-06-tarefas` (tarefas, `tasks.reminder_enabled` e `reminderEnabled` no contrato já existem; nenhum código de `expo-notifications` no app).

## 1. Objetivo

Pedro recebe no Android, sem servidor, o lembrete local de cada tarefa com prazo e de cada horário configurado num hábito, no horário certo (tolerância de alarme inexato), sem lembrete de hábito já cumprido e sem estourar o orçamento de 64 agendamentos. A permissão é pedida só no primeiro lembrete, com explicação antes do diálogo; negar não quebra nada. Pela notificação, Pedro marca o hábito ou conclui a tarefa: sem abrir o app se a spike REQ-HAB-008b aprovar em build release no aparelho físico; senão, a ação abre o app e registra na abertura (Q109). Tudo passa pela camada local e sincroniza como qualquer outra intenção.

## 2. Mapa de requisitos

| Requisito | Comportamento a entregar | Decisões | Issue |
|---|---|---|---|
| REQ-HAB-008b | Spike da ação "marcar como feito" sem abrir o app, no aparelho físico, em release; resultado decide a rota | Q109 (G29), PRD Q6 | 01, 02 |
| REQ-HAB-008a | Até 40 lembretes de hábito em sete dias lógicos. Tarefas têm 24 vagas e podem usar a sobra de hábitos. Agrupar excedentes de hábitos por dia | Q110, Q111, Q275, Q276 | 03 |
| REQ-HAB-008 | `reminder_times` até 3, vazio por padrão, LWW; notificação nos dias devidos; não dispara se cumprido; reagenda ao arquivar/excluir/mudar horário; reagenda a cada abertura e volta do background | Q112 (G32) | 03, 05 |
| REQ-HAB-008 (permissão) | Pedido no primeiro lembrete com sheet explicativo; negar não bloqueia; aviso uma vez por instalação; item permanente em Ajustes | Q115 (G35), Q190 (G110), Q191 (G111) | 04 |
| REQ-HAB-008 (silêncio) | Lembretes de hábito e tarefa ignoram o silêncio noturno | Q116 (G36) | 03 |
| REQ-HAB-008 (quantitativo) | Lembrete de quantitativo sem ação rápida, abre a sheet de valor | Q117 (G37) | fora (tipo nasce em Hábitos ampliados) |
| REQ-TAR-006 | 09:00 locais (fuso do perfil) para prazo só data; no instante do `due_at`; alarme inexato sem `SCHEDULE_EXACT_ALARM`; mudança de fuso reagenda | Q113 (G33), Q114 (G34), Q144 (G64) | 03, 04 |
| REQ-TAR-010 | Tarefa com prazo notifica por padrão; toggle "Lembrete" na edição; subtarefa não notifica; ação "concluir" sujeita à spike | Q113 (G33), Q191 (G111) | 04, 06 |
| spec/03 edge 11 | Split "esta e as próximas" recalcula lembretes; nenhum órfão | Q103 | 03, 04 |
| spec/03 edge 12 | Conclusão pela notificação com app fechado segue a spike | Q109 | 06 |
| spec/00 §13.7 | Mapa local de agendamentos e flag de aviso de permissão, por instalação, nunca sincronizados | Q110, Q115 | 03, 04 |

## 3. Decisões já tomadas (não reabrir)

| Ref. | Decisão |
|---|---|
| G1 (Q81) | Ordem: Tarefas → **Notificações (8, spike primeiro)** → Gamificação → Hábitos ampliados → … |
| G29 (Q109) | Spike REQ-HAB-008b no aparelho Android físico, build release. Falhou → a ação abre o app e aplica o registro na abertura, sem perguntar. iOS refaz a spike quando voltar |
| G30 (Q110, revisada por Q276) | Teto global 64 também no Android; até 40 hábitos e 24 tarefas mais a sobra de hábitos. Tarefas por proximidade do prazo, com desempate por prioridade |
| G31 (Q111) | Agrupada ("3 hábitos pendentes hoje") sem ação rápida; toque abre o Briefing |
| G32 (Q112) | `reminder_times` opcional, até 3, vazio por padrão, LWW; não dispara se cumprido no dia lógico |
| G33 (Q113) | Tarefa com prazo notifica por padrão: 09:00 (só data) ou no horário; toggle "Lembrete"; subtarefa não notifica |
| G34 (Q114) | Alarme inexato, sem `SCHEDULE_EXACT_ALARM`; "no horário, com tolerância de alguns minutos" |
| G35 (Q115) | Aviso de permissão negada uma vez **por instalação**, local; item permanente em Ajustes; permissão pedida no primeiro lembrete |
| G36 (Q116) | Silêncio 22:00–07:00 só para gamificação; hábito, tarefa e briefing saem no horário |
| G37 (Q117) | Quantitativo sem ação rápida; toque abre a sheet de valor |
| G64 (Q144) | Tarefas no fuso do perfil (agenda no fuso do aparelho) |
| G110 (Q190) | Onboarding sem pedido de permissão |
| G111 (Q191) | Salvar a primeira tarefa com prazo conta como primeiro lembrete; sheet explicativo antes do diálogo; negar não bloqueia o salvamento |
| Q80 / PRD §5 / ADR-003 | Só Android; só notificações locais; push remoto é Fase 2A |
| Q206 (G126), Q262 (G182) | Sem protocolo novo; deploy com kind novo ou campo novo em kind existente sobe `app_compatibility.min_supported_version` (426 para builds antigos) |

## 4. Suposições explícitas (derivadas do spec; 1, 2, 3 e 7 confirmadas por Pedro em Q260, 21/11/2026)

1. **Sem processo em background próprio** (spec/07:14). Um cumprimento feito em outro aparelho com este app fechado só cancela o lembrete local na próxima abertura/sync deste aparelho; o lembrete pode disparar mesmo assim. Não se adiciona background fetch.
2. **Só instantes futuros são agendados.** Tarefa já atrasada não renotifica; tarefa com prazo só data criada depois das 09:00 do próprio dia não notifica nesse dia (REQ-TAR-006 fixa 09:00).
3. **Só a ocorrência aberta** de uma série recorrente notifica (existe no máximo uma, Q102); a sucessora é agendada quando surgir na projeção.
4. **Reconciliação também após mutação local e após pull**, além de abertura e volta do foreground (REQ-HAB-008 item 4). Sem isso "cumprido não dispara" e o edge case 11 falham.
5. **Dia lógico do lembrete de hábito** = dia lógico que contém o instante de disparo (fuso do perfil, Q250, + `day_start_hour`). "Cumprido" é avaliado nesse dia.
6. **Toggle "Lembrete"** só aparece em tarefa com prazo e que não é subtarefa; sem prazo não há o que notificar.
7. **Campo de horário** do hábito segue o padrão de texto `HH:MM` da edição de prazo de tarefa (fatia 6), sem dependência nova de picker nativo.
8. **Ação rápida não usa rede**: grava a intenção na camada local (REQ-SYN-001, CLAUDE §1 regra 5); o envio segue os gatilhos de REQ-SYN-008 na próxima abertura.
9. **Ação sobre entidade ausente, excluída, arquivada ou já cumprida** na projeção local é no-op e remove a notificação; não cria rejeição.
10. **Gatilho do pedido de permissão**: salvar tarefa com prazo e `reminderEnabled` ou hábito com ao menos um horário, enquanto a instalação nunca pediu. Tarefas com prazo anteriores à atualização não disparam o pedido sozinhas.
11. **Dependências**: `expo-notifications` (e `expo-task-manager` só se a spike provar necessário) nas versões compatíveis com SDK 57, fixadas pela spike.
12. **Mapa de agendamentos** (§13.7) vira tabela Drizzle local particionada por conta (`0003_notifications.sql`), reconstruível; perder o mapa só força cancelar tudo do app e reagendar.

## 5. Fora de escopo

- Push remoto, Expo Push, `@Scheduled` de notificação (Fase 2A, ADR-003).
- Briefing matinal REQ-BRF-006/007 (`users.briefing_time`) — fatia Briefing completo; lembrete de ofensiva REQ-GAM-018 e silêncio noturno REQ-GAM-021 — fatia 4. A forma de esses lembretes entrarem no teto de 64 é decidida nessas fatias.
- Lembretes de hábito quantitativo (Q117), negativo e agendas não diárias (`weekdays`, `times_per_week`, `interval`) e arquivamento: os tipos/agendas nascem em Hábitos ampliados, que estende o planejador desta fatia. A ação rápida do hábito negativo ("resisti hoje"?) é lacuna daquela fatia, não desta.
- iOS (Q80); `SCHEDULE_EXACT_ALARM` (Q114); background fetch (suposição 1).
- Qualquer alteração em V1–V9 ou nas migrations Drizzle 0000–0002.

## 6. Arquitetura

### 6.1 App — módulo profundo de agendamento

- `app/src/core/notifications/` (pasta prevista em CLAUDE §3):
  - `plan.ts` **puro**: `planNotifications({habits, tasks, doneToday, streaks?, profile, now}) → DesiredNotification[]`. Aplica horizonte de 7 dias lógicos para hábitos (Q275), dias devidos, cumprido, só futuros, orçamento 40/24 com empréstimo só de hábito para tarefa (Q276), proximidade (hoje e amanhã primeiro), prioridades (Q249: horário e `sort_order` entre hábitos até a fatia 4), agrupamento (Q251). Cada item tem chave estável (`habit:<id>:<dayKey>:<HH:MM>`, `task:<id>:<instante>`, `habit-group:<dayKey>`), instante, canal, conteúdo e ações.
  - `reconcile.ts` **puro**: `diff(desired, scheduledMap) → {cancel[], schedule[]}`; idempotente, nunca duplica.
  - `expo-scheduler.ts`: adapter fino sobre `expo-notifications` (canais, agendar/cancelar, permissão, listener de resposta) — a única peça com I/O do sistema.
  - `response.ts`: traduz a resposta (toque/ação) em comando de domínio pela mesma API do repositório usada pela UI (`account-store`), ou em navegação.
- Gatilhos: abertura, `AppState` ativo, commit de mutação local, pull aplicado, mudança de fuso do perfil, logout e troca de conta (Q256). O planejador roda sobre a projeção local, nunca sobre a API.
- UI: toggle "Lembrete" em `features/tasks/edit.tsx`; até 3 horários no formulário de hábito (`features/journey/screens.tsx`/`features/habits/management.tsx`); sheet explicativo e aviso de negação inline com "Abrir ajustes" (Q255); item permanente em Ajustes. Só primitivas Ritmo-App e tokens (spec/11), textos em `src/i18n/pt-BR.ts`, `accessibilityLabel` e alvo ≥ 44 pt.

### 6.2 Backend

- Tarefas: nada novo (`reminder_enabled` já existe em V7 e no contrato).
- Hábitos (Q248): `habits.reminder_times text[]` default `{}`, `cardinality <= 3`, cada item `HH:MM`; `reminderTimes` no comando `habit.patchMetadata` e em `habit.create` e no kind `habit`; LWW do campo inteiro. Filtro por `user_id` e RLS existentes cobrem a coluna; teste de vazamento estendido.
- Origem `notification` (Q259): `habit_binary_facts.source` (`manual`/`notification`, default `manual`).

### 6.3 Sync

Aditivo sem /v2 (REQ-SYN-020, Q206, Q262): `reminderTimes` no contrato gerado (`contracts/primeiro-marco/build_contract.py` → `openapi.json` → `app/src/core/sync/generated/*`), e `source` opcional em `habit.mark` (Q259). Deploy sobe `min_supported_version`.

## 7. Plano de migrations

| Versão | Conteúdo | Issue | Condição |
|---|---|---|---|
| Drizzle `0003_notifications.sql` | Mapa local de agendamentos (§13.7) por conta + flag de aviso de permissão por instalação (se não couber nas preferências locais existentes) | 04 | — |
| Flyway `V10__habit_reminder_times.sql` + Drizzle correspondente | `habits.reminder_times` | 05 | Q248 |
| Flyway `V11__habit_mark_source.sql` (ou junto de V10) | `source` em `habit_binary_facts` (`manual`/`notification`, default `manual`) | 06 | Q259 |

Cada migration atualiza spec/00 (§13.2/§13.7) no mesmo commit (CLAUDE §1 regra 3).

## 8. Estratégia de testes (TDD em cada issue)

- **Domínio puro** (`node --test`): planejador e reconciliação primeiro, por tabela de casos — 0, 1, 40, 41, 64, 65+ candidatos; tarefas usam a sobra de hábitos e hábitos mantêm o teto de 40 (Q276); horizonte de sete dias lógicos para hábitos (Q275); desempate por horário e `sort_order` (Q249) e de prazo/prioridade; agrupamento por dia só de hábitos (Q251); cumprido no dia lógico; virada às 04:00; DST; mudança de fuso (prazo só data mantém 09:00 da data civil, prazo com hora mantém o instante); split da série sem órfão (edge 11); diff idempotente.
- **Store/integração**: mapa reconstruível após perda; logout/troca de conta (Q256); ação rápida grava intenção + projeção na mesma transação e sincroniza contra a API real sem duplicar XP; ação repetida/obsoleta é no-op.
- **Componentes** (Testing Library, adapter de notificações falso): toggle "Lembrete", horários do hábito (até 3, `HH:MM` inválido), sheet antes do diálogo, negação não bloqueia salvar, aviso uma vez por instalação, item de Ajustes, `accessibilityLabel`.
- **API** (Testcontainers): `reminderTimes` LWW, limite 3, formato, replay; **teste de vazamento** — B não lê nem altera `reminderTimes` de A (CLAUDE §5).
- **Android**: spike em release no aparelho físico (issues 01–02); jornada visível ampliada (issue 07).

## 9. Critérios de aceite da fatia (DoD, CLAUDE §7)

- [ ] Spike REQ-HAB-008b com relatório e rota escolhida por evidência (Q246 40/40; Q247 atraso medido)
- [ ] Lembrete de tarefa: 09:00 do perfil (só data), instante (com hora), toggle desliga, subtarefa nunca, concluir/excluir cancela, split sem órfão, mudança de fuso reagenda
- [ ] Lembrete de hábito: até 3 horários sincronizados; cumprido não dispara; excluir/mudar horário reagenda
- [ ] Até 64 agendamentos do app, com teto de 40 para hábitos e 24 mais a sobra de hábitos para tarefas. Agrupar excedentes de hábitos por dia (Q275/Q276).
- [ ] Permissão só no primeiro lembrete, sheet antes do diálogo, negar não bloqueia, aviso uma vez por instalação, item em Ajustes
- [ ] Ação pela notificação registra pela camada local (sem abrir o app ou abrindo, conforme a spike), sem duplicar XP
- [ ] Funciona offline e sincroniza ao voltar; teste de vazamento da coluna nova
- [ ] Estados carregando/vazio/erro; `accessibilityLabel`; alvo ≥ 44 pt; nenhuma string ou valor visual literal
- [ ] Migrations aplicadas e spec/00 atualizado; `ModularityTests` verde; sem warning novo
- [ ] `pnpm typecheck && pnpm lint && pnpm test` em `/app`; `./gradlew check` em `/api`
- [ ] Jornada Android visível, revisão independente, Pedro valida no aparelho (G4)

## 10. Orquestração (G4–G7)

Branch única da fatia (ex.: `feat/fatia-08-notificacoes`), agentes em worktrees. Gargalos: `account-store.ts`, `protocol.ts` + contrato gerado, `pt-BR.ts`, `navigation.ts`, `app.config.ts`, `package.json`.

| Onda | Issues | Observação |
|---|---|---|
| A | 01 (spike) ∥ 03 (planejador puro) | 03 só cria arquivos novos em `core/notifications/` |
| B | 02 (Pedro no aparelho) ∥ 04 (tarefas ponta a ponta) | 04 não depende do resultado da spike, só da dependência fixada em 01 |
| C | 05 (hábitos ponta a ponta) | toca contrato e Flyway |
| D | 06 (ação rápida, rota escolhida em 02) | |
| E | 07 (aceite) + revisor independente | |

Lacuna surgida na implementação pausa só a parte afetada e volta como BLOQUEIO (G7).

## 11. Lacunas resolvidas (21/11/2026)

As 14 lacunas foram aprovadas por Pedro em 21/11/2026, todas com a recomendação (rodada 16 de [lacunas.md](../fase1-fatias/lacunas.md); G166–G180 = Q246–Q260). As decisões estão em spec/00, spec/01, spec/02, spec/03 e spec/06.

| Lacuna | Q | Decisão |
|---|---|---|
| L1 — critério de "confiável" da spike | Q246 | Aprova só com 40/40 (4 cenários × 10 ações: segundo plano, removido dos recentes, após reinício, Doze/economia de bateria) e sem duplicata; senão fallback Q109. "Forçar parada" documentada fora |
| L2 — tolerância do alarme inexato | Q247 | Atraso medido (mediana e p95 por cenário), sem gate |
| L3 — lembretes de hábito antes de Hábitos ampliados | Q248 | Entram nesta fatia: V10 `habits.reminder_times`, `reminderTimes` em `habit.create` e `habit.patchMetadata`, campo no formulário; só hábito binário diário |
| L4 — "ofensiva ativa" sem motor | Q249 | Desempate por horário e `sort_order` até a fatia 4; ofensiva depois como entrada opcional do planejador |
| L5 — fuso dos horários de hábito | Q250 | Fuso do perfil |
| L6 — agrupamento | Q251 | Hábitos excedentes viram uma agrupada por dia, no horário do primeiro excedente; tarefas nunca agrupadas |
| BLOQUEIO da issue 03 — horizonte e vaga da agrupada | Q275 (22/11/2026) | Horizonte de 7 dias lógicos (hoje + 6) para hábitos, constante única; cada dia do horizonte com excesso ganha uma agrupada no horário do primeiro excedente, com vaga reservada antes dos individuais; vagas de hábito não usadas vão para tarefas; tarefas sem horizonte e nunca agrupadas; total ≤ 64 |
| Teto de hábitos (restringe Q110) | Q276 (22/11/2026) | Teto fixo de 40 para hábitos (individuais + agrupadas), mesmo sem tarefas; hábitos não tomam vagas de tarefas; tarefas usam as vagas de hábito não usadas (24 + sobra); total ≤ 64 |
| L7 — conteúdo e tela bloqueada | Q252 | Título = nome; corpo curto (hábito) ou prazo (tarefa); visível na tela bloqueada; textos redigidos pelo agente e aprovados por Pedro |
| L8 — canais Android | Q253 | Dois canais: "Hábitos" e "Tarefas" |
| L9 — destino do toque | Q254 | Hábito binário → Briefing; tarefa → edição |
| L10 — aviso de negação e novo pedido | Q255 | Aviso inline no formulário com "Abrir ajustes"; sem novo pedido automático, só via Ajustes |
| L11 — logout e troca de conta | Q256 | Cancelam todas as notificações da conta; ações antigas de outra conta ignoradas |
| L12 — `day_key` da ação rápida | Q257 | Dia lógico lembrado, dentro da janela retroativa de 7 dias; fora dela, nada |
| L13 — tarefa com subtarefas abertas | Q258 | Sem ação rápida; toque abre a edição |
| L14 — origem `notification` | Q259 | `habit_binary_facts.source` (text + check `manual`/`notification`, default `manual`) por migration nova; `source` opcional em `habit.mark` |
| Suposições 1, 2, 3 e 7 (§4) | Q260 | Confirmadas por Pedro |
