# spec/02 — Módulo Hábitos

**Prioridade:** P0 (Fase 1). É o módulo que valida a engine de gamificação.

**Decisões de 15/11/2026:** Q109–Q112, Q115–Q117 e Q127–Q137 (G29–G32, G35–G37 e G47–G57 do [inventário de lacunas](../.scratch/fase1-fatias/lacunas.md)) estão incorporadas abaixo. O schema correspondente (`habit_contributions`, `habit_rules`, `archived_at`, novos status) é definido em `specs/00-modelo-de-dados.md`; os tipos de sync, em `specs/06-sincronizacao.md`. Decisões de 21/11/2026 da fatia 8 (Q246–Q260, rodada 16 do inventário) estão em REQ-HAB-008.

---

## 1. Diferença conceitual entre Hábito e Tarefa

Esta distinção precisa ficar clara na UI, senão o usuário se perde (Q4 do PRD):

| | Hábito | Tarefa |
|---|---|---|
| Natureza | comportamento repetido, sem fim | item que termina |
| Pergunta | "fiz hoje?" | "já fiz?" |
| Não fazer | quebra ofensiva | fica atrasada |
| Histórico | interessa a série inteira | interessa só o fim |

Regra de UI: hábito **nunca** aparece na lista de tarefas, e tarefa recorrente **não** tem ofensiva.

## 2. Tipos de hábito

- `binary` — fiz / não fiz. Ex.: "meditar"
- `quantitative` — meta numérica no dia. Ex.: "beber 2L de água". `done` quando a soma das contribuições vigentes (`habit_contributions`) atinge a meta vigente naquele dia lógico; `partial` abaixo disso (REQ-HAB-005, Q127)
- `negative` — sucesso é *não* fazer. Ex.: "não fumar". Marca-se "resisti hoje" (status `resisted`) ou "tive uma recaída" (status `relapse`); não marcar até o fim do dia **não** quebra a ofensiva automaticamente (ver REQ-HAB-012, Q133)

## 3. Requisitos

### REQ-HAB-001 — Criar hábito
Como usuário, quero criar um hábito com título, tipo, agenda e lembretes, para acompanhá-lo diariamente.

**Critérios de aceite**
- Dado que estou na tela de hábitos, quando toco em "novo hábito", então vejo formulário com título (obrigatório), tipo, ícone, cor, agenda e lembretes
- Dado que escolhi tipo `quantitative`, então os campos meta e unidade tornam-se obrigatórios
- Dado que salvei, então o hábito aparece no card do Briefing se hoje for um **dia devido**
- Dado que estou offline, quando salvo, então o hábito aparece imediatamente e sincroniza depois
- Título vazio ou só espaços: botão salvar desabilitado
- Q112 (15/11/2026): lembretes são opcionais — `reminder_times` começa vazio, aceita até 3 horários e sincroniza por LWW do campo

### REQ-HAB-002 — Agendas suportadas
`daily`, `weekdays` (dias específicos), `times_per_week` (N vezes por semana, sem dia fixo), `interval` (a cada N dias).

**Critérios de aceite**
- Dado agenda `weekdays` = [1,3,5], quando é domingo, então o hábito **não** aparece no Briefing e **não** quebra ofensiva
- Dado agenda `times_per_week` = 3 e já registrei 3 vezes na semana, então o hábito aparece como "meta da semana cumprida" e registros extras são aceitos mas **não** dão XP adicional
- Q132 (15/11/2026): hábito `times_per_week` aparece no Briefing **todo dia** até a cota da semana ser cumprida; depois aparece recolhido como "meta da semana cumprida". Dia sem registro nesse hábito **nunca** é exibido como folga
- Q131 (15/11/2026): `interval` (a cada N dias) é ancorado no `effective_day_key` da regra vigente (REQ-HAB-007a) e fixo no calendário: registrar fora do dia devido não desloca os próximos dias devidos
- Q277 (06/12/2026): `interval` aceita N inteiro de **2 a 365** dias. A agenda `daily` cobre um dia.
- Semana começa na **segunda-feira**
- Q279 (06/12/2026): um hábito semanal recém-criado aceita registros e pode conceder XP na primeira semana parcial. A avaliação da meta para ofensiva e marcos começa na primeira semana lógica completa.
- Q280 (06/12/2026): os primeiros N cumprimentos válidos elegíveis a XP são selecionados pela ordem de aceite no servidor. Um retroativo recebido depois preserva as concessões existentes.
- Q284 (06/12/2026): desfazer um cumprimento semanal que deu XP reverte a concessão e conserva a vaga vinculada ao cumprimento original. Refazer restaura a mesma concessão conforme REQ-GAM-003a. Registros extras continuam sem promoção a XP.
- Q286 (08/12/2026): `times_per_week` aceita N inteiro de **1 a 6**. Sete vezes por semana fica com a agenda `daily`.
- Q289 (08/12/2026): com a cota cumprida, o item recolhido do Briefing mostra o progresso da semana (ex.: 3/3) e continua tocável para registrar ou desfazer o dia de hoje. O registro extra é aceito sem XP.

