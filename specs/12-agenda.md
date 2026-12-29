# spec/12 — Agenda

**Prioridade:** P0 (Fase 1). Entrou nesta fase pelo [ADR-013](../docs/adr/0013-agenda-google-calendar.md), que também registra as decisões de integração de 15/11/2026 (Q138–Q144).

É o módulo que responde "o que eu tenho hoje" no Briefing. Diferente de hábitos e tarefas, ele **não pede nada ao usuário**: importa o que já existe.

---

## 1. Escopo

**Na Fase 1:** leitura do Google Calendar, exibição no Briefing e numa tela de agenda, criação de evento pelo assistente.

**Não entra na Fase 1:** edição de evento existente, convidados, salas, videoconferência, Notion (cortado pelo ADR-012), Outlook, Apple Calendar, mediação proativa (Fase 2A).

## 2. Integração com o Google Calendar

**REQ-AGD-001 — OAuth server-side.** O fluxo de consentimento é iniciado pelo app e concluído no backend. O **refresh token nunca chega ao dispositivo** — fica cifrado no Postgres, com a chave nos segredos do Coolify.

**REQ-AGD-001a — Fluxo de conexão (Q140).** O app abre `expo-web-browser` em `/api/v1/agenda/google/connect`; o backend redireciona ao consentimento do Google; o callback chega em `https://ritmo.phsdev.com/api/v1/agenda/google/callback`; o backend conclui a troca do código e devolve o usuário ao app por `ritmo://agenda/connected`. O parâmetro `state` é assinado e vinculado à sessão que iniciou a conexão; callback com `state` inválido, expirado ou de outra sessão é recusado.

Aplicado na issue 01 da Agenda (16/12/2026): como o navegador não leva a credencial do app, o app pede o endereço de consentimento por `POST /api/v1/agenda/google/connect` e o abre no navegador do sistema. O `state` carrega conta, sessão (claim `sid` do access token), nonce e validade de 10 minutos, assinado por chave derivada de `RITMO_SIGNING_KEY`; o verificador PKCE deriva do nonce, sem tabela. O callback só confere a assinatura e a validade e devolve código e `state` ao app por `ritmo://agenda/connected`. O app conclui por `POST /api/v1/agenda/google/complete` com a própria sessão; o servidor troca o código e recusa `state` de outra conta ou sessão, ou de sessão revogada. Assim, um link de consentimento aberto por outra pessoa não conecta a agenda dela a esta conta. Consentimento sem `calendar.readonly` é revogado e não conecta. Com outra conta Google conectada, a nova substitui a anterior, cujo token é revogado (Q335).

**REQ-AGD-001b — Cifragem do refresh token (Q142).** AES-256-GCM com a chave `RITMO_CALENDAR_TOKEN_KEY`. O valor cifrado carrega prefixo de key id, o que permite rotação preguiçosa: tokens antigos são decifrados pela chave do seu id e recifrados com a chave atual no próximo uso. O mesmo padrão cifra a chave própria de IA (spec/05 REQ-IA-019), com chave própria `RITMO_AI_CREDENTIAL_KEY` (Q183, 15/11/2026). Formato aplicado: `id:base64(32 bytes)[,id:base64...]`; a primeira chave cifra e todas decifram. O id da conta é o dado associado do GCM, então a cifra copiada para outra conta não abre.

**REQ-AGD-001c — Projeto Google Cloud (Q139).** Tela de consentimento do tipo External, publicada "In production" **sem verificação** oficial: o Google mostra o aviso de app não verificado, o uso fica limitado a até 100 usuários e o refresh token não expira pelos 7 dias do modo Testing. Pedro cria o projeto e as credenciais seguindo roteiro preparado pelo agente. A verificação oficial só acontece se o Ritmo virar produto.

**REQ-AGD-002 — Escopos mínimos.** `calendar.readonly` na Fase 1. O escopo de escrita só é solicitado quando a criação de evento pelo assistente for ativada, em consentimento separado. Pedir escopo de escrita antes de precisar é o tipo de coisa que faz o usuário recusar a integração inteira.

