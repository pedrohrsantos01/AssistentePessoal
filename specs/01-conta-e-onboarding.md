# spec/01 — Conta e onboarding

**Prioridade:** P0. Estava totalmente ausente do PRD v1.

---

## 1. Autenticação

**REQ-CTA-001 — Fase 1: e-mail e senha apenas** (ADR-011). Sem Apple, sem Google. A exigência da App Store de oferecer login Apple só vale se existir outro login social — sem nenhum, não se aplica. Login social entra quando o app for para a loja.

> Atenção: a conexão com o Google Calendar (spec/12) é OAuth de **autorização**, não de autenticação. São coisas diferentes e não se misturam: conectar o calendário não cria nem vincula conta.

**REQ-CTA-002** — Senha mínima de 8 caracteres, com medidor de força. Nada de exigência de símbolo obrigatório (piora a segurança real e a conversão).

**REQ-CTA-003** — Recuperação de senha por e-mail com link de uso único e validade de 1 hora. Confirmação válida invalida também os demais links anteriores e revoga as sessões da conta; nova solicitação não invalida links anteriores. Endpoints, SMTP local e preservação de pendências foram exercitados no [incremento de recuperação](../docs/analises/2026-09-27-recuperacao-de-senha.md). A [interface 05](../docs/analises/2026-10-12-interface-recuperacao-de-senha.md) acrescenta solicitação, nova senha e estados inválido/usado/expirado, com SMTP/API/Android locais verificados. Domínio/provedor, associação pública de links e matriz integral dos aparelhos continuam pendentes para aceite real.

