# spec/03 — Módulo Tarefas

**Prioridade:** P0 (Fase 1).

**Posicionamento honesto:** este é o módulo com a concorrência mais dura do mercado (Todoist, TickTick, Things). Não vamos vencer em funcionalidade. A única vantagem defensável é **entrada por voz em 3 segundos** e a integração com hábitos e XP. Por isso: v1 deliberadamente enxuto. Não implemente filtro avançado, visão kanban, linguagem natural de data no campo de texto, nem colaboração.

**Decisões de 15/11/2026:** Q94–Q108, Q110, Q113 e Q114 (G14–G28, G30, G33 e G34 do [inventário de lacunas](../.scratch/fase1-fatias/lacunas.md)) estão incorporadas abaixo, assim como Q193–Q209 (G113–G129, lacunas do plano da fatia de Tarefas). O schema correspondente (`task_series`, `due_date`, `generated_untouched`, etiquetas) é definido em `specs/00-modelo-de-dados.md`; os tipos de sync, em `specs/06-sincronizacao.md`.

**Hábito × tarefa recorrente (PRD Q4):** Q100 (15/11/2026) — hábito e tarefa recorrente sobre o mesmo assunto coexistem **sem aviso** na v1. Reavaliar com o uso real.

---

## 1. Requisitos

### REQ-TAR-001 — Criar tarefa
**Critérios de aceite**
- Criação rápida: campo único de título + botão salvar, em ≤ 2 toques desde o Briefing
- Título é o único campo obrigatório
- Criada sem prazo, a tarefa vai para "Sem data"
- Funciona offline
- Q205 (15/11/2026): o card "Tarefas de hoje" do Briefing está sempre presente, com o campo de criação rápida, mesmo sem tarefas devidas (spec/08)

### REQ-TAR-002 — Edição da tarefa
Campos: título, notas, importante, prazo (data + hora opcional), lembrete (REQ-TAR-010), etiquetas, recorrência, subtarefas.

**Mudanças de 29/12/2026 (valem para a tela nova; o app muda quando ela for implementada, conforme [fluxo de telas](../docs/design/fluxo-de-telas.md)):**
- Q365: "Importante" liga e desliga com um toque e substitui as quatro prioridades na tela. Grava `priority = high`; desligar grava `none`
- Q366: o campo de status sai da tela. A tarefa está aberta ou feita; "Em andamento" e "Cancelada" deixam de ser escolhidas ali. Tarefa já cancelada continua em Concluídas com o rótulo "Cancelada" (Q202), e as séries continuam usando os status internos
- Q367: a tarefa salva sozinha ao fechar a folha. Substitui a confirmação de saída com alterações pendentes
- Q368: excluir tarefa que não se repete é na hora, sem confirmação, com desfazer por 6 segundos. Tarefa que se repete continua perguntando. Substitui a confirmação e os 5 segundos abaixo; a regra de sync de Q98 vale para os 6 segundos
- Q369: a mesma folha mostra e edita. Não há tela de edição separada
- Q373: tarefa já gravada com prioridade baixa ou média aparece sem marca e, na ordem da lista, conta como não importante; `doing` aparece como aberta. Nada muda no banco. O assistente deixa de oferecer prioridade baixa, média e "Em andamento" e usa só "Importante"

**Critérios de aceite** (texto anterior; os pontos acima prevalecem na tela nova)
- Alteração de status é possível direto da lista, sem abrir a edição. Q97 (15/11/2026): a troca rápida na lista alterna apenas aberta (`todo`) ↔ concluída (`done`); `doing` e `canceled` só são escolhidos na edição. Tarefa em `doing` mostra um indicador dentro do seu grupo de prazo
- Saída sem salvar com alterações pendentes pede confirmação
- Excluir pede confirmação e oferece desfazer por 5 segundos. Q98 (15/11/2026): durante esses 5 segundos a exclusão fica só no aparelho e não entra na fila de sync; desfazer cancela sem nenhum envio. Ao fim da janela, a exclusão entra na fila normalmente
- Excluir ou cancelar uma tarefa concluída segue a regra de XP de REQ-TAR-004 (Q95)
- Q201 (15/11/2026): notas com no máximo 5.000 pontos de código