**REQ-AGD-002a — Pedido do escopo de escrita (Q192, 15/11/2026).** O escopo de escrita é pedido na primeira confirmação de um `create_event`, não em Ajustes nem na conexão. Enquanto o escopo é pedido, o evento local fica `pending`; se for recusado, o evento fica `failed` com as ações "conceder acesso" e "tentar de novo" (REQ-AGD-014); se for concedido, segue para o Google pelo comando `event.create`. A conta continua `active` com `calendar.readonly` em todos esses casos, e os escopos concedidos chegam ao app pelo kind de pull `calendarAccount` (Q181).

Aplicado na issue 04 do assistente (21/12/2026):

- O escopo é `https://www.googleapis.com/auth/calendar.events.owned`, que só alcança calendários da própria pessoa. O app pede com `POST /agenda/google/connect` e corpo `{"access":"write"}`; o corpo vazio continua pedindo só leitura. O endereço leva `include_granted_scopes=true` e a conta já conectada como sugestão, e o `state` assinado diz que o pedido é de escrita.
- No `complete`, se a pessoa não marcou a escrita, tirou a leitura ou usou outra conta Google, a resposta é 400 e a conexão fica como estava. A autorização recusada da mesma conta não é revogada, porque revogar derruba também a leitura.
- Durante a pergunta do Google, os eventos esperam no aparelho por até 10 minutos. Na volta, os 10 segundos de "Desfazer" recomeçam. Recusado, o evento é enviado assim mesmo e o servidor o marca `failed`.
- "Reconectar" pede só leitura. Depois dele a escrita pode ter de ser dada outra vez, por "Dar acesso".

**REQ-AGD-003 — Sincronização incremental.** Usar `syncToken` da API do Google. Nunca varrer o calendário inteiro a cada ciclo. Quando o Google invalida o token (erro 410), fazer uma carga completa e obter token novo.

Aplicado na issue 03 da Agenda (16/12/2026): só os calendários selecionados são lidos, cada um com o seu `syncToken`. A carga completa usa `singleEvents=true` e `timeMin` de 30 dias atrás; as seguintes usam só o token, também com `singleEvents=true`. O Google é lido fora de transação, e a página só é aplicada se o calendário ainda tiver o token com que foi lida. Assim, duas atualizações da mesma conta nunca aplicam a mesma mudança duas vezes. No 410, a carga completa remove o que o Google não tem mais.

**REQ-AGD-004 — Push do Google.** Registrar canal de notificação (`watch`) para receber aviso de mudança. O canal expira e precisa ser renovado — agendar renovação com folga de 24h antes do vencimento. Sem canal ativo, cai para `@Scheduled` a cada 15 minutos.

**REQ-AGD-004a — Webhook (Q141).** Rota `POST /api/v1/agenda/google/notifications`. Cada canal tem segredo próprio enviado ao Google como token do canal e guardado no banco **só como hash**; a requisição sem `X-Goog-Channel-Token` válido para o canal é recusada sem efeito. A rota tem rate limit por Bucket4j. Até a API ter HTTPS de produção, o módulo usa apenas o polling de 15 minutos.

Aplicado na issue 08 da Agenda (16/12/2026), desligado até o HTTPS de produção:

- O canal é por calendário, porque o Google observa os eventos de um calendário por vez (`events.watch`). Cada calendário selecionado tem o seu canal, guardado em `calendars` (Flyway V29, spec/00 §13.4).
- O ciclo de atualização abre o canal que falta e troca por um canal novo o que vence em menos de 24 h; o Google não renova canais. O canal de um calendário desmarcado é fechado no ciclo seguinte. Desconectar fecha os canais antes de revogar o token, e reconectar a mesma conta troca os canais da autorização anterior.
- O id do canal leva o id da conta do Ritmo e 16 bytes aleatórios, então o aviso encontra a conta, e a RLS, sem tabela extra. O segredo do canal tem 32 bytes aleatórios e fica guardado só como SHA-256.
- A rota não exige sessão nem os cabeçalhos do protocolo. Ela aceita só um canal guardado com o token e o recurso certos e responde 204. Um aviso de mudança pede uma atualização da conta, juntada a outra que já esteja na fila; a mensagem `sync` de abertura não lê nada. O resto recebe 404 sem efeito.
- O rate limit é por endereço: 120 avisos por minuto (`RITMO_RATE_GOOGLE_NOTIFICATIONS`).
- `RITMO_AGENDA_WEBHOOK_URL` vazio, que é o padrão até o HTTPS, mantém os canais desligados e fecha os que tiverem ficado abertos. Um calendário que recusa canal continua só no polling, sem erro para a pessoa.
- O polling de 15 minutos continua para todas as contas, com ou sem canal. O próprio Google avisa que parte das notificações se perde e que o app deve sincronizar mesmo sem elas. Com canal, a mudança só chega antes.

Aplicado na issue 03 da Agenda (16/12/2026): o polling de 15 minutos percorre as contas e só as enfileira; um trabalhador da Agenda faz uma atualização por conta de cada vez. Conectar e selecionar um calendário pedem uma atualização imediata, fora da requisição. Cada ciclo também reimporta a lista de calendários e recifra o token aberto por chave antiga (REQ-AGD-001b).

**REQ-AGD-005 — Renovação e revogação.** Token expirado é renovado automaticamente. Se o usuário revogar o acesso na conta Google, o módulo entra em estado `disconnected`, o card some do Briefing e aparece um aviso não-bloqueante com botão de reconectar. **Nunca** falha silenciosa.

Aplicado na issue 05 da Agenda (16/12/2026):

- Cada ciclo pede um access token novo pelo refresh token; o access token não é guardado.
- Só `invalid_grant` na renovação leva a `disconnected`. `invalid_client` é falha do servidor e nunca desconecta ninguém.
- Erro transitório do Google (5xx, 429, rede, falha na lista de calendários ou num calendário) leva a `error`. O polling tenta de novo, e o próximo ciclo bem-sucedido volta a `active`.
- Cada mudança de estado vai ao feed como `calendarAccount`. Conta `disconnected` sai do polling. Os calendários e os eventos guardados continuam no servidor e no aparelho até reconectar ou desconectar.
- No app, com `disconnected`:
  - o card "Agenda de hoje" sai do Briefing;
  - o provider `agenda.reconnect` mostra o aviso com "Reconectar", sem fechar;
  - a aba Agenda mantém o cache legível, com o mesmo aviso no topo;
  - Ajustes oferece "Reconectar" e "Desconectar".
- Com `error`, a aba Agenda e Ajustes dizem que o Ritmo tenta de novo sozinho, e o card continua.
- Reconectar a mesma conta Google reativa a conexão existente e preserva a seleção e os eventos. Outra conta substitui a anterior, como em REQ-AGD-005a.

**REQ-AGD-005a — Conectar e desconectar pelo app (Q334, Q335, 16/12/2026).** A conexão fica em Ajustes ("Agenda Google": conectar, escolher calendários, desconectar). Enquanto não houver conexão, a aba Agenda mostra um estado vazio com "Conectar Google Agenda"; o Briefing não convida. "Desconectar" revoga o token no Google e apaga os calendários e os eventos guardados da conta, no servidor e no aparelho; reconectar recomeça com só o primário marcado. Na Fase 1, uma conta Google por conta do Ritmo.

**REQ-AGD-005b — Desenvolvimento e aceite (Q332, 16/12/2026).** A fatia é desenvolvida e testada contra um Google simulado (OAuth e Calendar API), nos testes automáticos e na jornada do emulador. O aceite com o Google real acontece quando Pedro criar o projeto do Google Cloud, com roteiro preparado pelo agente.

## 3. Seleção de calendários

**REQ-AGD-006** — Após conectar, o app lista os calendários da conta e o usuário escolhe quais entram no app. Padrão: apenas o calendário primário marcado. Confirmado por Pedro em Q138 (15/11/2026), o que fecha a Q8 do PRD. A seleção é enviada pelo comando de sync `calendar.select` (Q143).