### REQ-HAB-003 — Card de hábitos no Briefing
Não existe uma "tela Hoje" separada: os hábitos devidos hoje aparecem como **card dentro do Briefing** (spec/08), que é a home do app. Existe também uma tela de gestão de hábitos (lista completa, arquivados, histórico), mas ela não é a tela de uso diário.

O card mostra os hábitos devidos hoje, o estado de cada um, a ofensiva e o progresso do dia, e é marcável no próprio card. Q136 (15/11/2026): o card registra **só o dia de hoje**; registro retroativo é feito pelo heatmap da tela de detalhe (REQ-HAB-006). Q261 (21/11/2026): a restrição vale só para o card; a ação rápida da notificação pode registrar o dia lembrado (Q257).

**Critérios de aceite**
- Marcar um hábito responde visualmente em ≤ 100 ms (otimista), antes de qualquer I/O
- Vazio: se não há hábito nenhum, mostro estado vazio com CTA de criação — nunca lista em branco
- Vazio contextual: se há hábitos mas nenhum é devido hoje, mostro mensagem explícita de folga, sem parecer erro

### REQ-HAB-004 — Marcar hábito como feito
**Critérios de aceite**
- Dado que marco um hábito binário, então cria-se `habit_logs` com `status=done`, `day_key` do dia lógico e `source=manual`
- Dado que marco duas vezes rapidamente (toque duplo), então existe **exatamente um** cumprimento diário; a unicidade do estado ativo e a identidade lógica do cumprimento precisam garantir isso também entre aparelhos
- Dado que desmarco, então o cumprimento deixa de estar ativo **e** sua concessão de XP é revertida, sem apagar o histórico da correção
- Dado que marco offline, então o registro entra na fila e o XP é aplicado localmente na hora

### REQ-HAB-004a — Desfazer concorrente e remarcar
Aceito em R3-Q11, [ADR-017](../docs/adr/0017-reconciliacao-de-registros-e-correcoes.md).

**Critérios de aceite**
- iPhone marca e depois desmarca; Android marca o mesmo hábito/dia sem ter incorporado esse desfazer → após reconciliação, o cumprimento fica desmarcado, independentemente da ordem de chegada dos envios
- Depois de incorporar o desfazer, uma nova marcação pode restabelecer o cumprimento; isso também vale no aparelho que acabou de desfazer localmente
- Repetir o envio de qualquer uma dessas ações não muda o resultado nem cria outro cumprimento
- Remarcar restaura a concessão original de XP conforme REQ-GAM-003a
- Desfazer um cumprimento não é excluir o hábito. Esta regra não permite restaurar um hábito excluído

### REQ-HAB-005 — Registro quantitativo incremental
**Critérios de aceite**
- Dado meta 2L e registro 0,5L quatro vezes, então o `amount` acumula para 2,0 e o status vira `done` **apenas na quarta vez**
- XP é concedido **uma única vez**, quando cruza a meta — não a cada incremento
- Lançamentos independentes em aparelhos diferentes somam: 0,5 L no iPhone e 0,7 L no Android convergem para 1,2 L
- Reenviar o mesmo lançamento não acrescenta quantidade; dois lançamentos intencionais de mesmo valor continuam contando separadamente
- Desfazer o lançamento de 0,5 L retira apenas essa contribuição, preservando os 0,7 L; reenviar o desfazer não retira quantidade outra vez
- O estado diário é derivado das contribuições vigentes e da meta aplicável ao dia de destino (REQ-HAB-007a). Não resolver concorrência escolhendo um total e descartando as contribuições do outro aparelho
- Q127 (15/11/2026): XP é concedido ao cruzar a meta; se o total vigente cair abaixo dela (desfazer um lançamento), a concessão é revertida; recruzar restaura a concessão original (REQ-GAM-003a)
- Q128 (15/11/2026): o registro é feito numa sheet com campo numérico e atalho para o último valor lançado; aceita vírgula ou ponto como decimal

Semântica aprovada em R3-Q12. Representação aprovada em Q127/Q128 (15/11/2026): cada lançamento é uma linha de `habit_contributions` (id gerado no cliente, hábito, `day_key`, `amount`, `reverted_at`); o total do dia é a soma das contribuições vigentes e `done` é derivado da meta do dia. `amount` é `numeric(12,3)`; a unidade é texto livre de até 20 caracteres. O campo `habit_logs.amount` isolado não atende ao contrato.

O recorte quantitativo diário usa a folha do Briefing para adicionar valores e desfazer um lançamento de hoje. A linha do hábito mostra o total do dia e sua meta. Um lançamento válido já é atividade explícita para a ofensiva global, mesmo com meta parcial. O cumprimento e a ofensiva do próprio hábito exigem atingir a meta daquele dia. [Recorte de entrega](../.scratch/habitos-ampliados/issues/01-habitos-quantitativos-diarios.md).

