# Contratos executáveis — primeiro marco

Revisão: 30/09/2026 (exclusão de hábito, Q30/Q31 e recuperação de histórico extenso). Baseline de engenharia `m1.1`, OpenAPI 3.1.1. São arquivos de especificação e verificação, **não um backend ou app implementado**. Decisões de produto: [spec/13](../../specs/13-contrato-primeiro-marco.md) e [entrevista](../../.scratch/fundacao/entrevista.md).

- `openapi.json`: formatos completos de 11 endpoints e suas mensagens.
- `examples.json`: fixtures positivas/negativas, com credenciais fictícias.
- `domain-fixtures.json`: resultados esperados de normalização e teto para compartilhar entre Java e TypeScript; não substituem testes nas duas implementações.
- `postgres.sql` / `sqlite.sql`: concretização física de spec/00 §12. Postgres foi parseado; SQLite exercitado em memória. A implementação já exercita roles, grants e migrations no Postgres real; evidências na [primeira fatia](../../docs/analises/2026-09-26-primeiro-recorte-executavel.md) e no [incremento de sessão](../../docs/analises/2026-09-26-sessao-e-isolamento.md).
- `build_contract.py`: fonte que gera OpenAPI e exemplos; modificar essa fonte antes de regenerar.
- `validate.py` e `validation-result.json`: verificação reproduzível do OpenAPI e dos exemplos.
- `requirements.txt`: ferramentas de validação, sem dependências da aplicação.

## Executar a verificação

Na raiz, com Python 3.11:

```powershell
python -m pip install --target .scratch/contract-tools -r contracts/primeiro-marco/requirements.txt
python contracts/primeiro-marco/build_contract.py
python contracts/primeiro-marco/validate.py
```

O diretório de ferramentas é ignorado pelo Git. A validação comprova formato e invariantes expressamente verificadas; não demonstra que a aplicação implementa as regras.

## Regras de formato e limites

Requisições usam JSON UTF-8, `Content-Type: application/json`, cabeçalhos `X-Ritmo-Protocol: m1.1` e `X-App-Version`. IDs UUID v7 minúsculos; revisões int64 em strings decimais até `9223372036854775807`; sequências locais até `Number.MAX_SAFE_INTEGER`. Instantes em UTC com `Z`; datas devem existir no calendário. Limite de corpo descomprimido: 2 MiB. Lote: 1–50 operações; pull: até 500 envelopes indivisíveis.

Campos desconhecidos em comandos são erro de entrada. Respostas produzidas pelo servidor têm allowlist explícita, validada por estes schemas; clientes toleram campos adicionais opcionais em versões compatíveis. Um novo efeito obrigatório não pode ser ignorado: exige atualização e não avança cursor. Não usar os schemas estritos do produtor como justificativa para quebrar clientes em toda adição opcional.

As restrições de tamanho são técnicas: título 120 caracteres, nome 80, senha 8–128, identificadores de ícone/token 64, fuso IANA 100. São contados pontos de código Unicode, com rejeição de surrogates isolados. Título e nome em NFC, trim de espaços externos; título só de espaços é inválido. Para unicidade entre hábitos ativos, `title_key` é NFKC + casefold Unicode + espaços internos consecutivos reduzidos a um. Guardar a versão da normalização no contrato de persistência; o servidor determina a unicidade e fixtures compartilhadas impedem divergência Java/TypeScript.

E-mail de autenticação: sintaxe ASCII de endereço, até 254 caracteres; trim externo e lowercase independente de locale, preservando pontos e sufixos `+`. Não aplicar regras particulares de Gmail nem unificar provedores. A senha nunca é aparada, normalizada, truncada ou registrada. O servidor faz hash adequado para senha; tokens aleatórios de refresh/reset/revogação são persistidos somente como hashes.

`dayStartHour`: 0–23; fuso precisa existir na base IANA da versão fixada. Em transição de horário civil, a virada usa o primeiro instante válido a partir da hora configurada; numa hora repetida, a primeira ocorrência. Não calcular “dia anterior” subtraindo 24 horas de um instante. O `dayKey` existente nunca é recalculado com o perfil atual.