### REQ-TAR-003 — Listagem e agrupamento
**Critérios de aceite**
- Grupos padrão: Atrasadas, Hoje, Amanhã, Próximos 7 dias, Sem data. Q223 (16/11/2026): a ordem é Atrasadas, Hoje, Amanhã, Próximos 7 dias (hoje+2 … hoje+7), Mais tarde (> hoje+7), Sem data
- Os grupos usam a data civil no fuso do perfil e mudam à meia-noite local; não esperam a virada do dia lógico de hábitos/XP (R4-Q18)
- "Atrasadas" aparece **primeiro** e com destaque, mas sem cor de alarme agressiva
- Concluídas saem da lista principal e ficam em aba própria dos últimos 30 dias
- Q202 (15/11/2026): tarefa `canceled` sai da lista principal e aparece na aba Concluídas com o rótulo "Cancelada" pelos mesmos 30 dias
- Na tela nova (Q365, 29/12/2026), "prioridade" nos critérios desta seção significa importante ou não; só a bandeira de Importante aparece na linha
- Ordenação dentro do grupo: prioridade, depois horário, depois `sort_order` manual. Q224 (16/11/2026): na mesma prioridade, tarefas com hora vêm primeiro, pelo instante; as sem hora vêm depois, por `sort_order`
- Q339 (17/12/2026): abaixo do status, a linha mostra numa linha discreta o prazo, a prioridade e as etiquetas. Nos grupos Hoje e Amanhã o prazo mostra só a hora, porque o grupo já diz o dia; nos demais, DD/MM e a hora, se houver. Prioridade "Nenhuma" e a falta de etiqueta não aparecem
- Reordenação por arrastar persiste em `sort_order`. Q207 (15/11/2026): arrastar só entre tarefas do mesmo grupo, mesma prioridade e mesmo horário; fora disso o arrasto é recusado com háptico leve. Q234 (16/11/2026): com filtro por etiqueta ativo, o arrastar fica desligado. Q236 (16/11/2026): tarefa na janela de desfazer de 5 s fica fora da busca, do arrastar e do lote

### REQ-TAR-004 — Conclusão
**Critérios de aceite**
- Marcar concluída gera `xp_event` de `source_type=task_completion`, respeitando o teto diário
- Desmarcar em até 24h reverte o XP (`reverted_at`); depois de 24h o XP fica
- Q95 (15/11/2026): excluir ou cancelar uma tarefa concluída reverte o XP se ocorrer em até 24 h de `completed_at`; depois disso, o XP é preservado. `canceled` **nunca** concede XP
- Q96 (15/11/2026): a janela de 24 h conta a partir do `completed_at` registrado pelo cliente (a janela de 10 s de REQ-GAM-006 usa `created_at`/`completed_at` do cliente). O servidor recusa `created_at`/`completed_at` no futuro. Q263 (21/11/2026): até 5 min à frente do instante de aceite é tolerado como relógio do aparelho levemente adiantado e gravado como o próprio aceite (`min(cliente, aceite)`); acima disso continua recusado. O `dayKey` da conclusão continua conferido contra o `completedAt` enviado pelo cliente. Q272 (21/11/2026): reabrir uma tarefa concluída por edição (para `todo`/`doing`) e excluir uma tarefa concluída seguem a mesma regra, e Q273 (21/11/2026) inclui cancelar uma tarefa concluída (`done → canceled`); o instante da reversão de XP é `min(cliente, aceite)`. Q265 (21/11/2026): a mesma regra vale para pular (`task.skipOccurrence`), cancelar ocorrência (`task.patch`) e desfazer (`task.uncomplete`): acima de 5 min à frente, recusa; a data civil da sucessora sai do instante do aparelho; o instante gravado é `min(cliente, aceite)`
- Q196 (15/11/2026): a janela de 24 h é ancorada no `completed_at` da conclusão que gerou a concessão, não no de uma reconclusão posterior. XP preservado após 24 h fica definitivo
- Concluir novamente após reversão restaura a concessão original, com o mesmo valor e dia e sem novo consumo do teto (REQ-GAM-003a). Se o XP não foi revertido, concluir novamente não acrescenta nada
- Q197 (15/11/2026): o custo dobrado de conclusão em < 10 s (REQ-GAM-006) precisa caber inteiro no teto do módulo; senão a decisão é `limit_reached` (REQ-GAM-002a)
- Concluir tarefa-pai com subtarefas abertas pergunta se deve concluir todas. Q203 (15/11/2026): opções "Concluir todas" / "Só a tarefa" / "Cancelar"; desmarcar o pai não reabre as subtarefas; concluir todas as subtarefas não conclui o pai
- Concluir ocorrência de tarefa recorrente gera a próxima (REQ-TAR-005)
- Exceção para desmarcar ocorrência recorrente: verificar REQ-TAR-005b antes de reabrir a tarefa ou reverter seu XP; a existência de trabalho posterior pode impedir o desfazer