**REQ-AGD-007** — Calendários de aniversário, feriados e assinaturas públicas ficam **desmarcados por padrão**. Eles inflam a agenda e destroem a utilidade do card do Briefing.

## 4. Exibição

**REQ-AGD-008 — Card no Briefing.** Mostra os eventos de hoje ainda não encerrados, no máximo 4, com horário, título e local quando houver. Se o próximo evento começa em menos de 1 hora, ele aparece em destaque com contagem regressiva. Q338 (16/12/2026): os eventos de dia inteiro aparecem numa linha compacta no topo ("Dia inteiro: Feriado, Aniversário da Ana") e não contam no limite de 4. Q370 (29/12/2026): na tela nova o limite passa a 3 eventos; com mais de 3, aparecem 2 e "Mais N", que abre a Agenda.

Aplicado na issue 04 da Agenda (16/12/2026): o card entra no Briefing com prioridade alta (100) quando há evento hoje no fuso do aparelho e some quando não há conexão, calendário selecionado ou evento. Mostra até 4 eventos com horário ainda não encerrados, incluindo o que está em andamento. O próximo a começar em até 1 hora ganha destaque com "Começa em N minutos". A linha "Dia inteiro" também lista os eventos de 24 horas ou mais que atravessam hoje. Cancelados não entram. O Briefing é redesenhado quando um evento entra na hora anterior, começa ou termina, e na meia-noite do aparelho. Só durante a contagem ele é redesenhado minuto a minuto, sem polling fora disso. "Ver agenda" abre a aba.

**REQ-AGD-009 — Tela de agenda.** Lista contínua por dia, com rolagem para frente até o fim da janela local (+90 dias, REQ-AGD-017a) e 30 dias para trás. Sem visão de mês na Fase 1 — visão de mês em tela pequena mostra pouco e custa muito.

**REQ-AGD-009a — Aba, detalhe e cor (Q333, Q336, Q337, 16/12/2026).** A Agenda é uma quinta aba, ao lado do Briefing; o rótulo das abas precisa caber com fonte em 200%. Tocar num evento abre uma folha só de leitura com título, horário, local, descrição e calendário. Q340 (17/12/2026): o calendário principal aparece na folha como "Principal", e não pelo nome que o Google devolve (o e-mail da conta). Cada calendário selecionado recebe uma cor da paleta de tokens do app, na ordem, ignorando a cor do Google. O Ritmo não cria notificações de evento: o Google já avisa.

Aplicado na issue 03 da Agenda (16/12/2026): a aba mostra de hoje até +90 dias. Os 30 dias anteriores aparecem pelo botão "Mostrar os 30 dias anteriores". Só aparecem os dias com eventos, e hoje sempre aparece, mesmo vazio. Tocar num evento abre a folha só de leitura; a descrição do Google é mostrada como texto, sem HTML. Os rótulos das cinco abas ficam numa linha e diminuem para caber com fonte grande.

**REQ-AGD-010 — Evento de dia inteiro** aparece como faixa no topo do dia, nunca misturado na linha do tempo por horário.

**REQ-AGD-011 — Fuso (Q144).** Todo evento é exibido no fuso atual do dispositivo, e o "hoje" da agenda (card do Briefing, tela, `query_data` com `agenda_day`) também é calculado no fuso do dispositivo. Evento criado em outro fuso mostra o fuso de origem quando diferente. Tarefas e hábitos continuam no fuso e no dia lógico do perfil; não misturar os dois relógios.

Aplicado na issue 03 da Agenda (16/12/2026): evento com horário que dura 24 horas ou mais também é faixa no topo, em cada dia que atravessa (§8.8). Um convite sem resposta (`needsAction` ou `tentative` do próprio usuário) chega como `tentative` (§8.4). Convite recusado pelo próprio usuário (`declined`) não aparece: o servidor não o guarda, e se os aparelhos já o tinham, ele sai pelo feed como remoção (decisão de Pedro, 16/12/2026). O cancelamento fica riscado por 24 horas a partir de quando o servidor o viu (`cancelledAt`, §8.3). Um evento movido chega como cancelamento num calendário e criação no outro: o servidor remove a cópia cancelada assim que a viva existe (§8.2).

