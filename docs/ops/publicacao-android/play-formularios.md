# Play Console — Segurança dos dados, classificação e conteúdo do app (rascunho)

Status: **rascunho para revisão de Pedro** (issue 10). Pedro preenche no Play Console (issue 19). Revisão em 06/12/2026. Origem: Q93, Q173, Q220, Q283.

Escopo: primeiro AAB de `dev.ritmo.app` 0.2.0 da `main` integrada na faixa de teste interno, com conta sintética e a exceção Q175. Usar a [orientação de Segurança dos dados da Play](https://support.google.com/googleplay/android-developer/answer/10787469) ao conferir a classificação no Console e repetir a conferência se o conteúdo do commit do AAB mudar.

## 1. Segurança dos dados (Data safety)

### 1.1 Coleta e compartilhamento

| Pergunta | Resposta proposta | Fonte |
|---|---|---|
| O app coleta ou compartilha algum dos tipos de dados exigidos? | Sim | Migrations V1, V7, V10 e V12–V18 de `api/src/main/resources/db/migration/` |
| Todos os dados coletados são criptografados em trânsito? | Sim | Produto exige origem `https:` (`app/app.config.ts`, `productOrigin`); sem `networkSecurityConfig`/cleartext no produto (introspect da issue 01) |
| Os usuários podem pedir a exclusão dos dados? | Sim — URL `https://ritmo.phsdev.com/excluir-conta` (pedido por e-mail, atendido manualmente, Q220) | `site/excluir-conta/index.html` |
| Compartilha dados com terceiros? | Não. Fornecedores que tratam dados em nome do Ritmo (Hostinger, Cloudflare, Resend) são prestadores de serviço, que a Play não conta como compartilhamento — a confirmar no Console | `site/privacidade/index.html` §Com quem compartilhamos |

### 1.2 Tipos de dados

| Categoria da Play | Tipo | Coletado | Compartilhado | Opcional? | Finalidades | Fonte |
|---|---|---|---|---|---|---|
| Informações pessoais | Endereço de e-mail | Sim | Não | Obrigatório | Gerenciamento da conta; Funcionalidade do app (recuperação de senha) | `users.email`; `PasswordRecovery.java` |
| Informações pessoais | Nome | Sim (nome de exibição) | Não | Obrigatório | Funcionalidade do app | `users.display_name` |
| Atividade no app | Outro conteúdo gerado pelo usuário (hábitos, metas, quantidades, tarefas, subtarefas, etiquetas, notas, prazos e recorrências) | Sim | Não | Opcional, informado ao usar os recursos | Funcionalidade do app | `habits`, `habit_rules`, `habit_contributions`, `tasks`, `task_series`, `tags` |
| Atividade no app | Interações e progresso (marcações, conclusões e preferências de lembretes usadas para a funcionalidade do app) | Sim | Não | A confirmar no Console | Funcionalidade do app | `habit_binary_facts`, `habit_day_states`, `tasks`, `xp_events`, `user_achievements`, `streak_protections`, `reminder_times`, `streak_reminder_time` |
| Informações do app e desempenho | Registros de falhas | Não declarado pelo Ritmo: o Android vitals é coletado pelo Google no nível do sistema, não por SDK do app (Q93). A confirmar no Console se a Play exige declarar | `app/package.json` (sem Sentry/PostHog) |
| Identificadores do dispositivo ou outros | ID do dispositivo | Identificador técnico gerado pelo app (`device_id` da sessão), não ID de publicidade/hardware. Proposta: declarar como "Identificadores do dispositivo ou outros", finalidade Gerenciamento da conta/segurança — a confirmar no Console | `identity_sessions.device_id` |

Endereço IP: usado apenas em memória para limitar tentativas (`api/.../shared/RateLimits.java`) e não armazenado. Proposta: não declarar como coleta (processamento efêmero) — a confirmar no Console à luz da definição de "coleta" da Play.

Não coletados (declarar "não"): localização, contatos, fotos/vídeos, áudio, arquivos, agenda, mensagens, saúde/fitness, informações financeiras, histórico de navegação, IDs de publicidade, analytics de uso (sem PostHog, Q93), conteúdo enviado a IA.

#### Mudanças para a versão com assistente, voz e Agenda (rascunho de 21/12/2026)

Valem só para o AAB que incluir as issues 04, 05 e 06 do assistente. Trocam as respostas correspondentes acima:

| Item | Resposta proposta | Fonte |
|---|---|---|
| Agenda: eventos | Coletado, opcional, funcionalidade do app | `calendar_events`; conexão com o Google por escolha da pessoa |
| Outro conteúdo gerado pelo usuário | Inclui o texto dos pedidos ao assistente; opcional | `assistant_actions`, `ai_interpret_requests` (texto por 90 dias) |
| Áudio: gravações de voz | A confirmar no Console. O Ritmo não recebe áudio; sem modelo no aparelho, o reconhecimento é do serviço do Google | REQ-IA-009, Q187 |
| Compartilhamento | A confirmar: empresas de IA e Google agem a pedido da pessoa e com consentimento mostrado antes, exceções que a Play descreve | tela de consentimento, REQ-IA-013 |
| Conteúdo gerado por IA | O assistente propõe ações e perguntas curtas, sem gerar mídia. Conferir se a declaração de apps de IA se aplica | spec/05 |
| Exclusão no app | Sim, em Ajustes, além da URL | REQ-CTA-011 |
| Permissões | Entra `RECORD_AUDIO`; conferir no manifesto do AAB | issue assistente/06 |

#### Mudanças para a versão com relatórios de erro (rascunho de 29/12/2026)

Valem só para o AAB gerado com `EXPO_PUBLIC_RITMO_SENTRY_DSN`:

| Item | Resposta proposta | Fonte |
|---|---|---|
| Registros de falhas | Coletado, opcional (desliga em Ajustes), finalidade Análise. A confirmar no Console | `app/src/core/telemetry/` |
| Compartilhamento | Não: o Sentry trata os dados em nome do app, na União Europeia. A confirmar no Console | Q166 |

### 1.3 Práticas de segurança

- Criptografia em trânsito: sim (HTTPS obrigatório).
- Exclusão: sim, pela URL acima; exclusão no app (REQ-CTA-011) chega antes de qualquer faixa fechada/aberta (Q220).
- Revisão de segurança independente (MASA): não.
- Política de famílias: não aplicável (público 18+).

## 2. Classificação de conteúdo (questionário IARC)

| Item | Resposta proposta |
|---|---|
| Categoria | Utilitário, produtividade, comunicação ou outro (não jogo) |
| Violência, medo, sexualidade, linguagem imprópria, drogas, álcool, tabaco, apostas, humor grosseiro | Não |
| Interação entre usuários / conteúdo gerado compartilhado | Não: os dados de cada conta são privados e isolados (CLAUDE.md §5) |
| Compartilha localização do usuário com outros | Não |
| Compras digitais / moedas virtuais | Não (XP não é moeda nem pode ser comprado) |
| Navegador web irrestrito | Não: o app abre apenas `/privacidade` e `/termos` no navegador do sistema (Q218) |

Resultado esperado: classificação livre/mínima em todos os sistemas. A confirmar no Console após o questionário.

## 3. Conteúdo do app (outras declarações)

| Declaração | Resposta proposta | Fonte |
|---|---|---|
| Política de privacidade | `https://ritmo.phsdev.com/privacidade` | `site/privacidade/index.html` (publicação após aprovação da issue 04 e caixa da issue 20) |
| Anúncios | Não contém anúncios | sem SDK de anúncios em `app/package.json` |
| Acesso ao app | Requer login. Fornecer conta de teste sintética; e-mail e senha só no cofre do Termbaker e no campo do Console, nunca no repositório | — |
| Público-alvo e conteúdo | 18 anos ou mais; não atrai crianças | `site/termos/index.html` §3; `pt.adults` |
| App de notícias | Não | — |
| Apps de saúde / governo / financeiro | Não | — |
| Rastreamento de contatos/COVID | Não | — |
| Permissões sensíveis | O produto bloqueia `SYSTEM_ALERT_WINDOW`, armazenamento e alarmes exatos. Para os lembretes locais, conferir `POST_NOTIFICATIONS` e as demais permissões no manifesto do AAB final | `app/app.config.ts`, Q114 e Q173. Inspeção final na issue 17 |
| Exclusão de conta (URL obrigatória) | `https://ritmo.phsdev.com/excluir-conta` | Q220 |

## 4. Coerência

- Com a política (issue 04): mesmos dados, fornecedores, retenção de 7 dias dos backups e canal `privacidade@phsdev.com`.
- Com o manifesto (issue 01): sem permissões de localização, armazenamento ou câmera. A partir do build com a entrada por voz (assistente, issue 06, 21/12/2026), o manifesto tem `RECORD_AUDIO`; antes desse build, rever as respostas sobre áudio, IA e permissões das seções 1.2 e 3.
- Mudou fornecedor, permissão ou dado coletado em uma fatia nova? Revisar este rascunho e a política antes do build.