### REQ-TAR-005 — Recorrência
Suporte a subconjunto de RRULE: `FREQ=DAILY|WEEKLY|MONTHLY`, `INTERVAL`, `BYDAY`, `BYMONTHDAY`, `COUNT`, `UNTIL`.

Q208 (15/11/2026): `BYDAY` só com `WEEKLY` e sem ordinais (`2TU`, `-1FR` são rejeitados); `MONTHLY` só por `BYMONTHDAY` (ou dia da âncora); `WKST=MO` fixo. O editor oferece Diária / Semanal (dias) / Mensal (dia), intervalo e fim (nunca, após N, até data).

**Modelo da série (Q101, 15/11/2026):** a série é a entidade `task_series` (rrule, âncora, `until`/`count`, `ended_at`). As ocorrências ficam em `tasks` com `series_id` + `series_position`, com `UNIQUE (series_id, series_position)`. `COUNT` é comparado com a posição. Esse modelo substitui `recurrence_parent_id`. Colunas e constraints em `specs/00-modelo-de-dados.md`.

**Critérios de aceite**
- Recorrência é **por conclusão, não por materialização em massa**: existe **no máximo uma ocorrência aberta** por série. Ao concluir, a próxima elegível é gerada se a regra ainda permitir; série encerrada pode ter zero. Isso evita gerar centenas de linhas e evita a lista entupida de futuro
- Q104 (15/11/2026): a sucessora herda título, notas, prioridade, etiquetas, hora do prazo e subtarefas (reabertas). Mudanças feitas com "só esta" numa ocorrência não se propagam para as sucessoras. Q193 (15/11/2026): a herança vem dos campos-modelo de `task_series` (título, notas, prioridade, etiquetas, hora do prazo, subtarefas-modelo); "esta e as próximas" atualiza o modelo, "só esta" só a ocorrência
- Q194 (15/11/2026): `task.complete` leva o `successorTaskId` e os IDs das subtarefas copiadas, gerados no cliente, para projetar a sucessora offline. Se outro aparelho já gerou a mesma posição, a conclusão é `reconciled`: a sucessora local é trocada pela canônica e operações pendentes sobre o ID local viram rejeição recuperável (REQ-SYN-017)
- Q105 (15/11/2026): recorrência criada em tarefa sem prazo ancora em hoje (só data); a âncora é editável no formulário
- Q222 (16/11/2026): âncora que não casa com a regra não é erro: a posição 1 é a primeira data ≥ âncora que casa com a regra, e o prazo da ocorrência aberta passa a ser essa data (mesma hora local, se houver). A série guarda essa data como âncora. Regra sem nenhuma data a partir da âncora (`UNTIL` antes da primeira) é `validation_failed`
- Editar uma ocorrência pergunta: "só esta" ou "esta e as próximas". Q103 (15/11/2026): "só esta" altera apenas a ocorrência aberta. "Esta e as próximas" **divide a série**: a série antiga é encerrada antes da posição atual; uma nova série começa nessa ocorrência com a regra editada e o `COUNT` restante
- Q106 (15/11/2026): excluir uma ocorrência recorrente oferece duas opções: **"Pular esta"** consome a posição sem XP e gera a próxima; **"Excluir a série"** encerra a série
- Q177 (15/11/2026): a ocorrência pulada fica com `status = skipped` e a posição preservada; não conta como concluída, não aparece em "Concluídas" e não gera XP
- Q238 (16/11/2026): "Pular esta" tem desfazer de 5 s como a exclusão (Q98): a ocorrência fica oculta só no aparelho e nada entra na fila; ao fim da janela enfileira `task.skipOccurrence` com o instante do toque
- Q237 (16/11/2026): cancelar a ocorrência aberta de uma série gera a próxima, como "pular esta". Reabrir uma ocorrência `done` ou `canceled` (para `todo`/`doing`, por `task.uncomplete` ou `task.patch`) segue REQ-TAR-005b: retira a sucessora intocada ou é recusado com `successor_in_use`; a série nunca fica com duas ocorrências abertas (correção de 20/11/2026, issue 10). Q240 (20/11/2026): `done → canceled` mantém a sucessora; a regra de retirar ou recusar vale só ao reabrir para `todo`/`doing`
- Q242 (20/11/2026): "esta e as próximas" (`series.split`) é uma edição da sucessora. Depois dele, desfazer a conclusão da ocorrência anterior (ou reabri-la) é recusado com `successor_in_use` e explicação, como em REQ-TAR-005b. Q243 (20/11/2026): o split fica registrado em `task_series.end_reason`
- Q245 (21/11/2026): uma série já encerrada com "Não repete" (`end_reason = ended`) que depois sofre split passa a `end_reason = split`, porque vale o último encerramento; o desfazer da anterior passa a ser recusado (REQ-TAR-005b).
- Q241 (20/11/2026): concluir uma ocorrência `canceled` que já tem sucessora marca `done` com XP normal e não gera nova sucessora; a série continua com uma ocorrência aberta
- Q266 (21/11/2026): o mesmo vale para uma ocorrência `skipped` que recebe `task.complete` de outro aparelho offline (corrida pular × concluir): marca `done` com XP normal, sem nova sucessora
- Excluir a série exige confirmação explícita e informa quantas ocorrências concluídas serão preservadas no histórico
- Ocorrência não concluída **não** acumula: se o usuário some por 10 dias numa tarefa diária, ele volta e encontra **uma** ocorrência atrasada, não dez
- `FREQ=MONTHLY;BYMONTHDAY=31` em fevereiro cai no **último dia do mês**, nunca pula o mês