Registro criado agora para o passado: no máximo sete dias lógicos anteriores ao dia de `occurredAt`, e nunca antes de `startDayKey` do hábito. Criação de hábito no M1 começa no dia lógico de sua criação. Envio tardio não reinicia essa janela; `occurredAt` mais de 24h à frente da aceitação e `dayKey` além do limite futuro de spec/04 §2 são rejeitados. Metadados do aparelho permitem validação de consistência, mas não provam criptograficamente quando uma ação offline aconteceu.

Contextos/dependências têm até 4096 IDs por operação/dia nesta baseline. Não truncar contexto, descartar fatos antigos nem dividir uma marcação para contornar o limite. Excedê-lo produz erro recuperável `context_limit_reached`, preserva conteúdo e exige tratamento explícito antes de ampliar essa capacidade. Não apresentar a alteração recusada como salva no servidor. Esse limite operacional não expira pendências por idade.

Na Fatia 8, `habit.create` e `habit.patchMetadata.patch` aceitam o campo opcional `reminderTimes`. O array inteiro substitui o anterior por ordem de aceitação. O servidor devolve `validation_failed` no recibo quando um array de textos excede três horários ou contém texto fora de `HH:MM`. Omissão na criação usa `[]`. Omissão na edição preserva os horários e `[]` limpa o campo. O servidor projeta o campo no kind `habit`, e os clientes aceitam sua ausência em envelopes históricos. `habit.mark.source` é opcional e aceita `manual` (valor padrão) ou `notification`. A origem fica no fato binário privado. A V38 (21/12/2026) acrescenta `assistant_text` e `assistant_voice`, para os hábitos marcados pelo assistente. Publique o servidor antes do app: um servidor anterior recusa o lote com esses valores. A sessão web não os aceita.