### REQ-HAB-006 — Registro retroativo
Como usuário, quero marcar que cumpri um hábito ontem, porque esqueci de registrar.

**Critérios de aceite**
- Posso registrar em qualquer dia dos últimos **7 dias**; além disso, o dia fica bloqueado
- Q136 (15/11/2026): o registro retroativo é feito tocando o dia no heatmap da tela de detalhe do hábito (REQ-HAB-009); o card do Briefing só registra hoje. Q261 (21/11/2026): Q136 restringe só o card do Briefing; a ação rápida da notificação (Q257, REQ-HAB-008) é exceção explícita e registra o dia lembrado dentro desta janela de 7 dias
- Essa janela limita criar um novo retroativo; um registro feito legitimamente offline não expira por ficar mais de sete dias aguardando envio (REQ-SYN-018)
- Registro retroativo **recalcula a ofensiva** e pode restaurá-la
- Registro retroativo dá XP normal, mas conta no teto diário do `day_key` **de destino**, não do dia atual (impede farming de XP marcando 7 dias de uma vez)
- Em hábito binário com agenda `weekdays` ou `interval` (Q278, 06/12/2026), um registro retroativo em folga é aceito como atividade explícita para a ofensiva global. O registro não gera XP de cumprimento diário e não incrementa a ofensiva do hábito. A elegibilidade é avaliada pela regra vigente na data registrada.
- Q293 (09/12/2026): em hábito quantitativo, tocar um dos últimos 7 dias no heatmap abre a folha de quantidade daquele dia, com a meta vigente nele, para somar ou reverter lançamentos
- Não é possível registrar no futuro

### REQ-HAB-007 — Editar e arquivar hábito
**Critérios de aceite**
- Editar título, ícone, cor e lembrete **não** afeta histórico nem ofensiva
- Mudar a **agenda** de hábito existente preserva a avaliação de hoje e dos dias anteriores. A regra geral começa no próximo dia lógico **após aceitação pelo servidor** (R4-Q16 e R6-Q25). Mudanças que entram, saem ou alteram `times_per_week` começam na próxima segunda-feira lógica após essa aceitação (R5-Q23, mantida em Q29)
- Mudar a **meta quantitativa** de hábito existente vale a partir do próximo dia lógico após aceitação pelo servidor, preservando a meta de hoje e as anteriores (R4-Q17 e R6-Q25). Mesmo uma correção de meta digitada errada respeita essa vigência
- Depois do primeiro registro, **tipo e unidade ficam fixos** no v1 (R6-Q26). Para mudá-los, arquivar o hábito e criar outro, preservando o histórico anterior; o novo hábito começa outra série. Antes de existir histórico, permitir corrigir a configuração validando os campos relacionados (entregue na fatia de acabamento, Q321). Alterar só a meta numérica continua permitido
- Q130 (15/11/2026): mudança de tipo ou unidade é recusada (REQ-SYN-017) se, no momento da aceitação pelo servidor, já existir registro do hábito — inclusive quando o registro veio de outro aparelho. Ao receber a recusa, o app oferece arquivar o hábito e criar outro
- Q323 (13/12/2026): a correção de tipo ou unidade vale a partir do dia lógico em que o servidor a aceita, com agenda e meta novas já nesse dia. Os dias anteriores não contam para ofensiva, taxa nem Dia perfeito, como na reativação. No aparelho, o novo tipo aparece na hora, mesmo offline, e o que for registrado nele antes da aceitação continua valendo
- Q324 (13/12/2026): registro desfeito também conta como primeiro registro e fixa o tipo e a unidade. Uma recaída desfeita nos 5 s não conta, porque não chega a ser gravada (Q312)
- Q325 (13/12/2026): um hábito "Evitar" só com dias sem recaída, sem registro, pode mudar de tipo. A ofensiva recomeça; o recorde e o XP de marcos já ganhos ficam
- Q326 (13/12/2026): um registro feito no tipo ou na unidade anterior que chega depois da correção é recusado e aparece nas pendências com a explicação de que o tipo mudou (REQ-SYN-017)
- Arquivar remove do Briefing, cancela lembretes, preserva histórico e congela a ofensiva
- Q134 (15/11/2026): arquivar grava `archived_at`. A tela de gestão tem a seção "Arquivados", de onde o hábito pode ser reativado. Reativar inicia uma nova série de ofensiva e preserva o recorde. O título único vale apenas entre hábitos ativos
- Q298 (09/12/2026): reativar um hábito cujo título está em uso por outro ativo pede um novo título com aviso; só reativa com título livre
- Q299 (09/12/2026): na seção Arquivados, o hábito abre o histórico só para leitura e oferece Reativar e Excluir
- Q300 (09/12/2026): arquivar fica na edição, ao lado de Excluir, sem confirmação; a gestão mostra um aviso com Desfazer
- Q301 (09/12/2026): `habits.series_start_day_key` guarda o dia lógico da reativação aceita; a ofensiva atual conta a partir dele e o recorde anterior fica preservado. Enquanto arquivado, o hábito não tem dia devido; depois da reativação, os dias entre o último cumprimento anterior e o início da nova série também não são devidos, e a série nunca atravessa esse início
- Q302 (09/12/2026): depois de reativar, a janela de registro retroativo começa em `series_start_day_key`; um registro feito offline antes do arquivamento continua aceito (caso de borda 12)
- Q304/Q309 (09/12/2026): `habits.reactivated_at` guarda o instante da última reativação, no relógio do aparelho (Q318). O servidor recusa registro cuja ocorrência cai entre `archived_at` e `reactivated_at`, ou que é posterior à reativação para um dia anterior a `series_start_day_key`, salvo o caso offline de Q318. Sem `reactivated_at` (reativação anterior à coluna), vale o dia lógico da ocorrência
- Q317 (11/12/2026): a reativação mantém `archived_at`; o hábito está arquivado quando `archived_at` não é nulo e é posterior a `reactivated_at`, ou este é nulo
- Q318 (12/12/2026): `reactivated_at` grava o `occurredAt` da reativação, o mesmo relógio de `archived_at` e dos registros. `series_start_day_key` continua sendo o dia lógico do aceite (Q301). Assim, o que o aparelho fez offline depois de reativar é mantido: um arquivamento posterior arquiva, e o registro do próprio dia é aceito mesmo quando a sincronização só acontece num dia lógico seguinte. Se os relógios divergem, vale a última mudança aceita: cada instante gravado é no mínimo 1 µs posterior ao que ele substitui
- Excluir exige confirmação e informa que o histórico será perdido. Q30 (30/09/2026): reverter as concessões de XP desse hábito, sem devolver orçamento consumido. A exclusão é definitiva para esse ID e vence edições/registros atrasados; outro hábito exige ID novo. Fatos e recibos técnicos são preservados conforme spec/00 §12, sem reabrir histórico do hábito na UI. Confirmação nativa implementada no [recorte 02](../docs/analises/2026-10-09-interface-gestao-de-habitos.md), verificada no Android visível; aceite integral/iPhone seguem pendentes