### REQ-TAR-005a — Limite de ocorrências e datas puladas
Aceito em R5-Q19: `COUNT` conta as posições previstas no calendário, inclusive aquelas puladas por estarem vencidas. Não representa uma quantidade garantida de conclusões. Cinco ocorrências previstas de segunda a sexta continuam limitadas a essas cinco posições se a primeira for concluída apenas na quinta; a série não se prolonga para compensar terça e quarta. Preservar a regra já existente de calcular a próxima pela data prevista e pular vencidas. Uma posição pulada não é tarefa concluída e não gera XP.

### REQ-TAR-005b — Desfazer conclusão com sucessora existente
Aceito em R5-Q20 como exceção à regra geral de desmarcar:

- Se a sucessora gerada continua sem intervenção do usuário, desfazer retira essa sucessora e reabre a ocorrência anterior. A série continua com no máximo uma ocorrência aberta
- Se a sucessora já foi editada, concluída ou recebeu outra intervenção do usuário, impedir o desfazer e explicar o motivo. Não apagar trabalho posterior nem reverter o XP da anterior por uma operação recusada
- Geração, sincronização e reagendamento automáticos, por si, não são intervenção do usuário. Q102 (15/11/2026): a sucessora nasce com `generated_untouched = true`; qualquer mutação do usuário limpa a marca definitivamente. O desfazer da anterior só é aceito se o servidor ainda vê a marca na sucessora
- Q271 (21/11/2026): o aparelho decide o desfazer pela mesma regra do servidor: a primeira ocorrência posterior não livre (inclusive excluída, conhecida pelo tombstone com `seriesId`/`seriesPosition`) ou o split recusam; sem nenhuma das duas, o desfazer é o comum
- Se o uso da sucessora em outro aparelho só aparecer na reconciliação, aplicar a rejeição recuperável de REQ-SYN-017 e incorporar o estado canônico, sem aparentar que o desfazer foi aceito
- Quando o desfazer for permitido, manter a regra de XP: em até 24h, reverter; depois de 24h, preservar. Refazer restaura a concessão original quando houver reversão, sem novo consumo do teto
- Retirar a sucessora como parte deste desfazer é uma transição da série, distinta de excluir explicitamente uma tarefa. Q195 (15/11/2026): a retirada grava `tasks.withdrawn_at` (sem tombstone nem `sync_deleted_ids`); refazer restaura a mesma linha, ID e posição, ainda `generated_untouched`. Repetir envios ou refazer a conclusão não pode duplicar uma posição da série

O teste de concorrência deve cobrir desfazer a anterior enquanto outro aparelho edita/conclui a sucessora, com reconciliação do estado e do XP correspondente.

