# Play Console — Segurança dos dados, classificação e conteúdo do app (rascunho)

Status: **rascunho para revisão de Pedro** (issue 10). Pedro preenche no Play Console (issue 19); o agente não acessa o Console. Data: 16/11/2026. Origem: Q93, Q173, Q220.

Escopo: `dev.ritmo.app` 0.2.0 na faixa de teste interno, com conta sintética e a exceção Q175. Cada resposta aponta para a fonte no repositório. "A confirmar no Console" marca perguntas cuja redação ou opções o agente não consegue verificar.

## 1. Segurança dos dados (Data safety)

### 1.1 Coleta e compartilhamento

| Pergunta | Resposta proposta | Fonte |
|---|---|---|
| O app coleta ou compartilha algum dos tipos de dados exigidos? | Sim | `api/src/main/resources/db/migration/V1__m1_foundation.sql` (`users`, `habits`, XP) |
| Todos os dados coletados são criptografados em trânsito? | Sim | Produto exige origem `https:` (`app/app.config.ts`, `productOrigin`); sem `networkSecurityConfig`/cleartext no produto (introspect da issue 01) |
| Os usuários podem pedir a exclusão dos dados? | Sim — URL `https://ritmo.phsdev.com/excluir-conta` (pedido por e-mail, atendido manualmente, Q220) | `site/excluir-conta/index.html` |
| Compartilha dados com terceiros? | Não. Fornecedores que tratam dados em nome do Ritmo (Hostinger, Cloudflare, Resend) são prestadores de serviço, que a Play não conta como compartilhamento — a confirmar no Console | `site/privacidade/index.html` §Com quem compartilhamos |

### 1.2 Tipos de dados

| Categoria da Play | Tipo | Coletado | Compartilhado | Opcional? | Finalidades | Fonte |
|---|---|---|---|---|---|---|
| Informações pessoais | Endereço de e-mail | Sim | Não | Obrigatório | Gerenciamento da conta; Funcionalidade do app (recuperação de senha) | `users.email`; `PasswordRecovery.java` |
| Informações pessoais | Nome | Sim (nome de exibição) | Não | Obrigatório | Funcionalidade do app | `users.display_name` |
| Atividade no app | Outro conteúdo gerado pelo usuário (hábitos, marcações, XP) | Sim | Não | Obrigatório para usar o app | Funcionalidade do app | `habits`, `habit_binary_facts`, `xp_events` |
| Informações do app e desempenho | Registros de falhas | Não declarado pelo Ritmo: o Android vitals é coletado pelo Google no nível do sistema, não por SDK do app (Q93). A confirmar no Console se a Play exige declarar | `app/package.json` (sem Sentry/PostHog) |
| Identificadores do dispositivo ou outros | ID do dispositivo | Identificador técnico gerado pelo app (`device_id` da sessão), não ID de publicidade/hardware. Proposta: declarar como "Identificadores do dispositivo ou outros", finalidade Gerenciamento da conta/segurança — a confirmar no Console | `identity_sessions.device_id` |

Endereço IP: usado apenas em memória para limitar tentativas (`api/.../shared/RateLimits.java`) e não armazenado. Proposta: não declarar como coleta (processamento efêmero) — a confirmar no Console à luz da definição de "coleta" da Play.

Não coletados (declarar "não"): localização, contatos, fotos/vídeos, áudio, arquivos, agenda, mensagens, saúde/fitness, informações financeiras, histórico de navegação, IDs de publicidade, analytics de uso (sem PostHog, Q93), conteúdo enviado a IA.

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
| Permissões sensíveis | Nenhuma: produto bloqueia `SYSTEM_ALERT_WINDOW` e armazenamento (Q173); restam `INTERNET` e `VIBRATE` | introspect da issue 01 |
| Exclusão de conta (URL obrigatória) | `https://ritmo.phsdev.com/excluir-conta` | Q220 |

## 4. Coerência

- Com a política (issue 04): mesmos dados, fornecedores, retenção de 7 dias dos backups e canal `privacidade@phsdev.com`.
- Com o manifesto (issue 01): sem permissões de localização, armazenamento, câmera ou microfone.
- Mudou fornecedor, permissão ou dado coletado em uma fatia nova? Revisar este rascunho e a política antes do build.