### REQ-HAB-007a — Vigência e avaliação histórica
Agenda e meta são avaliadas pela regra aplicável ao dia lógico de destino, inclusive em registro retroativo, recálculo de ofensiva e recuperação de dados. Não usar a configuração atual para reinterpretar dias passados. Ver [ADR-018](../docs/adr/0018-vigencia-das-regras-de-habitos.md).

**Critérios de aceite**
- Hábito diário passa a segunda/quarta/sexta → a nova agenda só vale no próximo dia lógico após aceitação pelo servidor; dias anteriores continuam devidos conforme a agenda anterior
- Meta de hoje é 2 L, já cumprida, e passa para 3 L → hoje permanece cumprido; após aceitação, a meta de 3 L começa no próximo dia lógico
- Registro retroativo em um dia cuja meta era 2 L continua sendo avaliado contra 2 L, mesmo que a meta atual seja 3 L
- A edição informa a data de início da nova regra; a virada usa o fuso e o horário de início do dia configurados, não necessariamente meia-noite
- Mudança de três para duas vezes por semana aceita pelo servidor numa quinta mantém a quota antiga até o fim da semana; a nova começa na próxima segunda-feira, na virada do dia lógico. Entrar ou sair de `times_per_week` segue a mesma exceção (R5-Q23 e Q29)
- A exceção semanal é para a **agenda**, não para a meta quantitativa por dia: mudar de 2 L para 3 L continua valendo no próximo dia lógico (R4-Q17)
- Hábito recém-criado continua devido hoje quando sua agenda permitir. As regras de arquivamento, exclusão e edição visual não recebem esse adiamento

### REQ-HAB-007b — Edição offline de regras
Aceito em R6-Q25: agenda e meta podem ser editadas e preservadas localmente sem rede, mas a nova regra não entra em vigor antes de sua aceitação pelo servidor. Enquanto isso, exibir "aguardando conexão" e continuar avaliando os registros pela regra vigente. Após aceitação, informar a data efetiva; para agendas não semanais e metas quantitativas, usar o próximo dia lógico. Não aplicar retroativamente a data que havia sido prevista enquanto o aparelho estava offline.

Exemplo: a meta é alterada offline na segunda, mas aceita na quinta → terça e quarta continuam com a meta antiga; a nova começa no próximo dia lógico após a aceitação. Criar hábitos e registrar cumprimentos continuam disponíveis offline. Salvar a proposta no aparelho é diferente de ativar a regra.