### REQ-TAR-006 — Prazo, hora e fuso
**Critérios de aceite**
- Q94 (15/11/2026): prazo sem hora é `tasks.due_date` (`date`); prazo com hora é `tasks.due_at` (`timestamptz`). No máximo um dos dois é preenchido (CHECK). `due_is_all_day` é derivado (verdadeiro quando há `due_date`), não é fonte da verdade
- Prazo sem hora (`due_is_all_day = true`) significa uma data civil, sem instante associado; a notificação sai às 09:00 locais. A tarefa passa a atrasada quando essa data termina, à meia-noite local, se ainda estiver aberta
- Com hora definida, a notificação sai **no horário, com tolerância de alguns minutos**. Q114 (15/11/2026): o Android usa alarme inexato, sem a permissão `SCHEDULE_EXACT_ALARM`
- Prazo **com hora** representa um instante armazenado em UTC (`due_at`), exibido e agendado no fuso do perfil; ao mudar de fuso, preservar o instante
- Q270 (21/11/2026): hora inexistente por salto de horário de verão avança pela duração do salto (02:30 → 03:30, padrão `ZonedDateTime`), no prazo digitado e na hora do prazo das ocorrências de série; hora repetida usa a primeira ocorrência
- Prazo **sem hora** preserva a data escolhida (`due_date`) após mudança de fuso. Não converter uma meia-noite UTC em outra data local
- Mudança de fuso reagenda as notificações: às 09:00 na data civil para prazo sem hora; no instante preservado para prazo com hora
- À 00h30 de sexta, uma tarefa sem hora com prazo quinta já está atrasada; concluir essa tarefa nesse momento pode contar XP no dia lógico de quinta se a virada for às 04h. Prazo e dia de contabilização são conceitos distintos (R4-Q18)

### REQ-TAR-007 — Subtarefas
Um nível apenas, até 50 subtarefas por pai (Q201 (15/11/2026)). Progresso da pai mostra "2/5". Q269 (21/11/2026): subtarefas canceladas (e puladas) saem do total: 2 feitas de 5 com 1 cancelada mostra "2/4". Subtarefa não tem prazo próprio nem gera XP individual (evita farming).

Q108 (15/11/2026): subtarefa é uma linha de `tasks` com `parent_id` apontando para a pai (um nível, sem prazo, sem XP e sem lembrete — Q113).

Q178 (15/11/2026): excluir a tarefa-pai exclui as subtarefas em cascata. A confirmação informa "e N subtarefas", e o desfazer de 5 s restaura a pai e todas as subtarefas.

### REQ-TAR-008a — Expressão matemática no texto
Expressão entre `=` no título é avaliada e o resultado exibido ao lado: "comprar tinta =3*89,90" mostra 269,70.

**Critérios de aceite**
- O texto original é preservado; o resultado é exibido, não substituído
- Suporta `+ - * / ( )`, vírgula ou ponto como decimal
- Expressão inválida não quebra nada: mostra o texto como está, sem erro
- Avaliação é **local e sem `eval`** — parser restrito, porque título de tarefa é entrada do usuário
- Q200 (15/11/2026): a expressão vai do primeiro `=` até o próximo `=` ou o fim do título; só a primeira é avaliada. `.` e `,` são separadores decimais (um por número), sem separador de milhar. Divisão por zero = inválida. Resultado em pt-BR: inteiro sem casas, não inteiro com 2 casas ("269,70"). Q225 (16/11/2026): o resultado também não tem separador de milhar ("12500", "1234567,89")

### REQ-TAR-008 — Etiquetas
Criar, renomear, cor, filtrar por uma etiqueta. Excluir etiqueta remove a associação, nunca as tarefas.

Q201 (15/11/2026): nome com 1–40 caracteres, único entre etiquetas ativas pela normalização `title_key` dos hábitos; cor escolhida entre os tokens da paleta (`colorToken`, spec/11); até 20 etiquetas por tarefa.

Q108 (15/11/2026): etiqueta é entidade própria (`tags`). A associação `task_tags` trafega como o conjunto de IDs de etiquetas no patch da tarefa e é resolvida por LWW desse campo.

### REQ-TAR-008b — Sincronização de tarefas, séries e etiquetas
Q107 (15/11/2026): extensão **aditiva** do contrato de sync, sem `/v2`, no mesmo padrão dos hábitos (idempotência, revisão, LWW por campo, exclusão vence). Detalhe dos envelopes em `specs/06-sincronizacao.md`.

