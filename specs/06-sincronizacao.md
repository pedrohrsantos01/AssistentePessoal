# spec/06 — Offline e sincronização

**Prioridade:** P0. Este é o subsistema de maior risco técnico do projeto (R4 do PRD). Implemente-o **junto com o primeiro módulo**, nunca depois — retrofitar sync em um app online-first é reescrita.

---

## 1. Princípio

**Local-first.** O SQLite é a fonte da verdade para a UI. Nenhuma tela espera rede. Toda escrita segue:

```
UI → repositório → escreve SQLite → enfileira em sync_mutations → responde à UI
                                            │
                                    (em background, com rede)
                                            ▼
                          push → POST /api/v1/sync/push → pull incremental
```

**REQ-SYN-001** — Nenhum componente chama a API remota diretamente. Sempre pelo repositório.

**REQ-SYN-002** — A UI **nunca** mostra spinner esperando a rede numa ação de escrita. Atualização otimista sempre.

Esse caminho é o de escrita de domínio. Cadastro, login, renovação e recuperação de senha exigem rede por REQ-CTA-004b e passam pela interface de Identity; componentes continuam sem HTTP direto. Fila e projeção de domínio são persistidas atomicamente; falha de armazenamento desfaz feedback otimista e informa que não foi salvo. Detalhamento de engenharia em [spec/13](13-contrato-primeiro-marco.md).

Salvar uma edição de regra de hábito offline confirma sua persistência como proposta, não sua vigência. A regra anterior continua ativa até a aceitação e a data efetiva de REQ-HAB-007b. Não mostrar a nova agenda/meta como já aplicada enquanto estiver "aguardando conexão" (R6-Q25).

**REQ-SYN-015 — Autoridade na reconciliação.** O armazenamento local serve à UI e permite resposta imediata offline. O servidor valida e reconcilia os fatos durante a sincronização; os aparelhos incorporam o resultado canônico e recalculam as projeções locais de progresso. Dois aparelhos marcando o mesmo hábito no mesmo dia devem convergir para um cumprimento e uma concessão de XP. Esta divisão foi aceita no [ADR-015](../docs/adr/0015-autoridade-na-reconciliacao.md). Identidade, confirmações e rejeições têm proposta técnica em spec/13 e modelo em spec/00 §12; schemas executáveis ainda precisam ser fechados. A comunicação dos resultados segue REQ-SYN-017.

**REQ-SYN-016 — Pendências após logout.** Sair da conta não descarta alterações ainda não confirmadas pelo servidor. Elas permanecem sem expiração automática, isoladas por conta, até sincronização confirmada, descarte explícito ou exclusão confirmada da conta. A reentrada exige autenticação online como a conta de origem; é permitido usar outra conta enquanto isso, sem expor nem enviar os dados preservados. Ver [ADR-016](../docs/adr/0016-preservar-pendencias-no-logout.md) e REQ-CTA-004b/c. Revogação remota do logout offline e recuperação diante de tombstones já expirados ainda precisam de contrato técnico.

**REQ-SYN-017 — Resultado de cada alteração.** Falha transitória mantém a alteração pendente e segue o retry de REQ-SYN-005. Reenvio ou duplicação reconciliada com sucesso permanece silencioso. Rejeição definitiva preserva o conteúdo recuperável e mostra aviso discreto com motivo e opção de corrigir ou descartar; não exige modal de resolução de conflito. Uma alteração recusada não pode aparecer como sincronizada nem continuar em retry automático indefinido. A classificação de resultados e seus códigos serão definidos no contrato de push.

**REQ-SYN-018 — Registro offline e janela retroativa.** A janela de sete dias de REQ-HAB-006 limita criar agora um novo registro para um dia passado; não é prazo de validade de envio de um registro já criado legitimamente no aparelho. O caso de duas semanas offline continua suportado. Idade do envio, sozinha, não autoriza rejeitar ou descartar essa pendência. Validar os fatos e suas regras, distinguindo criação retroativa de transmissão atrasada; o formato dos metadados e os critérios de validação serão definidos no protocolo. Esse esclarecimento deriva do suporte offline existente e da retenção aceita em R2-Q6, sem alterar a janela retroativa.

**REQ-SYN-019 — Confirmação de mudança de regra.** A aceitação de uma proposta de agenda/meta devolve sua regra canônica e a data de vigência. Retry de uma proposta já aceita devolve o mesmo resultado; não adia sua vigência novamente. Rejeição mantém a regra anterior e segue REQ-SYN-017. A representação física será definida no protocolo; o comportamento está em REQ-HAB-007b.

## 2. Push

**REQ-SYN-003** — Mutações são enviadas em ordem de criação, em lotes de até 50, para `POST /api/v1/sync/push`. Cada lote carrega um `Idempotency-Key`; reenvio do mesmo lote **não** duplica nada no servidor.

**REQ-SYN-003a — Contrato versionado.** Endpoints sob `/api/v1/`. Quebra de contrato exige `/v2` e convivência das duas versões durante a transição — nunca alteração silenciosa (ver REQ-SYN-014).

**REQ-SYN-004** — A convenção vigente usa UUID v7 gerado no cliente para as entidades criadas pelo app. Nos incrementos da Fase 1, `streak_protections`, `user_achievements`, recordes de ofensiva, `effective_day_key` de `habit_rules`, calendários e eventos têm origem exclusiva no servidor (spec/00 §13; Q123, Q124, Q129, Q135, Q143). Isso permite identificar um registro, mas não garante sozinho idempotência de ações ou deduplicação entre aparelhos: identidade de envio, identidade de lançamento e identidade de cumprimento/concessão têm papéis distintos (ADR-017). As exceções para entidades de origem exclusiva do servidor e o mapeamento das identidades ainda precisam ser fechados em spec/00; não inferir que cada UUID de log autoriza um novo XP.

**REQ-SYN-005** — Retry com backoff exponencial: 1s, 2s, 4s… até 5 minutos. Após 10 tentativas, marca `failed` e mostra aviso discreto com opção de tentar de novo.

**REQ-SYN-006** — Edições ainda não enviadas podem ser coalescidas quando preservarem o resultado e o contexto necessários à reconciliação: três edições sequenciais do mesmo título podem virar uma. A coalescência não pode apagar contribuições quantitativas, sua identidade, correções ou a informação necessária para distinguir uma nova marcação de uma marcação concorrente ao desfazer. Um envio já iniciado precisa conservar sua identidade de retry; o formato será definido no contrato de push.

## 3. Pull

**REQ-SYN-007** — Pull incremental por conta via `GET /api/v1/sync/pull?cursor=...`, com cursor opaco e até 500 envelopes de transação por página. Um envelope preserva conjuntamente fato de hábito, efeitos de XP e confirmação da operação; não separar esses efeitos em cursores por módulo. Essa concretização substitui o antigo `since` por módulo. O contrato proposto de revisão, paginação, recibos e snapshot está em spec/13 §6–7; confirmação de push não avança o cursor de pull.

**REQ-SYN-008** — Gatilhos de sync: abertura do app, volta do background, a cada 5 minutos com app aberto, e ao recuperar conectividade.

**REQ-SYN-009** — Tombstones: registros com `deleted_at` são retornados no pull para propagar exclusão. Q49 (04/10/2026) confirma retenção de 90 dias para **todos os envelopes do feed**, incluindo tombstones. Q50 confirma expurgo automático diário, configurável e em lotes limitados. A reserva do feed após H enquanto um snapshot estiver válido prevalece sobre a elegibilidade por idade; a limpeza não expira pendências nem apaga estado canônico, fatos/contextos necessários à reconciliação, histórico técnico de XP, recibos, hashes de lotes ou IDs excluídos. Contrato: spec/13 §21; [plano confirmado](../.scratch/retencao-feed/spec.md). Implementação local e estado da validação: [relatório de retenção](../docs/analises/2026-10-04-retencao-fisica-do-feed.md).