Q29 confirmou a exceção semanal: mudanças envolvendo `times_per_week` aguardam a próxima segunda-feira lógica **após aceitação pelo servidor**. A data provisoriamente esperada offline não é aplicada retroativamente. Metas quantitativas por dia e agendas não semanais continuam no próximo dia lógico após aceitação.

Q129 (15/11/2026): regras de agenda e meta ficam em `habit_rules`, versionada (agenda, meta, `proposed_at`, `accepted_at`, `effective_day_key`). O `effective_day_key` é calculado pelo servidor na aceitação e é **imutável** depois disso; mudanças posteriores no início do dia ou no fuso (Q137) não o recalculam. Existe no máximo **uma proposta pendente por hábito**. A corrida entre editar tipo/unidade sem histórico e um primeiro registro em outro aparelho segue Q130 (REQ-HAB-007). Não converter unidades nem reescrever o histórico silenciosamente.

Na edição da meta quantitativa diária, Gestão mostra a meta que vale hoje e a proposta aguardando confirmação ou a data de vigência já aceita. A proposta ainda não despachada pode ser substituída. Após o primeiro despacho, a edição aguarda o desfecho da intenção preservada, enquanto lançamentos continuam disponíveis. Se várias propostas vigerem a partir da mesma data, aplica-se a versão com a última revisão aceita (R4-Q15). [Recorte de entrega](../.scratch/habitos-ampliados/issues/02-edicao-de-meta-diaria.md).

### REQ-HAB-008 — Lembretes locais
**Critérios de aceite**
- Cada horário em `reminder_times` agenda uma notificação local nos dias devidos. Q112 (15/11/2026): até 3 horários por hábito, vazio por padrão, sincronizado por LWW
- Q287 (08/12/2026): em `times_per_week`, os horários tocam em cada dia lógico enquanto a cota da semana não foi cumprida. Cumprida a cota, os lembretes param até a próxima segunda-feira lógica
- Notificação traz ação rápida "marcar como feito" que registra **sem abrir o app** (`source=notification`), sujeita à spike REQ-HAB-008b. Q257 (21/11/2026): a ação marca o **dia lógico lembrado** (vem nos dados da notificação), se ainda dentro da janela retroativa de 7 dias (REQ-HAB-006); fora dela, a ação não registra nada. É exceção ao edge case 2 (§5), que vale para o toque no app. Q259 (21/11/2026): o registro guarda a origem `notification` (spec/00 §13.2)
- Q248 (21/11/2026): lembretes de hábito entram na fatia 8 só para o hábito binário diário; Hábitos ampliados estende aos demais tipos e agendas. Q250 (21/11/2026): os horários de `reminder_times` são texto `HH:MM` (Q260) no **fuso do perfil**, o mesmo do `day_key`
- Q254 (21/11/2026): o toque no lembrete individual de hábito binário abre o Briefing. Q252 (21/11/2026): título = nome do hábito, corpo curto, visível na tela bloqueada (revisto por G264 no fim deste item); textos redigidos pelo agente e aprovados por Pedro. Q253 (21/11/2026): canal Android "Hábitos" (tarefas usam o canal "Tarefas"). G264/Q344 (19/12/2026): a tela bloqueada segue a configuração do Android. Os canais de hábitos e tarefas passam a `PRIVATE`, com ids novos (`habits-private`, `tasks-private`), porque o Android não muda a visibilidade de um canal já criado; os canais antigos `habits`/`tasks` são apagados e os lembretes ainda agendados neles são agendados de novo. O `expo-notifications` não oferece versão pública da notificação, então o texto genérico "Lembrete do Ritmo" não é usado: quando a pessoa esconde conteúdo sensível, o Android mostra só o app.
- Q256 (21/11/2026): logout e troca de conta cancelam todas as notificações da conta; resposta a notificação antiga de outra conta é ignorada
- Q260 (21/11/2026): sem processo em background (spec/07), um cumprimento feito em outro aparelho só cancela o lembrete local quando este app abrir ou sincronizar; até lá o lembrete pode disparar. Só instantes futuros são agendados
- Q117 (15/11/2026): lembrete de hábito **quantitativo** não tem ação rápida; o toque abre o app direto no registro do valor (sheet de REQ-HAB-005)
- Q331 (16/12/2026): Q117 continua valendo. O item "ação rápida para quantitativo" da fatia de acabamento (Q307) fica encerrado sem código novo; ações rápidas em geral seguem dependentes da prova no aparelho físico (Q109)
- Hábito já cumprido no dia lógico **não** dispara lembrete (Q112)
- Ao arquivar, excluir ou mudar horário, as notificações são reagendadas
- Permissão negada: o app continua funcionando e mostra aviso não-bloqueante uma única vez. Q115 (15/11/2026): "uma vez" é **por instalação** (estado local, não sincronizado); além do aviso, Ajustes mantém um item permanente sobre a permissão. A permissão é pedida ao configurar o primeiro lembrete, não na abertura do app. Q255 (21/11/2026): o aviso aparece inline no formulário logo após a negação, com "Abrir ajustes"; o app não volta a pedir sozinho, só pelo item de Ajustes
- Q116 (15/11/2026): o silêncio noturno (REQ-GAM-021) vale só para lembretes de gamificação; lembretes de hábito saem no horário configurado pelo usuário
- **Orçamento de notificações (REQ-HAB-008a).** O iOS permite apenas **64 notificações locais pendentes por app**, somando hábitos e tarefas. Com 10 hábitos e 2 lembretes cada, 7 dias já seriam 140. Q110 (15/11/2026): o teto global de 64 é mantido também no Android (fase atual só Android, Q80). Política obrigatória:
  1. Orçamento global de 64, repartido em **até 40 para hábitos e 24 mais a sobra de hábitos para tarefas** (Q110, revisada por Q276)
  2. Agendar por proximidade: todos os lembretes de **hoje e amanhã** primeiro, depois os demais dias até esgotar o orçamento
  3. Dentro do mesmo dia, hábito com ofensiva ativa tem prioridade sobre hábito sem. Q249 (21/11/2026): até a fatia de gamificação, o desempate dentro do dia é por horário e `sort_order`; a ofensiva entra depois como entrada opcional do planejador. Entre tarefas, a prioridade é por proximidade do prazo, com desempate pela prioridade da tarefa (REQ-TAR-010)
  4. Reagendar a cada abertura do app e a cada volta do background
  5. Se o orçamento estourar mesmo assim, **agrupar**: uma notificação "3 hábitos pendentes hoje" em vez de três. Q111 (15/11/2026): a agrupada **não** tem ação rápida; o toque abre o Briefing. Q251 (21/11/2026): os lembretes de hábito excedentes de cada dia viram **uma** agrupada por dia, no horário do primeiro excedente; tarefas nunca são agrupadas. Q275 (22/11/2026): lembretes de hábito são planejados só para os próximos **7 dias lógicos** (hoje + 6, no fuso e início de dia do perfil), constante única. Se os lembretes desse horizonte passam das vagas de hábito (40, Q276), cada dia com excesso ganha uma agrupada no horário do primeiro excedente desse dia, com a vaga reservada antes dos individuais; vagas de hábito não usadas no horizonte vão para tarefas pelo empréstimo. Tarefas seguem sem horizonte e nunca agrupadas; o total nunca passa de 64. Q276 (22/11/2026) restringe Q110 só no sentido tarefa→hábito: teto fixo de **40 para hábitos** (individuais + agrupadas), mesmo sem tarefas; hábitos não tomam emprestadas vagas de tarefas. Tarefas continuam usando as vagas de hábito não usadas (24 + sobra de hábito); total ≤ 64