**Critérios de aceite**
- Comandos de push: `task.create`, `task.patch`, `task.complete`, `task.uncomplete`, `task.delete`, `task.skipOccurrence`, `series.split`, `series.end`, `tag.create`, `tag.patch`, `tag.delete`
- Tipos de pull: `task`, `taskSeries`, `tag`
- `sync_deleted_ids` aceita `task` e `tag`, além de `habit`
- Reenviar o mesmo comando não altera o resultado; edição concorrente de campos distintos é preservada (§3, edge case 9); exclusão vence edição (edge case 10)
- Q206 (15/11/2026): sem protocolo novo. O deploy da fatia sobe `app_compatibility.min_supported_version`, e builds antigos que não conhecem os kinds novos recebem 426 (atualização obrigatória, REQ-SYN-014) Q262 (21/11/2026): também sobe quando o deploy acrescenta campos a kinds de sync existentes, para um app antigo não regravar a entidade perdendo os campos novos.

### REQ-TAR-009 — Busca
Busca por título, notas e nome de etiqueta (Q268, 21/11/2026), com resultado em ≤ 200 ms sobre 5.000 tarefas (índice local).

Q204 (15/11/2026): a busca cobre todas as tarefas não excluídas, inclusive concluídas de qualquer idade, canceladas, puladas e subtarefas (exibidas com o pai). O índice local de texto normalizado usa FTS5 se o `expo-sqlite` empacotado suportar; é representação somente local (spec/00 §13.7).

Q231 (16/11/2026) e Q267 (21/11/2026): resultados com as abertas primeiro, em ordem alfabética; depois concluídas, canceladas e puladas juntas, num bloco único em ordem alfabética. Q232 (16/11/2026): resultado fora da lista e da aba de 30 dias abre só para leitura. Q233 (16/11/2026): com texto na busca, o filtro por etiqueta fica oculto e volta ao limpar.

### REQ-TAR-010 — Lembretes locais
Mesmas regras gerais do REQ-HAB-008 (orçamento global de 64 pendentes, reagendamento ao abrir o app, ação rápida de concluir pela notificação sujeita à spike REQ-HAB-008b).

**Critérios de aceite**
- Q113 (15/11/2026): tarefa com prazo notifica **por padrão** — às 09:00 locais para prazo só com data; no horário do prazo (com a tolerância de REQ-TAR-006, Q114) para prazo com hora. A edição tem o toggle "Lembrete" para desligar
- Subtarefas não notificam (Q113)
- Q110 (15/11/2026), revisada por Q276 (22/11/2026): o teto global é 64. Hábitos têm teto de 40 e tarefas podem ocupar 24 mais a sobra de hábitos. Entre tarefas, agendar por proximidade do prazo, com desempate por prioridade
- Ação rápida "concluir" pela notificação: conforme a spike REQ-HAB-008b redefinida para Android (Q109); se falhar, a ação abre o app e registra a conclusão na abertura. Q258 (21/11/2026): tarefa com subtarefas abertas **não** tem ação rápida (não contorna o diálogo de Q203); o toque abre a edição
- Q254 (21/11/2026): o toque no lembrete de tarefa abre a tela de edição. Q252 (21/11/2026): título = nome da tarefa, corpo = prazo, visível na tela bloqueada (revisto por G264 no fim deste item); textos redigidos pelo agente e aprovados por Pedro. Q253 (21/11/2026): canal Android "Tarefas". G264/Q344 (19/12/2026): a tela bloqueada segue a configuração do Android. Os canais de hábitos e tarefas passam a `PRIVATE`, com ids novos (`habits-private`, `tasks-private`), porque o Android não muda a visibilidade de um canal já criado; os canais antigos `habits`/`tasks` são apagados e os lembretes ainda agendados neles são agendados de novo. O `expo-notifications` não oferece versão pública da notificação, então o texto genérico "Lembrete do Ritmo" não é usado: quando a pessoa esconde conteúdo sensível, o Android mostra só o app.
- Q251 (21/11/2026): lembretes de tarefa nunca são agrupados; o excedente ao orçamento fica para o reagendamento seguinte
- Q260 (21/11/2026): só instantes futuros são agendados (tarefa já atrasada não renotifica) e só a ocorrência aberta de uma série notifica
- Q255/Q256 (21/11/2026): aviso de negação inline com "Abrir ajustes", sem novo pedido automático; logout e troca de conta cancelam todas as notificações da conta (spec/02 REQ-HAB-008)
- O silêncio noturno (REQ-GAM-021) não se aplica a lembretes de tarefa (Q116)
- Q191 (15/11/2026): como o lembrete de tarefa é ligado por padrão, salvar a primeira tarefa com prazo conta como "configurar o primeiro lembrete" de Q115. Antes do diálogo do sistema, o app mostra um sheet explicativo do valor da notificação. Negar não bloqueia o salvamento da tarefa