No deploy dessa extensão, elevar `app_compatibility.min_supported_version` para a versão do build Android compatível com os novos campos, conforme Q262. Builds anteriores recebem HTTP 426 e preservam os dados locais. [Contrato de sincronização](../../specs/06-sincronizacao.md#8-contrato-aditivo-da-fase-1--15112026).

## Idempotência, dependências e erros

Rejeitar JSON com chaves duplicadas antes da canonicalização. Hash de operação = SHA-256 do envelope integral canonicalizado por RFC 8785, sem cabeçalhos/credenciais. Normalização de negócio acontece depois do hash; mesmo conteúdo de negócio com envelope diferente não permite reutilizar ID. Conta faz parte da chave de consulta do recibo, extraída da autenticação.

`Idempotency-Key` identifica o corpo completo do lote. Persistir hash por conta/chave enquanto a conta existir; reutilização com outro corpo devolve HTTP 409 `idempotency_key_conflict` sem executar comandos. Lotes parcialmente confirmados retomam pelas identidades individuais. Reutilização indevida de `operationId` devolve `id_content_conflict` sem substituir seu recibo original. IDs repetidos dentro do mesmo lote são `400 invalid_request` antes de executar o lote.

Resultados aceitos/reconciliados guardam recibo original imutável. `projections` do ack representa todos os dados afetados em suas revisões atuais, que podem ser posteriores ao recibo num retry; aplicar por revisão da entidade. Não guardar cópias indefinidas de perfis antigos apenas para reproduzir um ack: recibo mantém resultado, hash e chaves afetadas, e as projeções podem ser relidas. Ack não avança cursor de pull.

Dependência desconhecida: `deferred`. Dependência definitivamente rejeitada: recibo `rejected/dependency_rejected`; pai e filhas permanecem recuperáveis, sem retry infinito. Uma correção cria nova cadeia e novos IDs, com `supersedesOperationId`; não reescrever envelopes enviados. Validar referências na mesma conta e, para desfazeres, no mesmo hábito/dia. Não exigir sequências numéricas contíguas nem usar relógio como desempate.

| HTTP | Situação | Consequência |
|---|---|---|
| 200 | Push válido, inclusive com operações rejeitadas/adiadas | Interpretar cada resultado; não confundir HTTP com aceite de todas as intenções |
| 400 | JSON/envelope inválido, lote com IDs repetidos | Não executar lote; conteúdo local preservado |
| 401 | Login inválido, sessão/refresh/reset inválido | Reautenticar quando aplicável; não apagar base |
| 409 | E-mail indisponível, chave de lote em conflito ou cursor requer resync | Tratar pelo código tipado; não repetir cegamente |
| 404/410 | Snapshot inacessível/expirado | Não revelar outra conta; reiniciar somente cópia em staging |
| 413 | Corpo acima do limite | Dividir o lote mantendo operações imutáveis; operação individual excessiva exige recuperação, sem truncar |
| 426 | Protocolo/app incompatível | Leitura local preservada, atualização necessária |
| 429/503 | Limite transitório/indisponibilidade | Retry com backoff; respeitar `Retry-After` quando presente |

Falhas antes de autenticar não recebem recibo de domínio. Falhas transitórias não encerram operações. Mensagens humanas são traduzidas no app a partir dos códigos; erros não incluem senha, token, SQL ou payload original.

## Retenção do feed — Q49/Q50, 04/10/2026

A janela de 90 dias abrange todos os envelopes do feed, incluindo tombstones. Expurgo automático diário, configurável e em lotes limitados; reservar o feed após H de snapshots válidos. Cursor que aponta para alterações já removidas deve receber `409 resync_required`, mesmo se sua emissão for recente. Não remover estado canônico, fatos/contextos necessários à reconciliação, histórico técnico de XP, recibos mínimos, hashes de lotes ou IDs excluídos neste recorte. Esses registros mantêm seus contratos próprios, incluindo exclusão da conta. [Plano confirmado](../../.scratch/retencao-feed/spec.md), [modelo V5](../../specs/00-modelo-de-dados.md#1211-retenção-física-do-feed--04102026) e [provas da implementação local](../../docs/analises/2026-10-04-retencao-fisica-do-feed.md). A limpeza usa as mensagens m1.1 existentes; não há mudança de schema de transporte.

## Snapshot e confirmação ao corte H

O primeiro pull sem cursor retorna `409 resync_required`. `POST /sync/snapshots` materializa, em uma transação de leitura consistente, as projeções permitidas e a revisão H observada naquela mesma visão. Gravar um manifesto e itens imutáveis ordenados por tipo/chave; publicar o manifesto somente quando todos os itens estiverem disponíveis. Não manter uma conexão/transação aberta entre requisições HTTP.

O snapshot vence em 15 minutos; páginas de até 500 entidades usam cursor autenticado que vincula conta, snapshot e posição. Retentar a mesma página devolve a mesma página. Reservar o feed após H enquanto o snapshot estiver válido; sua limpeza não pode abrir lacuna entre cópia e retomada. Hashes/segredos de Identity, recibos privados e o registro interno de IDs excluídos não entram no snapshot.

No aparelho: pausar novas tentativas de push durante a troca, continuar persistindo ações locais e manter a base atual até staging estar completo. Consultar `/sync/receipts` para todas as operações sem confirmação ao corte H, incluindo as criadas durante a cópia; a seleção e o swap são serializados com o escritor local. Operações processadas depois de H retornam `notProcessedAtH` e serão reconhecidas no feed seguinte. Não inferir rejeição por ausência.

Uma rejeição definitiva sem revisão pode ser reconhecida na consulta; ela não exige estado posterior ao snapshot. Remover somente operações confirmadas da projeção aplicada; conteúdo rejeitado permanece recuperável. Trocar base canônica + cursor + reconhecimentos de fila numa transação SQLite no banco da conta, usando tabelas de staging no mesmo banco. Não depender de uma troca atômica de arquivos WAL abertos. Interrupção antes do commit conserva a base antiga; depois do commit, a nova base é completa.

## Sessão e recuperação entre armazenamentos

Não existe transação conjunta SQLite/SecureStore. Um pequeno registro local de controle, sem credenciais, mantém geração de sessão, conta selecionada e estados `active/logging_out/locked`. Logout grava duravelmente `logging_out` e incrementa geração antes de remover credenciais. A UI bloqueia a conta imediatamente; após reinício, `logging_out` conclui remoção e nunca restaura acesso pelos tokens antigos.

Persistir a capacidade limitada de revogação antes de remover refresh; ela permite somente revogar aquela família. Encerrar como `locked` após a limpeza. Falha no SecureStore conserva o bloqueio e oferece retry; não declara acesso reaberto. Respostas de gerações antigas não escrevem base nem credenciais da sessão atual.

Na rotação, gravar o novo conjunto de credenciais numa chave protegida de geração nova antes de apontar o controle para ela; validar o conjunto na recuperação e retirar a chave antiga após confirmação. Resposta perdida antes de gravar o refresh novo exige login online; preservar base e acesso local quando não houve logout. Nenhum refresh antigo é reativado para esconder uma falha.

Revogação invalida imediatamente renovação. Access JWT stateless já emitido tem janela máxima de 15 minutos; logout remove a cópia local. Exclusão de conta tem fluxo próprio fora deste recorte e deve impedir acesso ao domínio quando confirmada. Link de reset usa HTTPS no host da API (`/password-reset#token=<base64url>`) e é consumido via POST pelo app. Uma confirmação invalida os outros links abertos e revoga as sessões da conta na mesma transação; solicitar outro link não invalida os anteriores. Endpoints e integração com SMTP local foram [verificados](../../docs/analises/2026-09-27-recuperacao-de-senha.md); domínio/associação de links e SMTP externo são parâmetros operacionais a fornecer antes do aceite no aparelho.

## XP e fronteira deste recorte

O núcleo do M1 acrescenta `habit.delete` em 30/09/2026; a UI de confirmação depende do protótipo. Q30 reverte XP do hábito excluído sem devolver consumo e substitui o antigo caso de preservação de XP. Q31 aprova prêmio inteiro: conceder 10 somente se couber no saldo; caso contrário, decidir `limit_reached`, sem prêmio parcial. Desfazer/refazer conserva a decisão original.

Exclusão grava tombstone/ID excluído e reverte os cumprimentos/XP na mesma revisão. O tombstone invalida a projeção local mesmo contra pendências e ack antigo, sem apagar as intenções recuperáveis. Quando a transação exceder 32 entidades, ack/replay devolvem o tombstone e pull exige snapshot paginado; não aumentar limites nem emitir envelope truncado. Ver spec/13 §18.

## Invariantes além de JSON Schema

Validar em domínio/transação: unicidade de título; existência/pertença de recursos; dependências acíclicas e conhecidas; relação entre `dayKey` e contexto; sequência/id imutáveis; mesmo dia nos desfazeres; revisão no int64; prêmio exatamente 10 no M1; `budgetCost=amount`; soma de consumo; resultado de operação com correspondência um a um à requisição; revisão de cada envelope e todas as suas entidades iguais; snapshots completos e recibos limitados a H. O schema não consulta banco nem autentica usuários.

Fontes técnicas de formato: [OpenAPI 3.1.1](https://spec.openapis.org/oas/v3.1.1.html), [JSON Schema 2020-12](https://json-schema.org/draft/2020-12/json-schema-validation), [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785). As políticas específicas do Ritmo acima são decisões de engenharia deste contrato, não prescrições dessas fontes.

### Refinamento de sessão — 26/09/2026

Aprovado por Pedro: refresh retorna `RefreshResponse`, com os campos de sessão exceto `revokeToken`. Cadastro/login continuam retornando `SessionResponse`. O cliente conserva a capacidade de revogação original durante todas as rotações da mesma família. Nenhum segredo de revogação é recuperado a partir de hash nem substituído ao renovar. Este ajuste da baseline m1.1 antecede a primeira implementação de refresh e qualquer implantação pública; não há cliente publicado dependente da resposta anterior.


## Compatibilidade implementada — 29/09/2026

`X-App-Version` segue SemVer com até 64 caracteres, componentes principais de até seis dígitos e sem zeros à esquerda; pré-release e metadados podem coexistir. O servidor compara contra a mínima estável em `app_compatibility`, com 426 antes do processamento e 503 quando a configuração não pode ser lida. O protocolo de mensagens permanece m1.1. A migration Flyway V3 mantém grants de leitura operacional; a restrição local usa Drizzle 0001 no banco separado da instalação. [Modelo físico](../../specs/00-modelo-de-dados.md) e [validação do incremento](../../docs/analises/2026-09-29-compatibilidade-e-leitura-local.md).


## Recuperação de exceções — decisões Q51–Q53, 07/10/2026

Pedro aprovou A nas três decisões: base ilegível preservada/bloqueada com nova tentativa, sem reconstrução neste recorte; sessão local já ativa e saudável mantém leitura/escrita durante indisponibilidade do SecureStore, com acesso remoto pausado; identidade ainda sem prova mantém operação/dependentes bloqueados para intervenção técnica, sem descarte, nova identidade ou reenvio automático.

O reconhecimento de recibos deve comprovar correspondência à intenção, inclusive em pull/snapshot, conservando recibo original e envelope divergente. ID coincidente não basta. Rejeição comprovada de uma criação por ID de entidade reutilizado é distinta de identidade incerta e segue correção/descarte já aprovados.

[Contrato §22](../../specs/13-contrato-primeiro-marco.md), [plano confirmado](../../.scratch/recuperacao-excecoes/spec.md) e [diagnóstico](../../docs/analises/2026-10-07-recuperacao-de-excecoes.md). A extensão aditiva de correspondência está concretizada abaixo e nos schemas/fixtures. Não há novo comando, endpoint ou DDL; cofre e abertura permanecem em entregas separadas.


## Correspondência dos recibos — 07/10/2026

Extensão aditiva m1.1: `operationHash` opcional em schemas, sempre emitido pela API atual (SHA-256/JCS da Operation integral); JSON histórico enriquecido em leitura. Colisões efêmeras incluem `error.identityConflict` com tipo, ID e hash originais, enquanto hash do recibo refere-se à tentativa. Hash ausente não autoriza reconhecimento. Rejeição persistida com hash correspondente e sem marcador segue recuperação aprovada. Formatos, limites e implantação API primeiro: [contrato §22](../../specs/13-contrato-primeiro-marco.md#concretização-da-correspondência--recorte-1-07102026).

## Unicidade local de títulos — 09/10/2026

O app valida títulos com NFKC + full casefold + redução de espaços Unicode, usando os fixtures compartilhados. [Fonte Unicode 17](unicode/CaseFolding-17.0.0.txt), [gerador determinístico](../../scripts/generate-habit-casefold.py) e [licença](../../app/assets/licenses/unicode-3.0.txt) versionados, em consonância com o ICU 78.1 da API. O título de exibição conserva NFC. [Verificação](../../docs/analises/2026-10-09-interface-gestao-de-habitos.md); não houve alteração do normalization_version ou schema.

## Hábitos binários por intervalo — Q277/Q278

No contrato nativo, `habit.create` aceita `scheduleKind: "interval"` com `intervalDays` inteiro de 2 a 365. `habit.proposeRule` recebe esses campos dentro de `schedule`. A projeção `habit` inclui o tipo da agenda. Cada `habitRule` de intervalo traz `intervalDays` e `effectiveDayKey`, que ancora a contagem de dias lógicos. O contrato legado da PWA preserva apenas os hábitos binários criados com agenda diária e segue as regras de projeção de [spec/06](../../specs/06-sincronizacao.md#8-contrato-aditivo-da-fase-1--15112026).

## Hábitos binários com frequência semanal — Q279–Q289

No contrato nativo, `habit.create` aceita `scheduleKind: "times_per_week"` com `timesPerWeek` inteiro de 1 a 6 (Q286). `habit.proposeRule` recebe os mesmos campos dentro de `schedule`. Cada `habitRule` semanal traz `timesPerWeek` e `effectiveDayKey`. Uma mudança que entra, sai ou altera a frequência semanal vigora na segunda-feira lógica seguinte ao aceite (Q29). Quando a cota da semana já tem todas as vagas ocupadas, o cumprimento extra recebe `xpDecision` com `outcome: "limit_reached"` e sem concessão, o mesmo formato do teto diário. O contrato legado da PWA não recebe hábitos semanais.

## Recorde do hábito — Q135/Q295

A entidade `habitStreak` (`habitId`, `longestStreak` de 0 a 100000, `revision`) traz o recorde materializado pelo servidor, na unidade da agenda vigente. Ela segue pelo canal de recompensas (`X-Ritmo-Achievement-Rewards`) no pull, no push e no snapshot. A chave no cache do app é `record:<habitId>`.

## Arquivamento — Q134/Q298/Q301

`habit.patchMetadata` aceita `archivedAt` (instante) para arquivar e `archivedAt: null` para reativar, opcionalmente com `title` no mesmo patch. A projeção `habit` traz `archivedAt` enquanto arquivado e, depois de uma reativação, `seriesStartDayKey` e `previousArchivedAt`, o arquivamento que ela desfez. Os campos são opcionais. A PWA legada não recebe esses hábitos, e a web recusa o patch com `archivedAt`.

## Hábito negativo — Q133/Q310–Q316/Q319

`habit.create` aceita `habitType: "negative"`, só com agenda diária e sem unidade ou meta. `habit.recordNegative` leva `habitId`, `dayKey`, `timeContext` e `status` (`resisted` ou `relapse`); vale a última ação aceita no dia. Só `resisted` em dia devido decide XP, e uma recaída posterior não o reverte. `habitDay.status` traz o registro em vigor e fica ausente nos outros tipos. O comando de um tipo aplicado a hábito de outro tipo recebe `resource_inaccessible`, ou `habit_type_changed` se o tipo desse hábito já foi corrigido. A PWA legada não recebe esses hábitos e recusa o comando.

## Correção de tipo — Q130/Q323–Q326

`habit.correctType` leva `habitId`, `timeContext` e os campos de tipo, agenda, unidade e meta de uma criação, com as mesmas combinações válidas. É aceito só em hábito sem nenhum registro; com registro, mesmo desfeito, recebe `habit_type_locked`. A projeção `habit` passa a trazer `typeStartDayKey`, o dia lógico da aceitação, e `typeRevision`, a revisão da correção: o cliente ignora as `habitRule` do hábito com revisão menor. Os dois campos são opcionais e ausentes em hábito nunca corrigido. Registros e propostas do tipo ou da unidade anterior recebem `habit_type_changed`. A PWA legada recusa o comando e não recebe hábitos corrigidos.

## Conexão da Agenda Google — spec/12, issue 01 (16/12/2026)

`POST /agenda/google/connect` (corpo vazio) devolve `authorizationUrl`. `GET /agenda/google/callback` é a única rota sem credencial e sem cabeçalhos de protocolo: confere a assinatura e a validade do `state` e redireciona (302) para `ritmo://agenda/connected?code=…&state=…` ou `?error=denied|failed`. `POST /agenda/google/complete` (`code`, `state`) responde 204 e recusa `state` de outra conta ou sessão. `DELETE /agenda/google` responde 204 e é idempotente. A entidade `calendarAccount` (`calendarAccountId`, `provider`, `status`, `email`, `scopes`, `deletedAt`, `revision`) segue pelo canal `X-Ritmo-Agenda` no pull e no snapshot, em envelope exclusivo do servidor. Tokens do Google nunca aparecem no contrato.

Issue 02: a entidade `calendar` (`calendarId`, `calendarAccountId`, `name`, `color` `#rrggbb` ou nula, `isPrimary`, `isSelected`, `deletedAt`, `revision`) segue pelo mesmo canal. O comando `calendar.select` (`calendarId`, `selected`) é LWW pela ordem de aceitação; calendário removido aceita a intenção sem efeito, e calendário de outra conta é recusado com `resource_inaccessible`.

Issue 03: a entidade `calendarEvent` segue pelo mesmo canal. Evento com horário traz `startsAt` e `endsAt` (nulo quando o Google não tem fim; o app estima 1 h); evento de dia inteiro traz `startDate` e `endDate`, fim exclusivo, com `startsAt`, `endsAt` e `timeZone` nulos. O schema confere essa forma com `if/then/else`. Status `confirmed`, `tentative` ou `cancelled` (com `cancelledAt`); a remoção chega com `deletedAt` e sem conteúdo. Ids do Google, tokens e a regra de recorrência não entram.

`validation-result.json` não foi regenerado nesta alteração: o ambiente não tinha `pip` para instalar as ferramentas de `requirements.txt`. Os 235 exemplos foram verificados com Ajv 2020 no app, sem divergência.

## Assistente por texto — spec/13 §24 (20/12/2026)

Rotas `GET /ai/status`, `PUT /me/consents` e `POST /ai/interpret`. Esquemas `AiStatus`, `ConsentsRequest`/`ConsentsResponse`, `AiInterpretRequest`/`AiInterpretResponse`, a união `AiProposal` discriminada por `tool` e um esquema estrito de argumentos por tool (`AiCreateTaskArgs`, `AiCompleteTaskArgs`, `AiUpdateTaskArgs`, `AiLogHabitArgs`, `AiCreateHabitArgs`, `AiQueryDataArgs`, `AiDeleteEntityArgs`), além de `AiClarify`. O comando de sync novo é `assistantAction.report`. Também mudaram, de forma aditiva, `AccountProfile` (`aiConsentAt`/`aiConsentProvider` opcionais), `ChangeEnvelope` (perfil publicado pelo servidor sem recibo) e `ApiError` (códigos `ai_*`). O id de cada proposta é o `Idempotency-Key` do pedido com os dois últimos dígitos hexadecimais trocados pelo índice; essa relação não cabe em JSON Schema e é conferida pelo servidor e pelo app.

Chave própria (issue 05, 21/12/2026): `GET`, `PUT` e `DELETE /ai/credential` respondem `AiCredentialState`, e `POST /ai/credential/models` responde `AiModelsResponse`. Entradas `AiCredentialRequest` e `AiModelsRequest`; `key` é `writeOnly` e não existe em nenhuma resposta. Códigos novos em `ApiError`: `ai_key_rejected`, `ai_key_quota`, `ai_model_unsupported`, `ai_key_required` e `ai_key_unavailable`. Os 389 exemplos foram verificados com Ajv 2020, sem divergência.

Sem `pip`, `validation-result.json` continua sem regeneração. Os 365 exemplos foram verificados com Ajv 2020 e `ajv-formats` do app, contra os esquemas completos, sem divergência. Com o `additionalProperties` removido, como faz o gerador do app, todo exemplo válido continua válido, e só os negativos que dependem de campo extra deixam de ser recusados.

## Criação de evento pelo assistente — spec/12 §5 (21/12/2026)

Aditivo: a tool `create_event` (`AiCreateEventArgs`, sempre com `requiresConfirmation: true`), os comandos `event.create` e `event.retry`, `calendarEvent` em `assistantAction.report` e o corpo opcional `access` (`read` | `write`) em `POST /agenda/google/connect` (`CalendarConnectionRequest`). O corpo vazio continua valendo como leitura, então o app anterior não muda. Fim depois do início, fuso válido e o par de data e hora real não cabem em JSON Schema e são conferidos pelo servidor e pelo app.

Em 22/12/2026 entrou o comando `event.discard` (REQ-AGD-014b), só com `calendarEventId`. Também é aditivo: o servidor novo precisa estar no ar antes do app que o envia.

`validation-result.json` continua sem regeneração. Os 391 exemplos foram verificados com Ajv 2020 e `ajv-formats` do app, contra os esquemas completos, sem divergência.