- **[SPIKE OBRIGATÓRIA — REQ-HAB-008b]** A ação rápida "marcar como feito sem abrir o app" depende de executar código em background ao responder uma notificação, o que é limitado no Expo gerenciado. Q109 (15/11/2026, PRD Q6 redefinida para Android): validar no **aparelho Android físico, em build release**, antes de prometer isso na UI. Se não funcionar de forma confiável, o comportamento passa a ser: a ação **abre o app** e aplica o registro na abertura, sem perguntar nada. Quando o iOS voltar ao escopo, a spike é refeita com a rota nativa dele. Q246 (21/11/2026): "confiável" = 40/40 ações registradas sem duplicata em 4 cenários × 10 (segundo plano, removido dos recentes, após reinício, Doze/economia de bateria); qualquer falha leva ao fallback. "Forçar parada" fica fora do protocolo. Q247 (21/11/2026): o atraso do alarme inexato é medido (mediana e p95), sem gate

### REQ-HAB-009 — Histórico e estatísticas
Q135 (15/11/2026): vive na **tela de detalhe** do hábito, aberta pela gestão.

**Critérios de aceite**
- Calendário de 12 meses no estilo heatmap; os últimos 7 dias são tocáveis para registro retroativo (REQ-HAB-006, Q136; a ação rápida da notificação é a outra via, Q261)
- Taxa de cumprimento sobre **dias devidos**, nunca sobre dias corridos
- Ofensiva atual e recorde
- Q135: o recorde vem materializado do servidor (`habit_streaks.longest_streak`) via pull; a ofensiva atual é calculada localmente numa janela de 400 dias
- Q291 (09/12/2026): em `times_per_week`, a taxa é o percentual das semanas lógicas completas avaliadas que atingiram a cota, sem a semana parcial inicial (Q279)
- Q292 (09/12/2026): a taxa usa a janela dos 12 meses do heatmap, a partir do início do hábito; o dia ou a semana em aberto entra só se já foi cumprido
- Q294 (09/12/2026): o heatmap é uma grade compacta de 12 meses, só de leitura e com descrição acessível por mês; acima dela, uma faixa com os últimos 7 dias em células de 44 pt recebe o toque do registro retroativo
- Q295 (09/12/2026): `longest_streak` é único por hábito e usa a unidade da agenda vigente, em dias ou, para `times_per_week`, em semanas
- Q305 (09/12/2026): o detalhe exibe o recorde como o maior entre `longest_streak` e a ofensiva atual, para não mostrar recorde menor que a ofensiva antes da sincronização
- Q296 (09/12/2026): a gestão abre o detalhe por um botão próprio de 44 pt ("Histórico de X"); tocar a linha continua abrindo a edição