## 5. Criação de evento pelo assistente

Esta seção é implementada na fatia do assistente (spec/05), não na fatia de leitura da Agenda. Os detalhes de escopo de escrita e de sync abaixo ficam preservados para ela. Implementada na issue 04 do assistente (21/12/2026).

**REQ-AGD-012** — A tool `create_event` (spec/05) exige **confirmação obrigatória**, sempre. Criar compromisso na agenda de alguém sem confirmar é o tipo de erro que destrói confiança no assistente inteiro.

**REQ-AGD-013** — O evento é criado localmente primeiro, sobe para o Google na sincronização, e a resposta do Google traz o ID canônico. Enquanto não subiu, o evento aparece com marca de pendente.

**REQ-AGD-014** — Se a criação falhar no Google (escopo insuficiente, conta desconectada), o evento local é marcado como falho, com ação de tentar de novo. Nunca some sem avisar.

**REQ-AGD-014a — Comando de sync e cache (Q192, 15/11/2026).** A criação usa o comando de sync `event.create` (spec/06 §8.1). O evento local tem `origin = local` e `sync_status` `pending` ou `failed` (spec/00 §13.4). O cache somente leitura de REQ-AGD-017a aceita `origin = local` só nesses dois estados; criado no Google, o evento passa a ser a linha do cache com o ID canônico. Recusa do escopo ou falha no Google marca `failed`, com "conceder acesso"/"tentar de novo".

Aplicado na issue 04 do assistente (21/12/2026):

- O evento aparece na aba Agenda e no card logo depois da confirmação, com "Ainda não foi para o Google", mesmo com o calendário principal desmarcado. Criado no Google, segue a seleção de calendários como qualquer outro; a confirmação avisa quando o principal está desligado.
- O trabalhador da Agenda cria os pendentes no começo de cada atualização da conta. Repetir a criação devolve 409 do Google e conta como criado. Rede, 401, 429, cota e 5xx mantêm `pending` até o próximo ciclo; os outros erros 4xx marcam `failed`.
- O app pede mais uma sincronização 5 segundos depois de ver um evento `pending` já aceito pelo servidor, para tirar a marca sem esperar o próximo ciclo.
- Os que falharam e ainda não terminaram ficam num aviso no topo da aba Agenda e no Briefing. Sem o escopo, um "Dar acesso" manda todos; com ele, cada um tem "Tentar de novo" (`event.retry`). Sem conta conectada, o aviso fica só na aba Agenda e pede para conectar.

**REQ-AGD-014b — Descartar um evento que falhou (pedido de Pedro, 22/12/2026).** Cada evento `failed` do aviso tem "Descartar", com ou sem conta conectada e também offline. O app pede confirmação, porque aquela é a única cópia. O comando é `event.discard`: remove a linha, sem o conteúdo, e os outros aparelhos recebem a remoção. Só vale para `failed`; se outro aparelho já mandou o evento de novo, nada muda, e o Ritmo nunca apaga um evento no Google. Uma criação que o servidor recusou existe só no aparelho e é descartada ali mesmo.

## 6. Relação com Tarefas

**REQ-AGD-015 — Evento não é tarefa e não vira tarefa automaticamente.** O assistente pode criar uma tarefa *a partir* de um evento se o usuário pedir, mas nada importa compromisso como item de lista. Misturar os dois transforma a agenda numa caixa de entrada e é o erro clássico de app de produtividade.

**REQ-AGD-016 — Evento não gera XP.** Comparecer a uma reunião não é conquista. Ver `specs/04-gamificacao.md`.

## 7. Modelo de dados