Exclusão/tombstones em 30/09/2026: `habit.delete` persiste offline, invalida hábito e XP local, grava o ID excluído e reverte XP na aceitação sem devolver consumo (Q30). Pendência/ack antigo não restaura o ID; intenção recusada permanece recuperável. Snapshot conserva tombstones mesmo após expiração do cursor/feed. Exclusão extensa cruza o limite de 32 efeitos via `resync_required` e snapshot estável, inclusive depois do push. [Contrato](13-contrato-primeiro-marco.md#18-contrato-do-incremento-de-exclusão--30092026) e [evidências](../docs/analises/2026-09-30-exclusao-e-tombstones.md). A confirmação visual e a rotina física de expurgo/compactação continuam pendentes.

### 3.1 Recorte implementado em 28/09/2026

REQ-SYN-005/008 têm núcleo, adapters Expo e testes: sync na abertura/login, retorno ao primeiro plano, reconexão e a cada cinco minutos; timers/envios seguintes pausam sem rede ou fora do primeiro plano. Gatilhos concorrentes são agrupados; um pedido feito durante uma execução marca a fila como suja e, se essa execução terminar bem, outra começa logo em seguida, sem esperar os cinco minutos (falhas mantêm o backoff; auditoria de 18/12/2026, item 7). Uma resposta em trânsito pode concluir, mas a geração da sessão impede aplicar dados de outra conta. O scheduler consulta o prazo persistido antes da primeira requisição após reiniciar. Revogações pendentes usam execução independente da conta ativa.

Falhas de rede, timeout e HTTP 408/429/5xx seguem backoff; `Retry-After` em segundos ou data HTTP estabelece espera mínima, inclusive acima de cinco minutos. Gatilhos de conectividade/foreground e retry manual não encurtam essa espera. Dez falhas expõem `failed`; o retry explícito preserva o envelope. Persistência de tentativas de push: spec/00 §12.3. Contadores de pull sem push e de revogações ficam em memória por execução; fila e segredos continuam duráveis. HTTP 401/426 e falhas não transitórias interrompem tentativas automáticas e preservam dados. Q346 (19/12/2026): a falha não transitória deixa a sincronização `blocked`; a pessoa sai desse estado pela ação "Tentar novamente", que reenvia as pendências. Não há retry automático em loop a partir de `blocked`. Um lote cuja confirmação não corresponde ao enviado volta para a fila na hora, em vez de ficar "enviando" até reabrir o app.

O núcleo expõe estado e ação para a futura UI. Aviso visual, correção/descarte de rejeições e modo completo de leitura local por atualização obrigatória ainda não estão entregues. O adapter nativo foi empacotado para Android; execução HTTP em aparelho e aceite iPhone/Android continuam pendentes. [Relatório e testes](../docs/analises/2026-09-28-sincronizacao-automatica.md).

### 3.2 Recuperação implementada em 28/09/2026

O núcleo de REQ-SYN-017 expõe conteúdo/motivo/cadeia, correção transacional com novos IDs e descarte explícito por item. Filhas de uma rejeição ficam bloqueadas, fora de envio e projeção, com conteúdo preservado. Corrigir remapeia referências para as substitutas; descartar o pai mantém as filhas abertas. Resoluções sobrevivem a reinício e repetição do recibo. Rejeição recebida e bloqueio local são distinguíveis na interface.

Contextos acima de 4096 referências ficam recuperáveis sem truncamento e não seguem para o HTTP. Ciclos no lote recebem rejeição definitiva com suas referências; dependências realmente desconhecidas continuam adiadas. A interface visual, conflitos de identidade com resultado original incerto e a ampliação/compactação segura do limite continuam fora deste incremento. [Relatório](../docs/analises/2026-09-28-recuperacao-de-rejeicoes.md).

## 4. Conflitos

**REQ-SYN-010 — Reconciliação por significado da alteração.** Aceito em R3-Q11 a Q14, [ADR-017](../docs/adr/0017-reconciliacao-de-registros-e-correcoes.md). Alterações em campos independentes são combinadas: mudar título em um aparelho e prazo em outro preserva ambas. Campos dependentes, como meta e unidade, exigem validação conjunta; não combinar cegamente.

**REQ-SYN-010a — Mesmo campo concorrente.** Aceito em R4-Q15: entre alterações efetivamente concorrentes do mesmo campo, prevalece a última alteração aceita pelo servidor. Exemplo: o iPhone edita às 10h offline, o Android edita às 11h e sincroniza, e a edição do iPhone é aceita às 12h → prevalece o título do iPhone. O horário informado pelo aparelho não desempata essas alterações; a ordem de aceitação não pretende representar a ordem real da intenção.

Reenvio de uma alteração já processada conserva seu resultado original: não é nova edição e não recebe nova posição na ordem de aceitação. Quando uma ação já incorporou a anterior, respeitar essa sequência conhecida. Exclusão, desfazer cumprimento e demais regras específicas da tabela abaixo prevalecem sobre o desempate geral. O protocolo deve registrar uma ordem de aceitação inequívoca, inclusive para aceitações simultâneas; seu formato físico ainda será definido.

Exceções obrigatórias:

| Caso | Resolução |
|---|---|
| Exclusão vs edição | **Exclusão vence**, sempre |
| Marcações binárias do mesmo hábito/dia | Um cumprimento lógico e uma concessão de XP; IDs locais diferentes não criam cumprimentos distintos |
| Desfazer cumprimento vs marcação que desconhecia a correção | Desfazer prevalece, independentemente da ordem de chegada; nova marcação após incorporar a correção pode restabelecer o cumprimento |
| Lançamentos quantitativos independentes | Somar cada contribuição uma vez; desfazer retira apenas a contribuição identificada, sem afetar as demais |
| Reenvio de lançamento ou de seu desfazer | Não acrescenta nem retira quantidade novamente |
| Concessões de XP do mesmo fato lógico | Uma concessão canônica; refazer após reversão restaura seu valor e dia originais, sem outro consumo do teto |
| Contadores derivados (`user_progress`, `habit_streaks`) | **Nunca sincronizados.** Sempre recalculados localmente a partir dos fatos. Exceção decidida em Q135 (15/11/2026): o recorde `habit_streaks.longest_streak` é materializado no servidor e chega pelo pull; a ofensiva atual continua local (§8) |
| Proteções de ofensiva e XP de conquistas | Autoridade do servidor (Q123, Q124, 15/11/2026): o cliente só projeta provisoriamente; nunca envia proteção ou XP calculados (§8) |

**REQ-SYN-011** — Conflitos cobertos pelas regras automáticas e duplicações reconciliadas não geram diálogo no v1. Rejeição definitiva de uma alteração é um resultado distinto: exige o aviso discreto e a preservação previstos em REQ-SYN-017. A regra de silêncio não autoriza ocultar uma rejeição como se fosse salvamento concluído.

O protocolo deve distinguir o que o aparelho já havia incorporado ao produzir uma nova ação; comparar apenas horários não demonstra isso. O formato dessa evidência e as constraints serão especificados antes da implementação. As regras de cumprimento binário não devem ser estendidas silenciosamente a desfazer conclusão recorrente ou a zerar todos os lançamentos quantitativos.

Para desfazer conclusão recorrente, aplicar a regra específica de REQ-TAR-005b, aceita em R5-Q20: sucessora usada impede o desfazer. A confirmação/rejeição precisa reconciliar tarefa, série e XP de forma coerente. A indisponibilidade de informação sobre outro aparelho não autoriza apagar trabalho posterior.

## 5. Migrations locais

**REQ-SYN-012** — O SQLite local tem versão de schema própria, com migrations sequenciais aplicadas na abertura. Migration nunca perde dado do usuário. Toda migration tem teste com banco de exemplo da versão anterior.

**REQ-SYN-013** — Se a migration falhar, o app entra em modo de recuperação. Ressincronizar do servidor não pode apagar a única cópia de pendências locais, inclusive de contas sem sessão ativa: é necessário preservá-las e preservar os dados necessários à sua recuperação antes de reconstruir o banco. Sem recuperação segura, interromper a reconstrução e informar o problema; descarte exige escolha explícita. O procedimento técnico será definido com o contrato de migrations.

Concretização parcial em 28/09/2026: abertura de conta/instalação recusa histórico Drizzle desconhecido e devolve erro tipado quando a migration falha. Fecha o handle e interrompe a abertura, preservando arquivos e pendências; não reconstrói bancos automaticamente. Testes com SQLite real exercitam rollback, nova tentativa, conta inativa e fence de logout. A UI de recuperação e eventual exportação/reparo de arquivo corrompido continuam pendentes; [relatório](../docs/analises/2026-09-28-abertura-segura.md).

Concretização do núcleo de recuperação em 08/10/2026 (Q51=A): owner público conserva bloqueio da instalação e oferece diagnóstico/retry; sessão conserva o bloqueio da conta e revalida geração/estado antes de publicar abertura tardia. Falhas de abertura/PRAGMA/migration/inicialização permanecem distintas, sem tratar erro genérico como corrupção. Arquivos e pendências preservados; nova tentativa não reconstrói. [Contrato §22](13-contrato-primeiro-marco.md), [provas e limites](../docs/analises/2026-10-08-recuperacao-da-abertura-local.md). UI/aceite nativo e reparo/exportação/reconstrução permanecem separados.

## 5.1 Compatibilidade entre versões do app

**REQ-SYN-014** — Dois aparelhos do mesmo usuário podem estar em versões diferentes do app. Regras:
- Campos adicionais opcionais e tipos explicitamente compatíveis podem ser ignorados. Efeito obrigatório desconhecido nunca avança o cursor perdendo uma parte essencial da transação; quem exige a atualização é o servidor, pela versão mínima (`426`). O sync usa schemas de mensagens, não replicação arbitrária de tabelas (spec/13 §7)
- Toda coluna nova nasce **nullable ou com default**; migration que quebra versão antiga é proibida sem versão mínima obrigatória
- O app envia sua versão no cabeçalho; o servidor mantém `min_supported_version` numa tabela de config e responde `426 Upgrade Required` abaixo dela
- Abaixo da versão mínima, o app entra em **modo somente leitura local** com aviso de atualização obrigatória — nunca sincroniza com schema incompatível

Concretização do núcleo em 29/09/2026: restrição persistida por instalação, compartilhada entre identidade e sync. Mesmo build não contorna por retry/reinício/logout; outro build conserva leitura até confirmação online válida na geração atual. Leitura e logout local permanecem; novas intenções, correção/descarte e aplicação de respostas ficam protegidos. O scheduler expõe `update_required` e a sessão expõe o modo de acesso. API consulta a tabela global criada por Flyway V3, compara versões numericamente e falha com 503 quando não pode ler a política. Modelo físico em spec/00 §12.8; [testes e limites](../docs/analises/2026-09-29-compatibilidade-e-leitura-local.md). O aviso visual e o aceite nativo continuam pendentes do protótipo/aparelhos.

Q341 (19/12/2026, auditoria de segurança): só o sinal explícito do servidor — `426` com `unsupported_version` — persiste a restrição do build. Uma resposta que o app não consegue ler ou que sai do schema (inclusive um kind desconhecido) é falha temporária: o cursor fica onde estava, a sincronização tenta de novo com espera crescente e o aviso fala em problema no servidor, não em atualizar o app. A quebra de contrato continua governada pela versão mínima (REQ-SYN-020).

## 6. Edge cases mapeados

1. 500 mutações offline por 2 semanas → envio em lote com progresso; nunca timeout único
2. App morto pelo sistema no meio do push → fila é persistida, retoma do ponto (é por isso que a fila fica no SQLite, não em memória)
3. Dois dispositivos editam a mesma tarefa offline → combinar campos independentes; no mesmo campo concorrente, prevalece a última alteração aceita pelo servidor, conforme REQ-SYN-010a
4. Relógio do dispositivo errado → não usá-lo para desempatar edições concorrentes. Respeitar a sequência conhecida e a ordem de aceitação do servidor, sem transformar retries em novas edições; validação de datas de domínio permanece separada
5. Conta excluída no servidor, dispositivo offline → descartar dados dessa conta somente após confirmação inequívoca de exclusão. Um `401` isolado exige tratamento de autenticação e preservação das pendências, pois não comprova exclusão. A sinalização é o `401 account_deleted` (Q351/G271, spec/01 §4); o tratamento no app está em "Conta excluída" abaixo
6. Rede lenta e instável → timeout de 15 s por lote, com retomada
7. Usuário troca de fuso offline → `day_key` já gravado permanece; nada é reinterpretado
8. Storage do dispositivo cheio → falha de escrita é capturada, avisada e não corrompe o banco
9. Aparelho antigo com versão defasada do app → REQ-SYN-014; nunca corromper dado por incompatibilidade
10. App desinstalado e reinstalado → banco local vazio, pull completo; o token de push antigo é invalidado pelo servidor ao receber erro do Expo (spec/10 §6)

### Conta excluída — 19/12/2026 (REQ-CTA-011, Q349–Q353)

Só o `401` com código `account_deleted` comprova a exclusão. Ele pode chegar no push, pull, snapshot, recibos, renovação de sessão, Agenda, exportação ou na própria exclusão; nenhum desses caminhos tenta renovar a sessão depois dele. A decisão é uma função pura (`refusalOutcome`): `account_deleted` apaga; qualquer outro `401` (inclusive `session_invalid`) só pede novo login e preserva dados e pendências; `403 invalid_credentials` da exclusão é senha errada e não mexe em nada.

Ao apagar, o app fecha a conta e remove do aparelho o banco dela inteiro (dados de domínio, fila de pendências, estado de sync, cursores, preferências sincronizadas e a agenda de notificações), as credenciais e revogações dela no cofre, e os arquivos de exportação deixados no cache. A sessão fica bloqueada e a entrada mostra "Esta conta foi excluída". Bancos, pendências e chaves de outras contas no mesmo aparelho não são tocados (spec/01 edge case 8), nem as preferências da instalação (aparência, aviso de permissão de notificação e fuso mantido), que não pertencem à conta. Notificações já agendadas saem porque nenhuma conta fica ativa. O banco é apagado antes das credenciais: se o app parar no meio, a sessão ainda abre uma cópia vazia, cuja próxima requisição recebe `account_deleted` e apaga de novo. Se a remoção do banco falhar, a conta reabre como estava e a próxima recusa repete a tentativa.

## 7. Testes obrigatórios

`sync.test.ts`: fila persistente sobrevivendo a reinício simulado; coalescência; exclusão vs edição; log duplicado no mesmo dia; pull incremental sem lacuna; retomada após falha no meio do lote; logout offline seguido de reentrada online sem perda; isolamento ao alternar contas; pendência sem descarte por idade; rejeição definitiva recuperável sem retry automático indefinido; `401` sem descarte local; recuperação de migration sem perder pendências.

Cenários acrescentados em R3: desfazer vs marcação concorrente nas duas ordens de chegada; remarcar após incorporar correção; soma de contribuições e reversão individual; retry de incremento e de reversão; título e prazo editados separadamente; ciclo de desfazer/refazer com uma concessão de XP. A coalescência deve preservar esses resultados.

Cenários acrescentados em R4-Q15: edição anterior no relógio do aparelho aceita depois vence o mesmo campo concorrente; retry da edição já processada não sobrescreve uma edição posterior; relógios incorretos não mudam o desempate; sequência conhecida e regras específicas de desfazer/exclusão continuam prevalecendo.

## 8. Contrato aditivo da Fase 1 — 15/11/2026

Origem: Q107, Q108, Q123, Q124, Q129, Q143, Q146, Q155 e Q160 (G27, G28, G43, G44, G49, G63, G66, G75, G80), aprovadas por Pedro em 15/11/2026. Modelo de dados em [spec/00 §13](00-modelo-de-dados.md#13-incrementos-da-fase-1-após-o-m1--decisões-de-15112026). Cada comando entra com a fatia do seu módulo, nunca antes (CLAUDE.md §1).

**REQ-SYN-020 — Extensão aditiva sem /v2.** Os comandos e kinds abaixo ampliam `/api/v1/sync/push` e `/api/v1/sync/pull` sem quebrar mensagens m1.1 (REQ-SYN-003a). Seguem o padrão dos hábitos: `operation_id`/`client_sequence` idempotentes, recibo por operação, revisão da conta compartilhada pelos efeitos da transação, LWW por campo pela ordem de aceitação (REQ-SYN-010a) e exclusão vence (§4). Um kind essencial desconhecido nunca avança o cursor descartando-o; a exigência de atualização vem do `426` do servidor (REQ-SYN-014, Q341). Schemas executáveis de cada comando/kind acompanham a fatia que os introduz. Q206 (15/11/2026): não há protocolo novo; o cabeçalho continua `X-Ritmo-Protocol: m1.1`. O deploy de cada fatia que introduz kinds novos sobe `app_compatibility.min_supported_version`, e builds anteriores recebem `426` (§5.1, REQ-SYN-014) em vez de falhar a validação do pull. Q262 (21/11/2026): o mesmo vale para o deploy que acrescenta campos a kinds existentes (ex.: `reminderTimes` no `habit`, `source` em `habit.mark`), para um app antigo não regravar a entidade perdendo os campos novos.

### 8.1 Comandos de push

| Comando | Regra |
|---|---|
| `task.create` | Cria tarefa, subtarefa (`parentId`, um nível, sem prazo/XP) ou primeira ocorrência de série recorrente com seus dados de série. `dueDate` XOR `dueAt` (Q94); `tagIds` como conjunto; `reminderEnabled` default `true` (Q113). `createdAt` do cliente; servidor recusa futuro (Q96), salvo até 5 min à frente do aceite, gravado como o aceite (Q263) |
| `task.patch` | Só os campos alterados; LWW por campo. `tagIds` substitui o conjunto inteiro (Q108). Qualquer patch limpa `generated_untouched` (Q102). "Só esta" altera somente a ocorrência aberta (Q103) |
| `task.complete` / `task.uncomplete` | `completedAt` do cliente, recusado se futuro (Q96), salvo até 5 min à frente do aceite, gravado como o aceite (Q263). Conclusão de ocorrência gera a sucessora na mesma transação (Q102, Q104). Desfazer é rejeitado se a sucessora perdeu `generated_untouched` no servidor (REQ-TAR-005b). Tarefa, série e XP reconciliam juntos. Q194 (15/11/2026): `task.complete` de ocorrência leva `successorTaskId` e os IDs das subtarefas copiadas, gerados no cliente (UUID v7); se outro aparelho já gerou aquela posição, o recibo é `reconciled`, a sucessora local é substituída pela canônica e operações pendentes sobre o ID local viram rejeição recuperável (REQ-SYN-017). Q195 (15/11/2026): o desfazer aceito retira a sucessora por `withdrawnAt`, sem tombstone nem `sync_deleted_ids`; refazer a restaura com o mesmo ID e posição |
| `task.delete` | Enfileirado só depois dos 5 s locais de desfazer; desfazer nesse intervalo cancela sem envio (Q98). Reverte XP se dentro de 24 h de `completedAt`, preserva depois (Q95). Grava tombstone e `sync_deleted_ids` (kind `task`). Na tarefa-pai, exclui as subtarefas em cascata na mesma transação; o desfazer local restaura todas (Q178, 15/11/2026) |
| `task.skipOccurrence` | "Pular esta": grava `status = skipped` com a posição preservada, sem XP, e gera a próxima (Q106, Q177 (15/11/2026)). Q265 (21/11/2026): `occurredAt` mais de 5 min à frente do aceite é `day_invalid`; a data da sucessora sai do `occurredAt`, e o `createdAt` gravado é `min(occurredAt, aceite)`. O mesmo vale para o cancelamento de ocorrência por `task.patch` e para o instante do `task.uncomplete` |
| `series.split` | "Esta e as próximas": encerra a série antiga antes da posição atual e cria a nova a partir da ocorrência, com regra editada e COUNT restante (Q103). IDs da nova série vêm do cliente |
| `series.end` | "Excluir a série": grava `ended_at`; concluídas preservadas (Q106) |
| `tag.create` / `tag.patch` / `tag.delete` | Entidade própria (Q108). `tag.delete` remove a etiqueta dos conjuntos das tarefas na mesma transação e grava `sync_deleted_ids` (kind `tag`) |
| `habit.proposeRule` | Proposta de agenda/meta (Q129). Uma proposta pendente por hábito: a ainda não enviada é coalescida na fila. Aceitação devolve a regra canônica e o `effective_day_key` calculado pelo servidor; retry devolve o mesmo resultado (REQ-SYN-019). |
| `habit.correctType` | Troca tipo, unidade, agenda e meta de um hábito sem registros, com os mesmos campos da criação (Q130, Q323). A correção ainda não enviada é substituída pela seguinte na fila; as propostas de regra anteriores a ela deixam de valer. Com qualquer registro aceito, mesmo desfeito, é rejeição definitiva `habit_type_locked` (Q324), e o app oferece arquivar e criar outro. O que outro aparelho registrou ou propôs no tipo ou na unidade anterior e chega depois recebe `habit_type_changed` (Q326) |
| `habit.addContribution` / `habit.revertContribution` | Lançamento quantitativo com ID do cliente e `amount` decimal (Q127, Q128); reverter retira só a contribuição identificada. XP ao cruzar a meta, reversão ao cair abaixo, restauração ao recruzar |
| `habit.patchMetadata` (ampliado) | Acrescenta `reminderTimes` (até 3, LWW, Q112) e arquivamento/reativação por `archivedAt` (Q134) |
| `habit.create` e `habit.mark` (fatia 8) | Q248 (21/11/2026): `habit.create` aceita `reminderTimes` (até 3, `HH:MM` no fuso do perfil, Q250), e `reminderTimes` em `habit.patchMetadata` e no kind `habit` entram já na fatia 8; `archivedAt` continua em Hábitos ampliados. Q259 (21/11/2026): `habit.mark` aceita `source` opcional (`manual`/`notification`, ausente = `manual`), gravado no fato binário. Em 21/12/2026 (V38), aceita também `assistant_text` e `assistant_voice`; a sessão web recusa os dois com `invalid_request`, porque não expõe o assistente. Q257: a ação rápida envia o `dayKey` do dia lembrado |
| Registro de hábito negativo | `resisted`/`relapse` exclusivos no dia; vale a última ação aceita (Q133) |
| `calendar.select` | Seleciona/desmarca calendário; LWW de `is_selected` (Q143) |
| `event.create` | Cria no calendário primário do Google o evento confirmado pela tool `create_event`: `calendarEventId` (UUID v7 do cliente), `title` (até 500), `startsAt`, `endsAt`, `timeZone`, `location` ou nulo. Fica retido 10 s na fila local antes do primeiro envio (G279). O push grava a linha `origin = local` e responde; a criação no Google acontece depois, fora da transação. Sem escopo de escrita ou com o acesso revogado, é aceito e nasce `failed`. Sem conexão viva é `resource_inaccessible`; id já usado é `id_content_conflict` (Q192, issue 04 do assistente) |
| `event.retry` | "Tentar de novo" de um evento `failed`: só `calendarEventId`. Volta a `pending` no calendário primário da conexão atual. Se o evento não está `failed` ou a conexão ainda não pode escrever, é aceito sem efeito, então dois aparelhos podem pedir. Evento desconhecido ou de outra conta é `resource_inaccessible`. Dar o acesso de escrita já devolve a `pending` os que falharam, sem este comando (REQ-AGD-014a). A sessão web recusa `event.create`, `event.retry` e `event.discard` |
| `event.discard` | "Descartar" de um evento `failed`: só `calendarEventId`. Remove a linha (`deletedAt`, sem título e local) e publica a remoção; não precisa de conexão. Se o evento não está `failed`, é aceito sem efeito. Evento desconhecido ou de outra conta é `resource_inaccessible` (REQ-AGD-014b) |
| `assistantAction.report` | Desfecho da ação gravada pelo servidor no `/interpret` (confirmada, rejeitada, executada, desfeita). Desfazer é o comando de domínio inverso, enfileirado à parte (Q155) |
| `profile.patch` (ampliado) | Preferências LWW por campo: `streaksEnabled`, `streakReminderTime` (Q125), `briefingLayout` (lista inteira, Q146), `briefingTime` (Q148) |

No recorte de lembrete de ofensiva, `profile.patch` aceita `streakReminderTime` no formato `HH:MM` ou `null` para desligar. O pull e o snapshot nativos trazem o mesmo campo no perfil. Payloads nativos anteriores podem omiti-lo e o cliente interpreta ausência como desligado. O adaptador da PWA conserva a projeção anterior. A publicação do contrato nativo segue Q262.

Os nomes `habit.proposeRule`, `habit.addContribution`/`habit.revertContribution` e `profile.patch` são designações deste spec; o contrato executável da fatia fixa o nome final sem mudar a semântica. O registro do hábito negativo é `habit.recordNegative`, com `status` `resisted` ou `relapse` (REQ-HAB-012). O adaptador da PWA não projeta hábitos negativos e recusa esse comando. Também recusa `habit.correctType` e não projeta hábitos corrigidos.

No recorte quantitativo diário, `habit.create` com `habitType=quantitative` exige `unit` e `targetAmount`. `habit.addContribution` envia `habitId`, `contributionId` gerado no cliente, `dayKey`, `timeContext` e `amount`. `habit.revertContribution` recebe a mesma identidade e contexto do dia, sem valor. `targetAmount` e `amount` trafegam como texto decimal positivo com ponto e três casas, preservando a precisão de `numeric(12,3)`. As projeções `habitRule` e `habitContribution` trazem a vigência da regra e a reversão do lançamento, respectivamente. O estado `habitDay` mantém a identidade do cumprimento usada pelo XP. A PWA preserva o formato do M1 e a publicação do contrato nativo segue Q262.

O comando nativo `habit.proposeRule` aceita `habitId` e `targetAmount` no recorte da meta quantitativa diária. O servidor devolve a versão aceita no kind `habitRule` com a data efetiva. O reenvio usa a identidade dessa versão. As contribuições seguem independentes da proposta. A publicação exige um cliente que desempate versões da mesma data pela revisão e segue Q262.

Para hábitos binários no Android, `habit.create` aceita `scheduleKind: weekdays` com a lista de dias ISO únicos em `weekdays`. `habit.proposeRule` passa a aceitar `schedule` (diária ou dias fixos) como alternativa a `targetAmount`. A regra binária canônica retorna `targetAmount: null` e inclui `weekdays` quando aplicável. A agenda efetiva é a do dia de destino. O adaptador PWA de contrato legado continua aceitando criações binárias diárias e omite o kind `habitRule` e os hábitos criados com `scheduleKind: weekdays`.

### 8.2 Kinds de pull

| Kind | Conteúdo |
|---|---|
| `task` | Tarefa/subtarefa/ocorrência, com `tagIds`, `seriesId`, `seriesPosition`, `generatedUntouched`, `reminderEnabled`, `withdrawnAt` (Q195 (15/11/2026)) |
| `taskSeries` | Regra, âncora, `until`/`count`, `endedAt` e campos-modelo da sucessora (Q193 (15/11/2026)) |
| `tag` | Nome e cor |
| `habitRule` | Versão aceita com `effectiveDayKey` |
| `habitContribution` | Contribuição com `revertedAt` |
| `habitStreak` | Somente o recorde `longestStreak` (Q135) |
| `streakProtection` | Dia protegido e `releasedAt`, calculados pelo servidor (Q123) |
| `achievement` | Conquista concedida (`code`, `unlockedAt`, `dayKey`) com seu XP em `xpGrant` (Q124) |
| `calendar` | Calendário com `isSelected`; sem tokens |
| `calendarEvent` | Evento da janela −30/+90 dias; no SQLite é cache somente leitura (Q143), que aceita `origin = local` só nos estados `pending`/`failed` (Q192 (15/11/2026)) |
| `calendarAccount` | Estado da conexão Google sem segredos: `id`, `provider`, `status`, e-mail exibido e `scopes` (Q181 (15/11/2026)) |

`profile` passa a carregar os campos de preferência de spec/00 §13.6. `sync_deleted_ids` passa a aceitar `entity_kind` `task` e `tag`, além de `habit` (Q107); a ampliação do `CHECK` da V1 exige migration nova.

O recorte de ofensivas sincroniza `profile.patch` com `patch.streaksEnabled` e entrega `streaksEnabled` no perfil nativo. A ausência no perfil legado equivale a `true`. O tipo `task` ganha `completionDayKey` opcional e anulável. O valor representa o `dayKey` aceito da conclusão atual, com recuperação do histórico comprovado conforme spec/00 §13.1. O adaptador HTTP PWA mantém o formato anterior do perfil e da tarefa. A implantação do contrato nativo segue Q262.

O cliente capaz solicita proteções com `X-Ritmo-Streak-Protections: 1` nos endpoints nativos de pull e snapshot. Upgrade de cursor legado requer nova cópia consistente. O início de um pull novo ou a criação do snapshot atualiza as proteções sob a trava normal da conta. O kind `streakProtection` traz `protectionId`, `dayKey`, `releasedAt` anulável e `revision`. Um envelope exclusivo do servidor contém até 32 proteções e `operationResults` vazio. O pull completo confirma `streakProtectionsThrough`. Snapshots incluem as reservas ativas. Clientes sem a capacidade conservam o contrato anterior e seu cursor avança também sobre revisões exclusivas de proteções.

O cliente capaz solicita `X-Ritmo-Achievement-Rewards: 1` no push nativo e nos endpoints de pull e snapshot. O servidor reavalia em novos ciclos de pull, no snapshot e após aceitar cumprimentos ou conclusões via push capaz. Conquistas e suas concessões compõem um envelope exclusivo do servidor com até 32 entidades, sem recibo artificial. O kind `achievement` carrega `achievementId`, `code`, `unlockedAt`, `dayKey` e `revision`. O `xpGrant` usa origens `achievement` ou `streak_milestone`, módulo `achievements` e custo zero. As respostas do push preservam a confirmação da intenção enviada. Snapshots incluem os prêmios e clientes sem a capacidade avançam sobre essas revisões sem recebê-las. O upgrade do cursor requer uma nova cópia consistente.

O cliente capaz solicita a Agenda com `X-Ritmo-Agenda: 1` nos endpoints nativos de pull e snapshot (spec/12, Agenda issue 01, 16/12/2026). O kind `calendarAccount` traz `calendarAccountId`, `provider`, `status`, `email` (id do calendário primário, que é o e-mail da conta Google), `scopes`, `deletedAt` anulável e `revision`. Conectar, reconectar e desconectar geram um envelope exclusivo do servidor, sem recibo; a desconexão chega como a mesma projeção com `deletedAt`. Snapshots incluem só a conexão ativa. Na issue 02 entram o kind `calendar` (`calendarId`, `calendarAccountId`, `name`, `color`, `isPrimary`, `isSelected`, `deletedAt`, `revision`) e o comando `calendar.select`; a importação e a remoção de calendários usam envelopes do servidor de até 32 entidades, e a desconexão remove os calendários antes da conexão. Um envelope de `calendar.select` aceito só chega a clientes com `X-Ritmo-Agenda`. Na issue 03 entra o kind `calendarEvent` (`calendarEventId`, `calendarId`, `title`, `description`, `location`, `allDay`, `startsAt`/`endsAt` para evento com horário, `startDate`/`endDate` com fim exclusivo para dia inteiro, `timeZone`, `status`, `cancelledAt`, `origin`, `syncStatus`, `deletedAt`, `revision`), em envelopes do servidor de até 32 entidades. O snapshot leva os eventos vivos que já entraram no feed e terminam depois de −30 dias; o feed leva toda mudança de evento já publicado e os eventos que passam a caber em +90 dias. Clientes sem a capacidade avançam sobre essas revisões sem recebê-las; o upgrade do cursor requer nova cópia consistente. A conexão em si usa endpoints online (`/api/v1/agenda/google/connect`, `/complete` e `DELETE /api/v1/agenda/google`), fora do push.

**Nunca entram no pull, no feed ou em snapshot:** `assistant_actions` e `ai_usage_quota` (Q155, Q156); `ai_provider_credentials`, inclusive a chave BYOK, que só volta como últimos 4 dígitos por endpoint próprio (Q160); `calendar_accounts` com refresh token, `sync_token` e hash do canal (Q142, Q143); dessa tabela só a projeção sem segredos do kind `calendarAccount` entra no pull (Q181). Chave BYOK e tokens OAuth também nunca trafegam em envelopes de push: usam endpoints online próprios.

### 8.2.1 Nomes finais aplicados — fatia 6, issue 01 (15/11/2026)

Contrato executável em `contracts/primeiro-marco/build_contract.py` (schemas `CreateTaskCommand`, `PatchTaskCommand`, `CompleteTaskCommand`, `UncompleteTaskCommand`, `DeleteTaskCommand`, `CreateTagCommand`, `PatchTagCommand`, `DeleteTagCommand`, `Task`, `Tag`). Os comandos de série (`task.skipOccurrence`, `series.split`, `series.end`), o kind `taskSeries`, `successorTaskId` e `withdrawnAt` entram com as issues 07/08.

- `task.create`: `taskId`, `title` (1–500 pontos de código), `notes` (nulo ou 1–5.000), `priority`, `dueDate` (data civil) e `dueAt` (instante), nunca os dois não nulos, `parentId`, `tagIds` (até 20, sem repetição), `reminderEnabled`, `sortOrder`, `createdAt`.
- `task.patch`: `taskId` + `patch` com ao menos um de `title`, `notes`, `status` (`todo`/`doing`/`canceled`; `done` só por `task.complete`, `skipped` só por "pular esta"), `priority`, `tagIds` (conjunto inteiro), `reminderEnabled`, `sortOrder` e o prazo. O prazo é um único campo LWW: `dueDate` e `dueAt` vêm sempre juntos no patch, no máximo um não nulo, para que edições concorrentes nunca violem Q94.
- `task.complete`: `taskId`, `completedAt`, `dayKey`, `timeContext`. `task.uncomplete` e `task.delete`: só `taskId`.
- `tag.create`: `tagId`, `name` (1–40), `colorToken` (nulo = sem cor). `tag.patch`: `tagId` + `patch` com `name` e/ou `colorToken`. `tag.delete`: `tagId`.
- Kind `task`: os campos acima mais `status`, `seriesId`, `seriesPosition`, `generatedUntouched`, `completedAt`, `createdAt`, `updatedAt`, `deletedAt`, `revision`. Kind `tag`: `tagId`, `name`, `colorToken`, datas e `revision`. `tombstone.entityKind`: `habit|task|tag`. Q271 (21/11/2026): o tombstone de uma ocorrência de série (`entityKind = task`) leva também `seriesId` e `seriesPosition`, opcionais e sempre juntos; os demais tombstones não os têm. Sem migration: `tasks` já guarda os dois.
- XP: `xpGrant` e `xpDecision` ganham `sourceType` (`habit_log`|`task_completion`) e `sourceId`, opcionais nos de hábito (que mantêm `habitDayId`) e obrigatórios nos de tarefa (sem `habitDayId`). `xpBudget.module` passa a `habits|tasks`; a chave local e do servidor de `xpBudget` passa a `dayKey:module`. A chave de `xpDecision` continua `habitDayId` para hábitos e é `sourceId` para tarefas.
- Até a issue 03, o servidor valida a forma desses comandos e rejeita todos com `validation_failed`.
- Issue 03 (16/11/2026): o servidor aceita `task.create` (tarefa raiz; `parentId` não nulo segue `validation_failed` até a issue 04; `tagIds` só de etiquetas ativas da conta, senão `resource_inaccessible`), `task.complete` e `task.uncomplete`. `createdAt`/`completedAt` posteriores ao instante de aceitação são `day_invalid` (Q96); Q263 (21/11/2026): até 5 min à frente são aceitos e gravados como o instante de aceitação (constante `ClientInstant.TOLERANCE`), e o `dayKey` é conferido contra o `completedAt` enviado; `dayKey` precisa ser o dia lógico de `completedAt` no `timeContext` do comando e no máximo um dia à frente do dia lógico do perfil. Concluir de novo uma tarefa `done` (outro aparelho) preserva o primeiro `completedAt` e não gera nova decisão de XP. O fim da janela de 24 h de `task.uncomplete` é o `occurredAt` do envelope (relógio do cliente, Q96).
- Issue 04 (16/11/2026): o servidor aceita `task.patch`, `task.delete` e `tag.create`/`tag.patch`/`tag.delete`, e `task.create` com `parentId`. Subtarefa: pai ativo da conta (senão `resource_inaccessible`), pai sem `parent_id`, subtarefa sem prazo (criação ou patch) e no máximo 50 ativas por pai; as violações são `validation_failed`. Patch e exclusão de tarefa excluída ou de outra conta: `resource_inaccessible` (exclusão vence, edge case 10). `status` no patch saindo de `done` reabre a tarefa: limpa `completedAt` e reverte o XP se `occurredAt` estiver em até 24 h da âncora (Q95/Q196); o mesmo vale para `task.delete` de tarefa concluída. `canceled` nunca concede. `task.delete` da pai grava tombstone e `sync_deleted_ids` da pai e de cada subtarefa ativa na mesma revisão (Q178); acima de 32 entidades o ack leva só os tombstones e o pull pede `resync_required` (caminho existente). `tagIds` (criação ou patch) ignora etiqueta excluída nesta conta (§8.3) e recusa com `resource_inaccessible` etiqueta desconhecida ou de outra conta. Nome de etiqueta: NFC sem espaços nas pontas, 1–40 pontos de código; duplicado entre ativas pela `title_key` dá `title_unavailable`. `tag.delete` remove as associações e sobe a revisão das tarefas afetadas na mesma transação. A `title_key` passou para `shared/TitleKey`, usada por hábitos e etiquetas.
- Issue 07 (16/11/2026), séries recorrentes. Schemas `NewTaskSeries`, `SkipOccurrenceCommand`, `SplitSeriesCommand`, `EndSeriesCommand`, `TaskSeries`, `RRule`, `LocalTime`.
  - `task.create` ganha `series` opcional (`seriesId`, `rrule`, `anchorDate`): a tarefa nasce como posição 1. Exige tarefa raiz com prazo cuja data civil (no fuso do perfil) é a âncora (Q105); o modelo (Q193) é a própria tarefa.
  - `task.complete` ganha `successorTaskId` (nulo quando o cliente não projeta sucessora) e `successorSubtaskIds` (na ordem das subtarefas-modelo), opcionais para builds anteriores. A sucessora nasce na mesma transação com `generatedUntouched = true`, o modelo da série, `reminderEnabled` da ocorrência concluída, subtarefas `todo` e `createdAt` = `completedAt`. "Hoje" (Q198) e o fuso da hora do prazo são os do `timeContext` do comando. Sem ID do cliente, ou com menos IDs que subtarefas-modelo, o servidor gera UUID v7. Se a ocorrência já estava `done` ou a posição já existe, o recibo é `reconciled` e os IDs do cliente ficam sem uso (Q194); pendências sobre eles recebem `resource_inaccessible`.
  - `task.skipOccurrence` (`taskId`, `timeContext`, `successorTaskId`, `successorSubtaskIds`): só ocorrência `todo`/`doing` (senão `validation_failed`); grava `skipped`, sem XP, e gera a próxima como uma conclusão no `occurredAt`. Pular de novo uma ocorrência já pulada é `reconciled`.
  - `series.split` (`taskId`, `seriesId` novo, `rrule`, `anchorDate`): ocorrência aberta e raiz, com prazo na âncora; encerra a série antiga (`endedAt`) e move a ocorrência para a posição 1 da nova série, cujo modelo é a ocorrência como está. O cliente envia a regra editada já com o COUNT restante (Q103). O mesmo comando torna recorrente uma tarefa sem série (recorrência definida na edição). O patch "esta e as próximas" da ocorrência vai antes, no mesmo lote.
  - `series.end` (`seriesId`): grava `endedAt`; repetir é `reconciled`. A ocorrência aberta não é excluída pelo comando: "Excluir a série" envia `series.end` e `task.delete` da ocorrência no mesmo lote.
  - `taskSeries` no pull/snapshot: `seriesId`, `rrule` canônica, `anchorDate`, `untilDate`, `count`, `endedAt`, `endReason` (Q243, issue 11), `templateTitle`, `templateNotes`, `templatePriority`, `templateTagIds`, `templateDueTime` (`HH:MM`), `templateSubtasks` e datas/revisão. Sem tombstone: série não é excluída, só encerrada.
  - Regra fora do subconjunto Q208 é `validation_failed`. Q222 (16/11/2026): âncora fora da regra é aceita; a posição 1 é a primeira data ≥ âncora que casa com a regra, o servidor move o prazo da ocorrência para essa data (mesma hora local do modelo) e grava `anchor_date` = essa data. Regra sem nenhuma data a partir da âncora é `validation_failed`. O código `anchor_mismatch` deixou de existir.
  - Q237 (16/11/2026): `task.patch` com `status = canceled` na ocorrência aberta (`todo`/`doing`) gera a próxima como `task.skipOccurrence`, no `occurredAt`; o comando aceita `timeContext`, `successorTaskId` e `successorSubtaskIds` opcionais (sem eles, fuso do perfil e IDs gerados no servidor). Posição já gerada por outro aparelho é `reconciled`.
  - Correção de 20/11/2026 (issue 10): `task.patch` de status que reabre uma ocorrência `done` ou `canceled` (para `todo`/`doing`) aplica a mesma regra de `task.uncomplete` (retira a sucessora intocada ou recusa com `successor_in_use`, sem efeito). `done → canceled` mantém a sucessora (Q240 (20/11/2026)).
  - Q241 (20/11/2026, issue 11): `task.complete` de uma ocorrência `canceled` grava `done` com XP normal e não gera sucessora (a do cancelamento já existe, Q237); o recibo é `accepted`.
  - Q266 (21/11/2026, issue 12): `task.complete` de uma ocorrência `skipped` (corrida pular × concluir entre aparelhos) é aceito como Q241: `done` com XP normal e sem nova sucessora. Antes era `validation_failed`.
  - Q265 (21/11/2026, issue 12): `task.skipOccurrence`, `task.patch` que cancela ocorrência aberta e `task.uncomplete` recusam `occurredAt` mais de 5 min à frente do aceite (`day_invalid`). A data civil da sucessora sai do instante do aparelho; `createdAt` da sucessora e o instante da reversão de XP gravam `min(cliente, aceite)`.
  - Q270 (21/11/2026, issue 12): a hora local do modelo numa data com salto de horário de verão avança pela duração do salto (02:30 → 03:30).
- Issue 08 (16/11/2026), desfazer com sucessora (REQ-TAR-005b, Q102, Q195). Código de negócio novo `successor_in_use` e campo opcional `withdrawnAt` em `Task`.
  - `task.uncomplete` de ocorrência `done` cuja série tem posição posterior não retirada: aceito só se essa sucessora ainda tem `generatedUntouched`, está `todo` e não foi excluída. Então a sucessora e as subtarefas dela recebem `withdrawnAt` (sem tombstone nem `sync_deleted_ids`) e a anterior reabre, na mesma transação; XP segue REQ-TAR-004/Q196. Senão, rejeição definitiva recuperável `successor_in_use`, sem efeito. Sem sucessora (série encerrada ou esgotada), é o desfazer comum.
  - Marca limpa por ação do usuário: `task.patch`, `task.complete`, `task.uncomplete` (de `done`), `task.skipOccurrence`, `task.delete` e `series.split` na própria tarefa, e qualquer criação, edição, conclusão ou exclusão de subtarefa dela. Geração, sync e `tag.delete` não limpam.
  - Tarefa retirada fica fora de alcance: comandos sobre ela ou suas subtarefas recebem `resource_inaccessible`. O pull/snapshot a envia com `withdrawnAt` preenchido; o cliente a oculta das listas e a guarda para o refazer.
  - Refazer (`task.complete` ou `task.skipOccurrence` da anterior) com série ativa restaura a sucessora retirada: mesma linha, ID e posição, ainda `generatedUntouched`. `successorTaskId` igual ao restaurado é `accepted`; outro ID é `reconciled` e fica sem uso. Nunca gera posição nova nesse caso.
  - A verificação usa `SELECT … FOR UPDATE` na sucessora e na tarefa do comando; o push já é serializado por conta (`sync_account_state FOR UPDATE`). Na corrida, quem chega primeiro vence; o outro aparelho recebe `successor_in_use` (desfazer) ou `resource_inaccessible` (edição/conclusão da sucessora retirada) e incorpora o estado canônico.
  - App: a projeção aplica a mesma regra; a pré-verificação local recusa o desfazer com explicação, sem enfileirar, quando a sucessora já foi usada no aparelho. "Corrigir" fica indisponível para `successor_in_use`; resta descartar.
- Issue 11 (20/11/2026), achados da revisão Spec.
  - `xpGrant` de tarefa ganha `anchorAt` opcional no contrato e sempre enviado pelo servidor: o `completedAt` da conclusão que gerou a concessão (Q196, `xp_events.anchor_at`). A projeção usa essa âncora para a janela de 24 h, nunca o `completedAt` de uma reconclusão; sem o campo, mantém a aproximação anterior.
  - Sucessora excluída: a projeção trata a posição de uma ocorrência excluída conhecida pelo pull (tombstone ou `deletedAt` sobre a entidade `task` já incorporada) como usada e recusa o desfazer da anterior, como o servidor (`successor_in_use`). Depois de um snapshot completo só o tombstone chega; Q271 (21/11/2026): ele traz `seriesId`/`seriesPosition`, e a projeção aplica a regra exata do servidor (primeira linha posterior não livre, inclusive excluída, ou split). A estimativa anterior pela regra no dia de `completedAt` (ou `updatedAt` se cancelada) foi removida, porque divergia perto da meia-noite com relógio adiantado (Q265).
  - Q242 (20/11/2026): sem ocorrência posterior na série, `task.uncomplete` e a reabertura por `task.patch` são recusados com `successor_in_use` quando a série foi encerrada por `series.split`. Q243 (20/11/2026): o motivo é explícito, `taskSeries.endReason` (`split`/`ended`, nulo enquanto ativa ou encerrada antes de V9), opcional no contrato e sempre enviado pelo servidor; servidor e projeção usam `endReason = split`, nunca a comparação de instantes.
  - Q244 (20/11/2026): "Excluir a série" visto só depois de um snapshot completo (série encerrada e tombstone da ocorrência aberta, sem posição) é indistinguível de "Não repete" seguido de conclusão. A divergência é transitória e aceita: a projeção reabre a anterior, o servidor recusa com `successor_in_use` e o aparelho incorpora a recusa (REQ-SYN-017). Superada por Q271 (21/11/2026): com a posição no tombstone, a projeção também recusa.
  - Q272 (21/11/2026, issue 12): reabrir uma tarefa `done` por `task.patch` (para `todo`/`doing`) e excluir uma tarefa `done` seguem Q263/Q265: `occurredAt` mais de 5 min à frente do aceite é `day_invalid`; o instante da reversão de XP é `min(cliente, aceite)`. Q273 (21/11/2026): `done → canceled` por `task.patch` segue a mesma regra.
  - Q271 é campo novo num kind existente (`tombstone`), no mesmo deploy da fatia 6, que já sobe `min_supported_version` (Q206, Q262); nenhum build publicado recebeu tombstone de tarefa.

### 8.3 Autoridade e conflitos

- LWW por campo e exclusão vence valem para `task`, `taskSeries`, `tag`, preferências e `calendar.select` (Q107). Etiqueta excluída sai do conjunto de qualquer tarefa, mesmo que um patch concorrente a acrescente.
- Proteções de ofensiva são calculadas pelo servidor; o app projeta uma proteção provisória offline e a substitui pelo pull (Q123).
- Conquistas: avaliadas localmente e celebradas na hora; o servidor reavalia e concede XP idempotente por `UNIQUE (user_id, code)`. Nunca revogadas; sem confirmação ficam "pendentes" sem XP (Q124).
- Regras de hábito: proposta offline não é vigente até a aceitação (§1, REQ-HAB-007b); `effective_day_key` imutável (Q129).

Consentimentos (Q185 (15/11/2026)): `ai_consent_at`/`ai_consent_provider` e `analytics_consent_at` são registrados e revogados pelo endpoint online `PUT /api/v1/me/consents`, não por comando de sync. O instante gravado é o horário do servidor. A revogação feita offline vale localmente na hora (nada é enviado ao provedor ou ao PostHog) e é registrada no servidor ao voltar a rede.

## Evidência nativa Android — 30/09/2026

O harness HTTP exerce REQ-SYN-005/008 com os adapters reais de SQLite/SecureStore, fetch, AppState e expo-network. Preserva a fila após force-stop offline, pausa envios ao recuperar rede em segundo plano e converge automaticamente no retorno ao primeiro plano, sem duplicar XP após replay e marcação por outro cliente. [Relatório e comando reproduzível](../docs/analises/2026-09-30-http-nativo-android.md).

A evidência cobre emulador Android 15 e um cliente SQLite de desktop contra API/Postgres reais descartáveis. Não conclui o aceite iPhone/Android nem a matriz de fusos/concorrência, UI ou operação. O pacote de teste e a exceção HTTP de loopback são separados da configuração padrão.


## Recuperação operacional — Q36/Q37, 02/10/2026

Quarentena recusa todas as rotas de clientes com 503 `temporarily_unavailable`, incluindo pull, snapshot, recibos e push. Conta local ativa mantém leitura e novas intenções; não instalar estado antigo nem reenviar acknowledged para reconstruir perdas. Após recuperação integral, novo login e cursores inválidos seguem ressincronização existente, classificando pendências antes de instalar base completa e preservando tombstones/XP. Isolamento e logout do ADR-016 permanecem. [ADR-019](../docs/adr/0019-recuperacao-operacional-sem-perda-de-confirmacoes.md), [contrato §19](13-contrato-primeiro-marco.md#19-contenção-e-retomada-operacional--02102026).


## Recuperação de exceções — Q51–Q53, 07/10/2026

**Q51=A:** preservar arquivos diante de base ilegível e bloquear a base afetada; controle de instalação ilegível impede abertura inteira. Oferecer nova tentativa após corrigir causa/atualizar, sem reset, exportação ou reconstrução assistida neste recorte. Não presumir corrupção por qualquer falha de abertura/armazenamento. Reparo físico e descarte de pendências irrecuperáveis exigem recorte/decisão próprios; a alternativa de reconstrução não foi aprovada.

**Q52=A:** uma sessão já ativa com controle e banco saudáveis mantém leitura/escrita local durante indisponibilidade do SecureStore; pausar acesso remoto até recuperar o cofre, conservando referências. Logout/login novo/refresh incerto continuam regidos pelo spec/01 e ADR-016.

**Q53=A:** se a origem de uma identidade conflitante continuar sem prova após consulta ao servidor, preservar operação e dependentes bloqueados, com diagnóstico para intervenção técnica. Permitir intenções independentes; não descartar, criar nova identidade ou reenviar automaticamente a intenção incerta.

REQ-SYN-017/M1-16/18 exigem correspondência comprovada entre recibo e intenção antes de reconhecer confirmação, inclusive em pull/snapshot antes do push ou depois do conflito. Incorporar fatos canônicos não confirma conteúdo divergente. Distinguir conflito de operação/sequência de rejeição definitiva comprovada por ID de entidade reutilizado; esta última segue correção/descarte explícitos já aprovados, sem ressuscitar ID excluído.

[Contrato §22](13-contrato-primeiro-marco.md), [decisões](../.scratch/fundacao/entrevista.md), [plano confirmado](../.scratch/recuperacao-excecoes/spec.md) e [diagnóstico](../docs/analises/2026-10-07-recuperacao-de-excecoes.md). [Recorte 1 entregue localmente](../docs/analises/2026-10-07-correspondencia-de-recibos.md): prova SHA-256/JCS da intenção antes de reconhecer ack/pull/snapshot, diagnóstico persistido e conservação de dependentes incertas. [Recorte 2: retomada do cofre](../docs/analises/2026-10-07-retomada-do-cofre.md) conserva uso local, referências e geração enquanto pausa acesso remoto. Abertura permanece no recorte 3; UI/aparelhos e M1 continuam abertos.

## Interface de resultados — 10/10/2026

[Recorte 04](../docs/analises/2026-10-10-interface-resultados-de-sincronizacao.md) concretiza REQ-SYN-017/Q53 pela jornada nativa: estado real por item, painéis/cadeia/intenção original, correção/descarte comprovados e diagnóstico sem nova identidade para incerteza. Retry-After/503 preservam fila. Conta integrada sem cópia local inicia snapshot atômico; staging não libera conta parcial e a UI usa contagem recebida/estado indeterminado. Reutiliza núcleo/schema atuais, com App/API e Android visível aprovados. Recuperação por link, aparência, iPhone e aceite externo continuam abertos.


## Verificação de descarte, espera e cópia inicial com leitor — 16/10/2026

[Ensaio Android com TalkBack](../docs/analises/2026-10-16-talkback-descarte-e-espera.md): nove fases aprovadas a 200%, descarte explícito por item/originais/dependentes após reinício e estado canônico remoto preservados. Fixtures 429/503 específicas de push deixam o pull real passar; conservam espera e retry indisponível após reabrir, com resultado posterior sem duplicação. Cópia inicial interrompida antes da primeira página conserva gate, depois libera a conta completa sem cruzar dados. Não altera a persistência/contagem de tentativas definida em §3.1. Produto/schema/contratos inalterados. Testes locais do app aprovados; check completo da API aprovado em 10m43s: 85 executados/oito nativos opt-in ignorados, zero falhas/erros, 13 verificações operacionais e modularidade. Atualização obrigatória com leitor, retry esgotado, interrupção com staging não zero e demais gates continuam pendentes; não encerra 06/M1 nem aceite entre iPhone/Android.


18/10/2026 — [Atualização obrigatória e leitura local com TalkBack](../docs/analises/2026-10-17-talkback-somente-leitura.md). REQ-SYN-014/016/017: leitura/pendências/diagnóstico e bloqueio durável verificados com TalkBack, incluindo logout/login e atualização sintética em lugar depois de encerrar a conta. Login online compatível retomou os mesmos envelopes e 10 XP sem duplicação, conferidos por cliente independente. Sem mudança de protocolo/persistência; não aceita atualização offline com conta ativa, política real de versão mínima no nativo, retry esgotado ou staging não zero.


18/10/2026 — [Retentativas esgotadas e retomada manual com TalkBack](../docs/analises/2026-10-18-talkback-retentativas-esgotadas.md). Corrigida perda de Retry-After na décima falha, mantendo prazo/IDs/dependência e exigindo ação após o vencimento. Red/green de núcleo/componente e rodada 3 a 200% aprovados: seis fases, 40 controles/seis campos-IME/cinco retornos, reinício/gatilhos sem autoenvio e convergência de um hábito e 10 XP. Tipos/lint e 234 testes do app; API check completo em 17m39s, 85 executados/oito opt-in ignorados, 13 operacionais/modularidade, zero falhas. Restauração e isolamento confirmados; recursos próprios encerrados. Próximo: staging não zero interrompido; demais estados/leitura, edição falada, desempenho, paletas do novo APK e iPhone mantêm 06/M1 abertos.


19/10/2026 — [Cópia parcial interrompida com TalkBack](../docs/analises/2026-10-19-talkback-copia-parcial.md). Rodada 1 aprovada a 200% no APK a7f47a73: seis fases, 46 controles/dez campos-IME/três retornos. Staging real de 500 entidades preservado no reinício offline, base anterior/intenções dependentes/10 XP conservados, conta inicial bloqueada até completar e A/B/A isoladas. Três conjuntos originais idênticos e confirmação independente sem duplicação. Fontes de produto/schema inalterados; testes/harness/lançador ampliados. Tipos/lint e 237 testes do app; API check completo em 19m15s, 85 executados/oito opt-in ignorados, 13 operacionais/modularidade, zero falhas. Restauração/isolamento confirmados e recursos próprios encerrados. Próximo recomendado: medidas instrumentadas de abertura/cards/feedback; leitura/edição falada restante, paletas integrais, iPhone e gates externos mantêm 06/M1 abertos.