### REQ-HAB-010 — Hábito quantitativo com meta superada
Registrar 3L numa meta de 2L conta como `done`, nunca como 150% de XP.

### REQ-HAB-011 — Mudança de fuso horário
**Critérios de aceite**
- Dado que viajo e o fuso do dispositivo muda, então o app detecta e pergunta se deve atualizar o fuso do perfil
- Q137 (15/11/2026): a pergunta é um banner no Briefing, mostrado ao voltar ao foreground, com as ações "Atualizar" e "Manter". "Manter" silencia o banner até uma nova mudança de fuso do aparelho
- A troca do fuso do perfil afeta só registros futuros; `effective_day_key` de regras já aceitas é preservado (Q137)
- Dias já registrados **nunca** são reinterpretados: `day_key` é imutável depois de gravado
- A troca não pode quebrar nem inflar ofensiva
- Q327 (16/12/2026): "Atualizar" vale na hora. Se a troca para um fuso à frente encerra o dia lógico em curso antes do registro, esse dia continua registrável pelo histórico, na janela retroativa de 7 dias (REQ-HAB-006), que restaura a ofensiva. Não há folga automática nem histórico de trocas de fuso
- Q328 (16/12/2026): quando o aparelho volta ao fuso do perfil, a marca de "Manter" é apagada; uma nova viagem ao mesmo fuso volta a perguntar
- Q329 (16/12/2026): o fuso do aparelho é lido ao abrir o app e ao voltar do segundo plano
- Q330 (16/12/2026): o banner diz "Seu aparelho mudou de fuso", mostra o fuso do aparelho e o do perfil e explica que os registros já feitos não mudam. Depois de "Atualizar", um aviso lembra que o dia anterior sem registro pode ser marcado no histórico do hábito. O banner só aparece depois do onboarding, "Atualizar" mantém a hora de início do dia, e a comparação usa o identificador IANA do fuso, não o deslocamento

### REQ-HAB-012 — Hábito negativo
**Critérios de aceite**
- A ofensiva de hábito negativo avança automaticamente à virada do dia lógico se o usuário **não** registrou recaída
- Existe ação explícita "tive uma recaída", que zera a ofensiva sem nenhuma copy de julgamento
- Recaída **não** subtrai XP já ganho
- Q133 (15/11/2026): "resisti hoje" grava status `resisted` (10 XP, spec/04 §1) e "tive uma recaída" grava status `relapse`. Os dois são exclusivos no mesmo hábito/dia: vale a última ação. Recaída depois de `resisted` no mesmo dia zera a ofensiva sem reverter o XP já concedido
- Os 10 XP de cumprimento diário exigem registro explícito de "resisti hoje", uma vez por hábito/dia, respeitando o teto. A ausência de recaída não cria automaticamente esse prêmio nem um registro para a ofensiva global (R5-Q21)
- O avanço automático da ofensiva do hábito permanece; os bônus por marcos dessa ofensiva já previstos em spec/04 continuam válidos. Não confundir bônus de marco com os 10 XP diários
- Q282 (06/12/2026): para o Dia perfeito, um hábito negativo devido só conta como cumprido com `resisted` explícito. A ausência de recaída continua suficiente para o avanço automático da ofensiva do hábito.
- Recaída explícita não é falta de registro e não pode ser coberta por proteção de ofensiva (REQ-GAM-011)
- Q310 (09/12/2026): hábito negativo só tem agenda diária no v1; o formulário esconde as outras agendas para esse tipo
- Q311 (09/12/2026): no histórico, o dia passado sem registro conta como cumprido na taxa e na ofensiva, com estado visual "sem recaída", distinto de "resisti". Hoje só conta após a virada ou com `resisted` explícito
- Q312 (09/12/2026): o item tem "Resisti hoje" e "Tive uma recaída". A recaída não pede confirmação e mostra aviso com Desfazer de 5 s (Q98). O retroativo usa a janela de 7 dias com os mesmos dois estados
- Q313 (09/12/2026): até três horários de lembrete, com texto neutro ("Como foi hoje com <título>?"); o lembrete não toca no dia com registro explícito
- Q314 (09/12/2026): o dia da criação conta quando vira sem recaída ou com `resisted`; dias anteriores à criação nunca contam
- Q315 (09/12/2026): depois de "Resisti hoje" o item recolhe como feito; depois de "Tive uma recaída" mostra "Recaída registrada" com ofensiva 0. Tocar o item reabre as duas opções; vale a última ação e o XP concedido é mantido (Q133)
- Q316 (09/12/2026): recaída retroativa quebra a série naquele dia; a ofensiva atual conta do dia seguinte e o recorde materializado permanece se a série anterior era maior. App e servidor recalculam pela mesma regra
- Q319 (13/12/2026): a recaída registrada zera a ofensiva do próprio hábito e não dá XP, mas é registro explícito: o dia conta para a ofensiva global, para os registros de hábito e para os dias ativos das conquistas. Continua não contando como cumprimento no Dia perfeito (Q282)
- Q320 (13/12/2026): sair do app ou fechá-lo nos 5 s após "Tive uma recaída" grava a recaída na hora e encerra o Desfazer. O registro não é descartado, e o dia não vira "sem recaída"
- Q322 (13/12/2026): uma recaída registrada depois, inclusive retroativa, não diminui o recorde já alcançado. O recorde pode variar conforme a ordem em que os aparelhos sincronizam