## 2. Estados de tela

| Estado | Comportamento |
|---|---|
| Carregando | skeleton de 3 linhas |
| Vazio total | ilustração + "criar primeira tarefa" |
| Tudo concluído hoje | mensagem de conclusão do dia — este é o momento de reforço positivo, use-o. Q209 (15/11/2026): vale quando não há tarefa aberta em Atrasadas e Hoje e pelo menos uma foi concluída hoje (data civil do perfil); sem conclusão hoje e sem tarefas, vale "Vazio total" ou a lista dos próximos grupos |
| Muitas atrasadas (>20) | oferecer ação em lote "reagendar todas para hoje". Q199 (15/11/2026): prazo só com data → hoje; prazo com hora → mesmo horário hoje; em ocorrência recorrente conta como "só esta" e intervenção do usuário (limpa `generated_untouched`). Q235 (16/11/2026): com filtro ativo, reagenda só as atrasadas visíveis ("reagendar estas N"); sem filtro, todas |

Q99 (15/11/2026): as telas de Tarefas (lista, edição, concluídas e ação em lote) são compostas com os componentes Ritmo-App existentes (spec/11), sem definição visual nova. A aprovação é por screenshot do emulador antes do merge da fatia.

## 3. Edge cases mapeados

1. Tarefa criada com prazo no passado → aceita, entra direto em "Atrasadas"
2. Tarefa recorrente concluída **antes** do prazo → a próxima ocorrência é calculada a partir da **data prevista**, não da data de conclusão (senão a série "anda" sozinha)
3. Tarefa recorrente com prazo passado concluída hoje → próxima calculada da data prevista, com skip das ocorrências vencidas para não gerar cascata; posições puladas consomem `COUNT` (REQ-TAR-005a). Q198 (15/11/2026): vencida = data civil anterior a hoje; uma diária às 08:00 de ontem concluída hoje às 10:00 gera a de hoje (mesmo com o horário já passado)
4. Subtarefa de uma tarefa recorrente → resetam junto com a nova ocorrência (reabertas na sucessora, Q104)
5. Concluir e desfazer repetidamente → uma única concessão original; quando houver reversão, refazer restaura essa concessão, sem ganho adicional nem novo consumo do teto (REQ-GAM-003a)
6. 500 tarefas atrasadas → lista virtualizada, ação em lote disponível
7. Título com 2.000 caracteres → limite de 500 com contador visível
8. Emoji e acento no título e na busca → normalização de acento na busca (busca por "reuniao" acha "reunião")
9. Edição simultânea em dois aparelhos → preservar alterações em campos independentes (ex.: título e prazo). No mesmo campo concorrente, prevalece a última alteração aceita pelo servidor (REQ-SYN-010a); retry não é nova edição
10. Tarefa excluída em um aparelho e editada em outro → **exclusão vence** sempre
11. "Editar esta e as próximas" numa série com lembrete → os lembretes das ocorrências futuras precisam ser recalculados junto; lembrete órfão apontando para a regra antiga é bug
12. Tarefa concluída pela ação da notificação enquanto o app está fechado → mesmo limite e mesma spike do REQ-HAB-008b
13. Desfazer conclusão recorrente cuja sucessora já foi usada → impedir com explicação e preservar o trabalho posterior; se intocada, retirar sucessora e reabrir anterior (REQ-TAR-005b)
14. Exclusão desfeita dentro dos 5 s → nada foi enviado ao servidor; outro aparelho nunca vê a tarefa sumir (Q98)
15. "Pular esta" numa série com `COUNT` → a posição pulada consome o `COUNT` sem XP (REQ-TAR-005a, Q106)
16. Hábito e tarefa recorrente com o mesmo assunto ("academia") → coexistem sem aviso na v1 (PRD Q4, Q100)

## 4. Fora de escopo neste módulo

Kanban, gráfico de Gantt, dependência entre tarefas, atribuição a outra pessoa, anexo de arquivo, comentário, parsing de data em linguagem natural no campo de título (isso é papel do assistente, ver spec/05), integração com calendário externo.