**Fonte canônica (Q143):** as tabelas abaixo são definidas em `specs/00-modelo-de-dados.md`, com `user_id` e RLS como toda tabela de domínio. Esta tabela é resumo; em divergência, vale o spec/00.

| Tabela | Colunas principais |
|---|---|
| `calendar_accounts` | `user_id`, `provider` (`google`), `external_account_id`, `refresh_token_encrypted`, `scopes`, `status` (`active`\|`disconnected`\|`error`), `sync_token` (o canal `watch` fica em `calendars`, por calendário: spec/00 §13.4, V29) |
| `calendars` | `account_id`, `external_id`, `name`, `color`, `is_primary`, `is_selected` |
| `calendar_events` | `calendar_id`, `external_id`, `title`, `description`, `location`, `starts_at`, `ends_at`, `is_all_day`, `timezone`, `status` (`confirmed`\|`tentative`\|`cancelled`), `recurring_event_id`, `origin` (`google`\|`local`), `sync_status` |

**REQ-AGD-017** — `calendar_events` é **cache**, não fonte da verdade, exceto para eventos com `origin = local` ainda não sincronizados. Perder essa tabela inteira não pode causar perda de dado: basta ressincronizar.

**REQ-AGD-017a — Sync com o app (Q143).** O app recebe por pull os tipos `calendar` e `calendarEvent`, numa janela de −30/+90 dias, e os guarda no SQLite como **cache somente leitura**. A única escrita da fase de leitura é a seleção de calendários, pelo comando `calendar.select`. Tokens do Google, `sync_token` e dados do canal `watch` **nunca** vão ao app.

## 8. Edge cases mapeados

1. Evento recorrente com exceção numa data (o "cancelado só naquela semana") → a API do Google entrega instâncias; armazenar instância, não a regra
2. Evento movido para outro calendário → chega como exclusão em um e criação em outro; não duplicar no Briefing
3. Evento cancelado por outra pessoa → status `cancelled`, some do card, permanece na tela de agenda riscado por 24h
4. Convite ainda não respondido → aparece com marca de `tentative`; nunca some da visão só por não ter sido aceito
5. Token revogado na conta Google → REQ-AGD-005
6. 410 no `syncToken` → carga completa, sem perder eventos locais pendentes nem os que falharam (`origin = local` nunca é removido pela carga)
7. Canal de `watch` expirado sem renovação → cai para polling de 15 min, sem o usuário perceber. O polling continua com ou sem canal, e um canal que não abre não muda o estado da conta. Uma falha do Google no polling vira `error` com nova tentativa (REQ-AGD-005)
8. Evento de 3 dias atravessando o dia de hoje → aparece como faixa em todos os dias que atravessa
9. Calendário com 5.000 eventos futuros → sincronização incremental e janela de leitura limitada a 90 dias à frente
10. Dois dispositivos do usuário sincronizando ao mesmo tempo → a sincronização com o Google acontece **no backend**, uma vez por conta; os dispositivos só fazem pull do nosso banco
11. Usuário sem nenhum calendário selecionado → card some do Briefing, sem estado de erro
12. Evento sem horário de fim → tratar como 1 hora de duração, marcado como estimado
13. Offline → a tela de agenda funciona com o cache local; eventos criados entram na fila normal do spec/06

## 9. Fase 2A — Mediação proativa

Depois que a Agenda estiver estável, o `ai-orchestrator` passa a detectar e avisar sobre:

- **Choque de horário** entre dois eventos confirmados
- **Deslocamento inviável**: dois eventos com locais distintos e intervalo menor que o tempo de trajeto
- **Dia sobrecarregado**: mais de N horas de compromisso, sem intervalo para as tarefas do dia
- **Conflito com hábito**: compromisso ocupando o horário habitual de um hábito com ofensiva ativa

**REQ-AGD-018** — Mediação **sugere, nunca age.** Nenhum reagendamento acontece sem o usuário confirmar.

**REQ-AGD-019** — No máximo **uma** notificação de mediação por dia, entregue no briefing matinal, não em tempo real ao longo do dia.