## 4. Estados de tela

| Estado | Comportamento |
|---|---|
| Carregando | skeleton dos cards, nunca spinner de tela cheia |
| Vazio (sem hábitos) | ilustração + CTA + sugestão de 3 hábitos comuns |
| Vazio (dia de folga) | mensagem de folga, tom neutro |
| Falha transitória de sync | banner discreto "salvo no aparelho, sincronizando", com retry conforme spec/06 |
| Alteração recusada definitivamente | conteúdo recuperável e aviso discreto com motivo e opção de corrigir ou descartar; não mostrar como sincronizada (REQ-SYN-017) |
| Offline | Criação/registro continuam disponíveis; edição de agenda/meta é salva como proposta aguardando conexão, com vigência conforme REQ-HAB-007b |

## 5. Edge cases mapeados

1. Toque duplo rápido no mesmo hábito → um log só
2. App aberto às 23:59 e hábito marcado às 00:01 → `day_key` calculado no momento do toque, com `day_start_hour = 4` a marcação de 00:01 conta para o dia anterior
3. Relógio do dispositivo adulterado → `day_key` do cliente é aceito, mas servidor rejeita `day_key` mais de 1 dia no futuro
4. Horário de verão (se voltar ao Brasil) → dia com 23h ou 25h; `day_key` continua sendo o rótulo local, sem aritmética de horas
5. Hábito criado hoje → é devido hoje? **Sim**, se hoje casa com a agenda
6. Ofensiva de hábito `times_per_week` → conta **semanas** cumpridas, não dias consecutivos. Q288 (08/12/2026): a semana corrente soma assim que a cota é atingida. Sem a cota, a série não quebra antes do fim da semana lógica
7. Desmarcar hábito que gerou conquista → conquista **não** é revogada (ver `specs/04-gamificacao.md` §5)
8. 50 hábitos devidos no mesmo dia → lista virtualizada, sem degradação
9. Dois dispositivos marcam o mesmo hábito binário offline → convergem para um cumprimento e uma concessão de XP. Para quantitativos, preservar e somar lançamentos independentes; para desfazer/remarcar, aplicar REQ-HAB-004a
10. Hábito arquivado e depois reativado → ofensiva **não** é retomada; começa nova série, e o recorde antigo é preservado (Q134)
11. Dois hábitos com título idêntico → **bloquear na criação** (título único por usuário entre hábitos ativos; arquivados não contam, Q134). Sem isso, o assistente fica permanentemente ambíguo ao ouvir "marquei academia"
12. Pull de sync traz um `habit_log` de um hábito arquivado no outro aparelho → o log é aceito e preservado; arquivamento não invalida histórico
13. Conta com 2 anos de histórico recalculando ofensiva no cold start → o recálculo tem janela máxima de **400 dias**; o recorde histórico fica materializado no servidor em `habit_streaks.longest_streak`, chega ao app via pull e não é recalculado do zero (Q135)
14. Fuso do sistema muda com o app aberto (viagem) → o app detecta no retorno ao foreground, não em tempo real, e aplica o REQ-HAB-011 (banner no Briefing, Q137)
15. Hábito quantitativo com meta cumprida e um lançamento desfeito em outro aparelho → total cai abaixo da meta, status volta a `partial` e o XP é revertido; recruzar a meta restaura a concessão original (Q127)
16. Hábito negativo com "resisti" e depois "recaída" no mesmo dia → vale `relapse`; ofensiva zerada, XP preservado (Q133)

## 6. Fora de escopo neste módulo

Hábitos compartilhados, desafios entre usuários, templates da comunidade, integração com wearable, sugestão de hábito por IA baseada em histórico (Fase 2).