**REQ-CTA-004 — Sessão.** Access token JWT de vida curta (15 min) e refresh token de vida longa (30 dias), rotacionado a cada uso e revogável. Reapresentar um refresh já usado fora da janela de graça de resposta perdida revoga a sessão inteira ([spec/13 §2](13-contrato-primeiro-marco.md#2-conta-e-sessão), G262/G263). Ambos em `expo-secure-store`, nunca em AsyncStorage. O usuário não reautentica em uso normal. Logout encerra o acesso local à conta e permite a saída mesmo offline. Pendências de sincronização são preservadas no aparelho, isoladas e vinculadas à conta de origem, para recuperação ao entrar novamente na mesma conta; outra conta não pode acessá-las. A regra anterior de apagar todo o SQLite no logout foi substituída pelo [ADR-016](../docs/adr/0016-preservar-pendencias-no-logout.md).

**REQ-CTA-004b — Reentrada e troca de conta.** Após logout deliberado, entrar novamente exige autenticação online, mesmo havendo dados preservados. O uso offline continua disponível enquanto a sessão local não tiver sido encerrada; expiração de token não equivale a logout nem autoriza descarte. É permitido usar a conta B com pendências preservadas de A. Nenhuma leitura, exportação ou sincronização de B pode acessar dados de A; recuperá-los e enviá-los exige autenticação como A.

**REQ-CTA-004c — Retenção das pendências.** Não há expiração automática. As alterações e os dados necessários à sua recuperação permanecem vinculados à conta de origem até confirmação de sincronização, descarte explicitamente escolhido ou exclusão confirmada da conta. Os prazos do refresh token e dos tombstones não são prazos de descarte local. Preservação no aparelho não é backup contra desinstalação ou perda do dispositivo.

**[DESENHO TÉCNICO — sessão após logout]** O contrato em [spec/13 §2](13-contrato-primeiro-marco.md#2-conta-e-sessão) preserva o banco isolado e usa credencial limitada de revogação no SecureStore, sem manter refresh utilizável após logout. A implementação e as evidências de recuperação entre SecureStore/SQLite estão no [relatório de sessão](../docs/analises/2026-09-26-sessao-e-isolamento.md). O aceite físico em iPhone continua pendente; reentrada online e retenção permanecem aprovadas.

A interface de sessão foi ligada ao núcleo no [recorte03](../docs/analises/2026-10-10-interface-sessao-e-recuperacao-local.md): logout offline/incompleto, reentrada A/B/A, falhas de cofre/abertura e reautenticação da mesma conta foram verificados no Android visível. Esta evidência não encerra iPhone nem o M1 integral.

**REQ-CTA-004a — Claims do token.** O JWT carrega `sub` (user_id), `plan` (`free`\|`pro`) e `tz`. O `plan` existe desde a Fase 1 sempre como `free`, para que billing futuro não exija mudança de contrato (ADR-006).

**REQ-CTA-005** — Múltiplos dispositivos na mesma conta são suportados desde o v1 (regras em `specs/06-sincronizacao.md`).

**REQ-CTA-006 — Não existe modo convidado.** Conta é obrigatória antes de qualquer uso (ADR-010 do PRD). `user_id` é a base de toda RLS, de todo índice de sincronização e de toda tabela — permitir uso sem conta exigiria um usuário local fantasma e uma migração posterior de dados, complexidade que não se paga num app de um usuário. Se o app for comercializado, reavaliar.

### Estados observáveis da sessão

Contrato de comportamento aceito em R1-Q4 e R2-Q5 a R2-Q7; armazenamento e revogação estão concretizados no spec/13 §2, no contrato HTTP e no spec/00 §12.7.

| Situação | Acesso local | Sincronização e recuperação |
|---|---|---|
| Sessão mantida, sem rede ou com token expirado | Uso local continua disponível | Pendências preservadas; acesso remoto depende de credencial válida |
| Logout deliberado, com ou sem rede | Acesso à conta encerrado | Dados pendentes isolados; reentrada exige autenticação online como a conta de origem |
| Conta B autenticada, com pendências de A | Apenas dados de B disponíveis | Pendências de A aguardam autenticação como A |
| Autenticação remota recusada, sem confirmação de exclusão da conta | Não implica descarte de dados | Solicitar reautenticação para acesso remoto; preservar pendências |
| Exclusão da conta confirmada | Aplicar o fluxo de exclusão | Descartar pendências dessa conta conforme REQ-CTA-011 |

## 2. Onboarding

### Recorte do primeiro marco — aprovado em R6-Q27

Depois da autenticação, confirmar fuso/início do dia e permitir criar o primeiro **hábito binário diário**, com opção visível de pular. O fluxo é retomável; em seguida, abrir o Briefing mínimo com saudação, hábitos e XP básico. Se a criação for pulada, apresentar boas-vindas e uma ação de criar hábito, sem lista em branco.

Neste recorte, não demonstrar voz indisponível nem pedir acesso ao Google, microfone ou notificações antes de existir a capacidade correspondente. Consentimento de telemetria continua obrigatório antes da coleta, caso ela seja habilitada. As etapas ligadas aos demais módulos acompanham seus incrementos da Fase 1; isso não os retira do escopo final.

### Onboarding da Fase 1 completa

Teto de **5 telas**, conforme REQ-CTA-010. A sequência abaixo corresponde às capacidades completas, não a uma exigência de implementá-las antes do primeiro valor do marco inicial.

1. **Boas-vindas** — a promessa em uma frase, com demonstração de 5 s do registro por voz
2. **Fuso e início do dia** — detectado automaticamente, apenas confirmar. Grava `timezone` e `day_start_hour`
3. **Primeiros hábitos** — escolher de 1 a 3 de uma lista sugerida ou criar o próprio. **Pular é permitido e visível**
4. **Agenda** — conectar o Google Calendar, com explicação do que será lido. **Pular é permitido e visível**; o módulo fica inativo até ser conectado (spec/12)

**Permissões fora do onboarding (Q115, Q190 (15/11/2026)).** O onboarding não pede nenhuma permissão do sistema. A notificação é pedida ao configurar o primeiro lembrete (inclusive ao salvar a primeira tarefa com prazo, spec/03, Q191) e o microfone no primeiro uso de voz, ambos com explicação de valor antes do diálogo do sistema. Negar não bloqueia nada. A antiga tela 5 (Permissões) existia só para esses pedidos e foi removida.

**REQ-CTA-007 — Consentimentos fora do onboarding (Q157, Q167; 15/11/2026).** Os consentimentos **não** são pedidos no onboarding. O de IA (`ai_consent_at`) aparece no primeiro toque do FAB, mostrando o provedor efetivo, e é refeito ao trocar de provedor (spec/05 REQ-IA-013). O de telemetria (`analytics_consent_at`) aparece como card não bloqueante no Briefing a partir do 2º dia lógico distinto com o app aberto (spec/07 REQ-NFR-003, Q188). Ambos são separados entre si e das permissões do sistema, em linguagem simples, e revogáveis em Ajustes. Recusar qualquer um não bloqueia o app.

> O onboarding agora tem 4 telas (Q190 removeu a de permissões). O teto continua 5 (REQ-CTA-010). Módulo novo não ganha tela de onboarding: ganha configuração posterior.

**REQ-CTA-008** — Onboarding é retomável: fechar o app no meio volta no mesmo ponto.

**REQ-CTA-009** — Após o onboarding, o **Briefing** (spec/08) **nunca** está vazio: se o usuário pulou a tela 3, mostra-se card de boas-vindas com ações sugeridas, não uma lista em branco.

**REQ-CTA-010 — Teto de 5 telas no onboarding.** A sequência atual usa 4 (Q190, 15/11/2026); a folga não é reservada a módulo novo. O módulo Notícias (Fase 2A) **não** ganha tela: a seleção de temas de `specs/09-noticias.md` §2 acontece na primeira abertura do módulo, não no onboarding.

## 3. Perfil e configurações

Editar nome, fuso, hora de início do dia, horário de silêncio, gerenciar permissões, exportar dados, excluir conta, e ainda:

- **Ofensiva (Q125):** ativar/desativar (`users.streaks_enabled`, padrão ligado) e horário do lembrete de ofensiva (`users.streak_reminder_time`, padrão nulo = desligado), ambos sincronizados
- **Briefing (Q146, Q148):** ordem e ocultação dos cards (`users.briefing_layout`, sincronizado por LWW; card novo entra no fim da parte visível) e briefing matinal (`users.briefing_time`, padrão 07:00; ligado por padrão quando a permissão de notificação já existe; desligável)
- **Notificações (Q115):** item permanente com o estado da permissão e o caminho para concedê-la; o aviso de permissão negada aparece uma vez por instalação, sem sincronização. Q255 (21/11/2026): o aviso é inline no formulário onde o lembrete foi configurado, com "Abrir ajustes"; o app não volta a pedir a permissão sozinho, só por este item
- **Assistente (Q157, Q160):** ver uso de IA do dia; revogar o consentimento de IA; chave própria (BYOK) com escolha de provedor (OpenRouter por padrão), chave e modelo, mostrando só os últimos 4 caracteres da chave e o aviso de que a política de treino passa a ser a da conta do usuário (spec/05 REQ-IA-019)
- **Privacidade (Q166, Q167):** desligar o Sentry (ligado por padrão) e conceder/revogar telemetria de produto (PostHog). Q218 (15/11/2026): a política de privacidade e os termos (`https://ritmo.phsdev.com/privacidade` e `/termos`) abrem no app via `expo-web-browser`, aqui e antes do cadastro (spec/07 §5)

## 4. Exclusão e exportação (LGPD)

**REQ-CTA-012 — Exportar (Q168, 15/11/2026).** Gera o arquivo `ritmo-export-v1`: JSON com todas as entidades do usuário e seu histórico. Da agenda, entram só os calendários conectados; o cache de eventos do Google **não** entra. A exportação é gerada no servidor, baixada pela sessão autenticada e entregue pela folha de compartilhamento nativa; não há envio por e-mail. Formato documentado em `docs/export-v1.md`. A exportação local automática a cada 7 dias foi retirada da v1 (Q170). Identificador corrigido em 25/09/2026: a antiga duplicidade de `REQ-CTA-010` confundia exportação com o teto de telas do onboarding, sem mudança de comportamento.

**REQ-CTA-011 — Excluir conta (Q169, 15/11/2026).** Fluxo dentro do app (exigência das lojas), com confirmação por digitação. Efeitos **imediatos** na confirmação:
- login bloqueado; todas as sessões e refresh tokens revogados
- token do Google Calendar revogado na conta Google do usuário
- chave própria de IA (BYOK) apagada
- e-mail substituído por hash
- pessoa apagada no PostHog pela API

Depois, um **job diário** `@Scheduled` apaga fisicamente os dados em até 30 dias. Com backend próprio, esse job é seu: precisa existir, ter teste e ser monitorado pelo detector operacional. Os backups PITR expiram em 30 dias, e a política de privacidade declara esse prazo.

Q349–Q353 (19/12/2026, G269–G273):
- **Confirmação:** a pessoa informa a senha atual e digita `EXCLUIR`. Senha errada responde 403 `invalid_credentials` (nunca 401, que o app trata como sessão perdida) e não altera nada; tentativas têm limite próprio por conta.
- **Apagar de vez:** o job diário apaga os dados físicos na primeira execução após a confirmação (até 24 h), sem volta. O prazo de 30 dias passa a ser só o teto.
- **Registro mínimo:** sobrevivem a linha de `users` sem dado pessoal (`email` e `email_key` viram hash, `deleted_at`, `purged_at`) e as sessões revogadas até expirarem, só para responder `account_deleted` a outro aparelho; nada de domínio.
- **Outro aparelho:** qualquer chamada autenticada ou renovação de sessão de uma conta excluída responde 401 `account_deleted`. Ao receber isso, o app apaga os dados locais daquela conta (inclusive pendências) e mostra "Esta conta foi excluída". `session_invalid` continua não provando exclusão.
- **Mesmo e-mail:** pode criar conta nova logo depois; ela começa vazia e não herda nada.
- **Exportação:** `GET /api/v1/account/export` devolve `ritmo-export-v1` com e-mail, perfil, preferências, hábitos e registros, tarefas, séries, etiquetas, XP, ofensivas, proteções, conquistas e calendários conectados. Ficam de fora senha, sessões, aparelhos, eventos da Agenda, tombstones e registros técnicos de sincronização. A tela de exclusão oferece exportar antes.

Q220 (15/11/2026): o teste interno da Play é publicado sem este fluxo; nele, a página estática `https://ritmo.phsdev.com/excluir-conta` instrui o pedido de exclusão por e-mail (`privacidade@phsdev.com`, Q219), atendido manualmente. REQ-CTA-011 é obrigatório antes de qualquer faixa fechada ou aberta da Play.

## 5. Edge cases mapeados

1. Mesmo e-mail via senha e depois via Google → vincular à conta existente, nunca duplicar
2. Onboarding concluído sem rede → permitido; a conta já existe (o cadastro exige rede), e os hábitos criados entram na fila de sync normalmente
3. Login numa conta que já tem dados, em aparelho novo → pull completo com barra de progresso e retomada em caso de queda; nada é mesclado, porque não há dados locais anteriores
4. Token expirado offline → app continua funcionando em modo local; sync retoma no próximo login
5. Exclusão confirmada de conta com fila de sync pendente → fila dessa conta é descartada; logout, token expirado ou erro de autenticação isolado não comprovam exclusão
6. Apple Private Relay (e-mail ocultado) → suportado; nunca usar e-mail como chave de negócio, só `user_id`
7. Logout offline com alterações ainda não sincronizadas → saída permitida; pendências preservadas sem expiração automática e isoladas; reentrada exige autenticação online como a mesma conta (ADR-016)
8. Login como B com pendências de A → uso de B permitido; os dados de A não aparecem nem são exportados ou enviados na sessão de B
9. Pendência mais antiga que o refresh token ou a retenção de tombstones → não descartar por idade; recuperar após autenticação na mesma conta e reconciliar conforme o contrato de sync


## Recuperação operacional — Q36/Q37, 02/10/2026

Após recuperação integral do servidor, invalidar access/refresh, sessões e links de recuperação anteriores e exigir novo login online, preservando a senha correta recuperada. Recusa remota não encerra a conta local ativa nem apaga SQLite/pendências; logout deliberado e troca de conta mantêm ADR-016. Durante quarentena, identidade e sync retornam indisponibilidade transitória. [ADR-019](../docs/adr/0019-recuperacao-operacional-sem-perda-de-confirmacoes.md) e [procedimento/contrato](13-contrato-primeiro-marco.md#19-contenção-e-retomada-operacional--02102026).


## Indisponibilidade do cofre do dispositivo — Q52, 07/10/2026

**Q52=A aprovada.** Se o controle de instalação e o banco da conta estiverem saudáveis, uma sessão local já `active` mantém leitura e novas alterações durante indisponibilidade do SecureStore. Pausar acesso remoto até recuperar o cofre; preservar as referências e permitir nova tentativa. Falha de leitura do cofre não equivale a segredo ausente/inválido nem a logout.

A regra não ativa login novo sem persistir credenciais, não reabre `logging_out/locked`, não reutiliza refresh com resultado incerto fora da janela de graça de [spec/13 §2](13-contrato-primeiro-marco.md#2-conta-e-sessão) (G262) e não permite acesso aos dados de outra conta. Limpeza de credenciais antigas incompleta conserva referências para retry. Se controle/banco não forem confiáveis, aplicar REQ-SYN-013/Q51, não esta permissão de uso local.

O recorte 2 concretiza a retomada pela sessão pública: `vaultRecovery()` expõe indisponibilidade/limpeza pendente e `retryVault()` preserva a referência atual e a geração. [Evidências e estado da validação](../docs/analises/2026-10-07-retomada-do-cofre.md). [Contrato §22](13-contrato-primeiro-marco.md), [plano](../.scratch/recuperacao-excecoes/spec.md) e [diagnóstico](../docs/analises/2026-10-07-recuperacao-de-excecoes.md). Bitwarden de Q48 continua sendo custódia operacional externa, separado de SecureStore.


15/10/2026, leitor na recuperação: [roteiro aprovado](../docs/analises/2026-10-15-talkback-recuperacao-de-senha.md) no mesmo APK7430a6f8, sem alteração do produto ou de app/harness:12 fases a200%, duas interrupções de diálogo,44 medições de controle/14 campos-IME. SMTP/API locais, entrada quente/fria, senha inválida/offline, usado/expirado/origem inválida, resposta uniforme, reautenticação e preservação de hábito/10 XP com isolamento entre contas verificados. Configurações restauradas e recursos próprios fechados. App:226 testes/tipos/lint aprovados; API check aprovado:85 executados/oito nativos opt-in ignorados,13 verificações operacionais e modularidade, sem falhas. Q60 não impõe título inicial a páginas. Travessia entre janelas/edição falada, demais estados, desempenho, paletas e iPhone mantêm06/M1 abertos.


18/10/2026 — [Atualização obrigatória e leitura local com TalkBack](../docs/analises/2026-10-17-talkback-somente-leitura.md). Login passou a mapear HTTP 426 e restrição persistida para o aviso existente de atualização, preservando campos e ocultando a conta encerrada. Duas regressões de componente falharam antes e passaram depois; o fluxo nativo confirmou que o build antigo não contorna o bloqueio, o novo permanece fechado offline e resposta compatível permite a retomada. Autorização e contrato não mudam.
