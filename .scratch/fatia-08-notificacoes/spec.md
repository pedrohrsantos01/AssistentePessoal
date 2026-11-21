# Fatia 8 — Notificações locais (Android)

Status: planejamento, 21/11/2026. Nenhum código escrito por este documento. Lacunas L1–L14 aguardam grill com Pedro.

Fontes canônicas: [spec/02 REQ-HAB-008/008a/008b](../../specs/02-habitos.md) (linhas 134–149), [spec/03 REQ-TAR-006/010](../../specs/03-tarefas.md) (linhas 96–104, 147–156, edge cases 11–12), [spec/00 §13.2 e §13.7](../../specs/00-modelo-de-dados.md), [spec/06 §8](../../specs/06-sincronizacao.md#8-contrato-aditivo-da-fase-1--15112026), [spec/01](../../specs/01-conta-e-onboarding.md) (linhas 62 e 80), [spec/07](../../specs/07-nao-funcionais-e-lgpd.md) (linha 14), [spec/11](../../specs/11-design-system.md), [PRD §5 e ADR-003](../../PRD.md) e [inventário de lacunas](../fase1-fatias/lacunas.md) (G1, G29–G37, G110, G111). Esta especificação organiza a entrega; não cria uma segunda versão dos contratos. Formato espelhado no plano aprovado da [fatia 6](../fatia-06-tarefas/spec.md).

Base: branch `feat/fatia-06-tarefas` (tarefas, `tasks.reminder_enabled` e `reminderEnabled` no contrato já existem; nenhum código de `expo-notifications` no app).

## 1. Objetivo

Pedro recebe no Android, sem servidor, o lembrete local de cada tarefa com prazo e de cada horário configurado num hábito, no horário certo (tolerância de alarme inexato), sem lembrete de hábito já cumprido e sem estourar o orçamento de 64 agendamentos. A permissão é pedida só no primeiro lembrete, com explicação antes do diálogo; negar não quebra nada. Pela notificação, Pedro marca o hábito ou conclui a tarefa: sem abrir o app se a spike REQ-HAB-008b aprovar em build release no aparelho físico; senão, a ação abre o app e registra na abertura (Q109). Tudo passa pela camada local e sincroniza como qualquer outra intenção.

## 2. Mapa de requisitos

| Requisito | Comportamento a entregar | Decisões | Issue |
|---|---|---|---|
| REQ-HAB-008b | Spike da ação "marcar como feito" sem abrir o app, no aparelho físico, em release; resultado decide a rota | Q109 (G29), PRD Q6 | 01, 02 |
| REQ-HAB-008a | Orçamento 64 = 40 hábitos + 24 tarefas com empréstimo de sobra; hoje e amanhã primeiro; prioridade por ofensiva (hábitos) e por proximidade + prioridade (tarefas); agrupar se estourar | Q110 (G30), Q111 (G31) | 03 |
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
| G30 (Q110) | Teto global 64 também no Android; 40 hábitos / 24 tarefas com empréstimo da sobra; tarefas por proximidade do prazo, desempate por prioridade |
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
| Q206 (G126) | Sem protocolo novo; deploy com campo/kind novo sobe `app_compatibility.min_supported_version` |

## 4. Suposições explícitas (derivadas do spec; contestar no grill se erradas)

1. **Sem processo em background próprio** (spec/07:14). Um cumprimento feito em outro aparelho com este app fechado só cancela o lembrete local na próxima abertura/sync deste aparelho; o lembrete pode disparar mesmo assim. Não se adiciona background fetch.
2. **Só instantes futuros são agendados.** Tarefa já atrasada não renotifica; tarefa com prazo só data criada depois das 09:00 do próprio dia não notifica nesse dia (REQ-TAR-006 fixa 09:00).
3. **Só a ocorrência aberta** de uma série recorrente notifica (existe no máximo uma, Q102); a sucessora é agendada quando surgir na projeção.
4. **Reconciliação também após mutação local e após pull**, além de abertura e volta do foreground (REQ-HAB-008 item 4). Sem isso "cumprido não dispara" e o edge case 11 falham.
5. **Dia lógico do lembrete de hábito** = dia lógico que contém o instante de disparo (fuso + `day_start_hour`, conforme L5). "Cumprido" é avaliado nesse dia.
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
  - `plan.ts` **puro**: `planNotifications({habits, tasks, doneToday, streaks?, profile, now}) → DesiredNotification[]`. Aplica dias devidos, cumprido, só futuros, orçamento 40/24 com empréstimo, proximidade (hoje e amanhã primeiro), prioridades (L4), agrupamento (L6). Cada item tem chave estável (`habit:<id>:<dayKey>:<HH:MM>`, `task:<id>:<instante>`, `group:<dayKey>:…`), instante, canal, conteúdo e ações.
  - `reconcile.ts` **puro**: `diff(desired, scheduledMap) → {cancel[], schedule[]}`; idempotente, nunca duplica.
  - `expo-scheduler.ts`: adapter fino sobre `expo-notifications` (canais, agendar/cancelar, permissão, listener de resposta) — a única peça com I/O do sistema.
  - `response.ts`: traduz a resposta (toque/ação) em comando de domínio pela mesma API do repositório usada pela UI (`account-store`), ou em navegação.
- Gatilhos: abertura, `AppState` ativo, commit de mutação local, pull aplicado, mudança de fuso do perfil, logout (L11). O planejador roda sobre a projeção local, nunca sobre a API.
- UI: toggle "Lembrete" em `features/tasks/edit.tsx`; até 3 horários no formulário de hábito (`features/journey/screens.tsx`/`features/habits/management.tsx`); sheet explicativo e aviso de negação (L10); item permanente em Ajustes. Só primitivas Ritmo-App e tokens (spec/11), textos em `src/i18n/pt-BR.ts`, `accessibilityLabel` e alvo ≥ 44 pt.

### 6.2 Backend

- Tarefas: nada novo (`reminder_enabled` já existe em V7 e no contrato).
- Hábitos (condicionado a L3): `habits.reminder_times text[]` default `{}`, `cardinality <= 3`, cada item `HH:MM`; `reminderTimes` no comando `habit.patchMetadata` (e em `habit.create`, conforme L3) e no kind `habit`; LWW do campo inteiro. Filtro por `user_id` e RLS existentes cobrem a coluna; teste de vazamento estendido.
- Origem `notification` (condicionado a L14).

### 6.3 Sync

Aditivo sem /v2 (REQ-SYN-020, Q206): `reminderTimes` no contrato gerado (`contracts/primeiro-marco/build_contract.py` → `openapi.json` → `app/src/core/sync/generated/*`), e `source` opcional em `habit.mark` se L14 = (a). Deploy sobe `min_supported_version`.

## 7. Plano de migrations

| Versão | Conteúdo | Issue | Condição |
|---|---|---|---|
| Drizzle `0003_notifications.sql` | Mapa local de agendamentos (§13.7) por conta + flag de aviso de permissão por instalação (se não couber nas preferências locais existentes) | 04 | — |
| Flyway `V10__habit_reminder_times.sql` + Drizzle correspondente | `habits.reminder_times` | 05 | L3 = (a) |
| Flyway `V11__habit_mark_source.sql` (ou junto de V10) | `source` em `habit_binary_facts` (`manual`/`notification`, default `manual`) | 06 | L14 = (a) |

Cada migration atualiza spec/00 (§13.2/§13.7) no mesmo commit (CLAUDE §1 regra 3).

## 8. Estratégia de testes (TDD em cada issue)

- **Domínio puro** (`node --test`): planejador e reconciliação primeiro, por tabela de casos — 0, 1, 40, 41, 64, 65+ candidatos; empréstimo nos dois sentidos; hoje/amanhã antes dos demais; prioridade de ofensiva (L4) e de prazo/prioridade; agrupamento (L6); cumprido no dia lógico; virada às 04:00; DST; mudança de fuso (prazo só data mantém 09:00 da data civil, prazo com hora mantém o instante); split da série sem órfão (edge 11); diff idempotente.
- **Store/integração**: mapa reconstruível após perda; logout (L11); ação rápida grava intenção + projeção na mesma transação e sincroniza contra a API real sem duplicar XP; ação repetida/obsoleta é no-op.
- **Componentes** (Testing Library, adapter de notificações falso): toggle "Lembrete", horários do hábito (até 3, `HH:MM` inválido), sheet antes do diálogo, negação não bloqueia salvar, aviso uma vez por instalação, item de Ajustes, `accessibilityLabel`.
- **API** (Testcontainers): `reminderTimes` LWW, limite 3, formato, replay; **teste de vazamento** — B não lê nem altera `reminderTimes` de A (CLAUDE §5).
- **Android**: spike em release no aparelho físico (issues 01–02); jornada visível ampliada (issue 07).

## 9. Critérios de aceite da fatia (DoD, CLAUDE §7)

- [ ] Spike REQ-HAB-008b com relatório e rota escolhida por evidência (L1/L2)
- [ ] Lembrete de tarefa: 09:00 do perfil (só data), instante (com hora), toggle desliga, subtarefa nunca, concluir/excluir cancela, split sem órfão, mudança de fuso reagenda
- [ ] Lembrete de hábito: até 3 horários sincronizados; cumprido não dispara; excluir/mudar horário reagenda
- [ ] Nunca mais de 64 agendados do app; 40/24 com empréstimo; agrupamento quando estoura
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

## 11. Lacunas

Conferidas contra as rodadas 1–15 de [lacunas.md](../fase1-fatias/lacunas.md) e os specs citados; nenhuma repete decisão tomada. **Bloqueia spike** = impede a issue 01; as demais só bloqueiam issues posteriores.

### L1 — Critério de "confiável" da spike · **bloqueia spike**
spec/02:149 e Q109 exigem validar "de forma confiável", sem número nem cenários.
- (a) Protocolo fixo: 4 cenários (app em segundo plano; app removido dos recentes; após reinício do aparelho; Doze forçado/economia de bateria), 10 ações cada; aprova só com 40/40 registros locais corretos, sem duplicata, convergindo na próxima abertura. "Forçar parada" nas configurações fica documentado como fora (o Android bloqueia o app por desenho).
- (b) Mesmo protocolo, aprova com ≥ 95%.
- (c) Avaliação qualitativa de Pedro após uso de alguns dias.
- **Recomendo (a):** perda silenciosa de um registro é pior que abrir o app; o fallback de Q109 já é aceitável, então o limiar pode ser estrito.

### L2 — Tolerância do alarme inexato · **bloqueia spike (protocolo de medição)**
spec/03:100 diz "alguns minutos" (Q114), sem número; Doze pode atrasar mais.
- (a) A spike mede e relata o atraso (mediana/p95) por cenário, sem gate; se Pedro achar ruim, reabre Q114.
- (b) Gate de p95 ≤ 10 min; acima disso propor rever Q114 (alarme exato).
- **Recomendo (a):** Q114 já escolheu inexato conscientemente; medir dá a evidência sem criar requisito novo.

### L3 — Lembretes de hábito antes de Hábitos ampliados
`habits.reminder_times` e `reminderTimes` em `habit.patchMetadata` estão em spec/00:497 (§13.2) e spec/06:161, ambos "Hábitos ampliados", que vem **depois** desta fatia (G1). V1 não tem a coluna; `habit.create` em spec/06 não cita `reminderTimes`.
- (a) Esta fatia traz `reminder_times` (V10 + Drizzle + `reminderTimes` em `habit.create` e `habit.patchMetadata` + campo no formulário) para o hábito binário diário existente; Hábitos ampliados estende o planejador para os novos tipos/agendas.
- (b) Mesmo que (a), mas só em `habit.patchMetadata` (criar e depois editar).
- (c) Esta fatia entrega só tarefas; lembretes de hábito vão para Hábitos ampliados (a spike usa um hábito com lembrete de teste no harness).
- **Recomendo (a):** REQ-HAB-008 é o núcleo da spike e de G1 "notificações"; REQ-HAB-001 mostra lembretes no formulário de criação, então `habit.create` precisa do campo.

### L4 — "Ofensiva ativa" sem motor de ofensiva
spec/02:146 prioriza hábito com ofensiva ativa; o app ainda não calcula ofensiva (só `gamification/domain/day-key.ts`; ofensiva chega na fatia 4).
- (a) Calcular agora uma ofensiva mínima local (dias devidos consecutivos cumpridos até ontem, janela 400 dias) só para o desempate; fatia 4 substitui pela oficial.
- (b) Até a fatia 4, desempate por horário e `sort_order`; o planejador recebe a ofensiva como entrada opcional e a fatia 4 a liga.
- **Recomendo (b):** sem regra duplicada que a fatia 4 teria de reconciliar; com 40 vagas e só hábitos diários, o corte dentro do mesmo dia é raro.

### L5 — Fuso dos horários de hábito
spec/00:69 diz "hora local" sem dizer de quem; tarefas usam o perfil (Q144), e com "Manter fuso" (Q179) perfil e aparelho divergem.
- (a) Fuso do perfil (mesmo do `day_key` e das tarefas).
- (b) Fuso do aparelho (a pessoa viajando recebe 07:30 no relógio local).
- **Recomendo (a):** um único relógio para dia lógico, cumprido e lembrete; o banner de fuso (Q137) já resolve a viagem.

### L6 — Granularidade e horário do agrupamento
spec/02:148 e Q111 fixam texto/ação/toque, mas não o que se agrupa, quando dispara nem se vale para tarefas.
- (a) Quando o orçamento estoura, os lembretes de hábito excedentes de cada dia viram uma agrupada por dia, no horário do primeiro lembrete excedente desse dia; tarefas excedentes não são agrupadas (ficam para o reagendamento seguinte).
- (b) Agrupar por mesmo horário (hábitos com o mesmo minuto viram uma) antes de cortar; tarefas idem ("N tarefas vencem hoje").
- (c) Uma agrupada por dia para hábitos e outra para tarefas.
- **Recomendo (a):** cumpre o texto de Q111, que só fala de hábitos, e o reagendamento a cada abertura cobre tarefas distantes.

### L7 — Conteúdo das notificações e tela bloqueada
Nenhum spec define título/corpo de hábito e tarefa nem o texto do sheet explicativo; títulos aparecem na tela bloqueada (privacidade).
- (a) Hábito: título = nome do hábito, corpo curto neutro ("Hora do seu hábito"); tarefa: título = nome da tarefa, corpo = prazo; visibilidade pública na tela bloqueada. Agente redige as strings em `pt-BR.ts`, Pedro aprova no screenshot.
- (b) Igual a (a), mas visibilidade privada: tela bloqueada mostra só "Ritmo — lembrete".
- **Recomendo (a):** app single-player no próprio aparelho; o Android já permite ocultar conteúdo sensível globalmente.

### L8 — Canais Android
O Android exige canal; o usuário pode silenciar por canal. Não definido.
- (a) Dois canais, "Hábitos" e "Tarefas", importância padrão (som, sem pop-up forçado); gamificação/briefing ganham canais nas suas fatias.
- (b) Um canal único "Lembretes".
- **Recomendo (a):** permite silenciar um tipo sem perder o outro; custo zero.

### L9 — Destino do toque na notificação individual
Q111 (agrupada → Briefing) e Q117 (quantitativo → sheet) não cobrem o toque no lembrete de hábito binário nem no de tarefa.
- (a) Hábito binário → Briefing; tarefa → tela de edição da tarefa.
- (b) Os dois → Briefing.
- **Recomendo (a):** a tarefa precisa de contexto (prazo, subtarefas); o hábito binário se resolve no card do Briefing.

### L10 — Forma do aviso de negação e novo pedido
Q115 fixa "uma vez por instalação" + item em Ajustes, mas não onde o aviso aparece nem se o app volta a pedir ao configurar o próximo lembrete (o Android permite um segundo diálogo antes de bloquear).
- (a) Aviso inline logo após a negação, no próprio formulário (faixa discreta com "Abrir ajustes"); o app não volta a pedir sozinho — só pelo item de Ajustes.
- (b) Faixa dispensável no Briefing; pedir de novo no próximo lembrete uma única vez.
- **Recomendo (a):** contexto imediato e sem insistência, em linha com a política anti-aversão do produto.

### L11 — Logout e troca de conta
Não definido o que acontece com notificações agendadas ao sair ou trocar de conta (REQ-SYN-016 preserva pendências, mas lembretes expõem títulos da conta anterior).
- (a) Logout e troca de conta cancelam todas as notificações da conta; ao entrar, o planejador agenda as da conta ativa. Resposta a notificação antiga de outra conta é ignorada.
- (b) Manter os lembretes da conta anterior até expirarem.
- **Recomendo (a):** evita expor dado de uma conta na sessão de outra e ação aplicada à conta errada.

### L12 — `day_key` da ação rápida
spec/02:195 (edge 2) calcula o `day_key` no momento do toque; um lembrete de ontem ainda na bandeja marcaria hoje.
- (a) `day_key` = dia lógico lembrado (vem nos dados da notificação), se dentro da janela retroativa de 7 dias (REQ-HAB-006); fora dela, no-op.
- (b) `day_key` = dia lógico do momento da ação (edge 2 literal).
- **Recomendo (a):** a notificação diz respeito a um dia; marcar outro dia por engano altera ofensiva e XP.

### L13 — Concluir pela notificação tarefa com subtarefas abertas
Q203 (spec/03:52) exige diálogo "Concluir todas / Só a tarefa / Cancelar", impossível na ação rápida.
- (a) Sem ação rápida quando a tarefa tem subtarefas abertas no agendamento; toque abre a edição (como Q117 para quantitativo).
- (b) Ação rápida conclui só a tarefa.
- (c) Ação rápida conclui todas.
- **Recomendo (a):** não decide pela pessoa nem cria um caminho que contorna Q203.

### L14 — Registro da origem `notification`
spec/02:137 e spec/00:81 pedem `source=notification`, mas o físico do M1 (`habit_binary_facts`, V1:46–52) não tem coluna de origem e `habit.mark` não tem campo `source`. Para tarefa não há origem no spec.
- (a) V11 (ou V10) acrescenta `habit_binary_facts.source` (`manual`/`notification`, default `manual`) e `source` opcional em `habit.mark`; tarefa sem origem.
- (b) Não persistir a origem nesta fatia; registrar a divergência no spec/00 até haver consumidor (assistente, fatia 9, trará `assistant_text`/`assistant_voice`).
- **Recomendo (a):** o spec pede explicitamente; é aditivo e barato, e a fatia 9 só acrescenta valores ao CHECK.
