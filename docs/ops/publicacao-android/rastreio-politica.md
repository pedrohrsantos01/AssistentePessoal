# Rastreio da política, termos e exclusão de conta (issue 04)

Status: **proposta para aprovação de Pedro**. Revisão de 06/12/2026 para o primeiro AAB da `main` integrada (Q283). Páginas: [privacidade](../../../site/privacidade/index.html), [termos](../../../site/termos/index.html), [excluir conta](../../../site/excluir-conta/index.html), [password-reset](../../../site/password-reset/index.html).

## Afirmações e fontes

| Afirmação | Fonte |
|---|---|
| Controlador é Pedro Henrique Rodrigues dos Santos, pessoa física; contato `privacidade@phsdev.com` | Q219; Q226 (16/11/2026); spec/07 §5 |
| Pedido de exclusão atendido em até 15 dias | Q227 (16/11/2026); spec/07 §5 |
| Foro no domicílio do usuário | Q228 (16/11/2026); spec/07 §5 |
| Bases legais: consentimento (art. 7º, I); execução de contrato para conta/sync (art. 7º, V); legítimo interesse (art. 7º, IX) para relatórios de erro (Sentry, ainda inativo) | Q229 (16/11/2026); spec/07 §5 e REQ-NFR-003 (Q166) |
| Coleta e-mail, nome de exibição, fuso, início do dia | `users` em `api/src/main/resources/db/migration/V1__m1_foundation.sql` |
| Senha guardada só como hash Argon2 | `Identity.java` (`Argon2PasswordEncoder`); `users.password_hash` |
| Hábitos, metas, marcações e quantidades | `habits`, `habit_binary_facts`, `habit_day_states`, `habit_rules`, `habit_contributions` (V1 e V16–V18) |
| Tarefas, subtarefas, etiquetas, notas, prazos e recorrências | `tasks`, `tags`, `task_tags`, `task_series` (V7–V9) |
| XP, ofensivas, níveis e conquistas | `xp_*`, `streak_protections`, `user_achievements` (V1, V12–V14) e projeção de níveis em `app/src/features/gamification/domain/level.ts` |
| Preferências sincronizadas de lembretes e entrega local pelo Android | `tasks.reminder_enabled`, `habits.reminder_times`, `users.streak_reminder_time` (V7, V10 e V15), `app/src/core/notifications/` e Q252 para conteúdo visível na tela bloqueada |
| Identificadores de sessão e aparelho | `identity_sessions.device_id`, `identity_refresh_tokens` (V1) |
| IP só em memória para limitar tentativas, não gravado | `api/.../shared/RateLimits.java` (mapa em memória); nenhuma coluna de IP nas migrations V1–V6 |
| Sem coleta de localização, contatos, fotos, áudio ou dados de módulos de saúde e finanças | escopo publicado (Q283), `app/app.config.ts` e inspeção do manifesto final na issue 17 |
| Sem anúncios, analytics ou relatórios de erro próprios | `app/package.json` sem Sentry/PostHog (Q93) |
| Banco local no aparelho; credenciais no armazenamento seguro | `expo-sqlite` e `expo-secure-store` (`app/app.json`) |
| HTTPS obrigatório, sem conexão sem criptografia | `productOrigin` em `app/app.config.ts`; sem `networkSecurityConfig` no produto |
| Hostinger, VPS no Brasil (Campinas) | consulta somente leitura da API Hostinger em 16/11/2026: data center `cam` (BR) |
| Cloudflare: DNS/proxy/R2 | spec da publicação §2 (Q174, Q175, Q186) |
| Resend: e-mail de recuperação | `api/ops/domain-and-email-setup.md`; aceite-m1/02 |
| Google: Play e Android vitals | Q93 |
| Backups do ambiente de teste por 7 dias | Q221 |
| Link de recuperação vale 1 hora e é de uso único | `pt.resetPasswordHelp`; `identity_password_resets.expires_at/used_at` |
| Exclusão por e-mail, manual, no teste interno; no app antes de faixa fechada/aberta | Q220 |
| Público 18+ | spec/07 §5 (Menores); `pt.adults` |
| Ambiente de teste, dados podem ser apagados | Q175; banner da issue 08 |
| `/password-reset` não lê o fragmento | Q217; página sem `<script>` |

### Revisão de 21/12/2026: IA, voz e Agenda (proposta, aguarda aprovação de Pedro)

| Afirmação | Fonte |
|---|---|
| O que vai para a IA; notas, histórico, nome, e-mail e Agenda não vão | REQ-IA-012; esquema `AiInterpretRequest`; `app/src/features/assistant/domain/context.ts` |
| Consentimento mostra a empresa, a reserva e o país; empresa nova pergunta de novo | REQ-IA-013, REQ-IA-023; `AssistantFallbackTests` |
| A IA só propõe; confirmações | REQ-IA-002, REQ-IA-003 |
| Voz no aparelho ou pelo Google; sem áudio no servidor | REQ-IA-009, Q187; issue assistente/06 |
| Anthropic não treina com conteúdo da API | [termos comerciais](https://www.anthropic.com/legal/commercial-terms), consultado por busca em 21/12/2026 |
| OpenAI não treina por padrão com dados da API | [dados na API](https://developers.openai.com/api/docs/guides/your-data), idem |
| OpenRouter só encaminha a quem declara não coletar | `ProviderPreset` (`data_collection: deny`); [registro por provedor](https://openrouter.ai/docs/guides/privacy/provider-logging) |
| DeepSeek não garante com clareza | [termos da plataforma](https://cdn.deepseek.com/policies/en-US/deepseek-open-platform-terms-of-service.html); nenhuma cláusula sobre treino encontrada nas buscas |
| Texto e ações apagados em 90 dias | G280; `AssistantRetention` |
| Eventos saem 60 dias após o fim | `Agenda.KEEP_ENDED` |
| Desconectar apaga e revoga | REQ-AGD-005a; `Agenda.disconnect` |
| Uso Limitado do Google | [política de dados das APIs do Google](https://developers.google.com/terms/api-services-user-data-policy) |
| Chave própria cifrada, só os últimos 4 | REQ-IA-019; issue assistente/05 |

### Rascunho de 29/12/2026: relatórios de erro (aguarda aprovação de Pedro)

Texto para entrar em `site/privacidade/index.html` junto com a primeira versão que ligar o Sentry. A página ainda não mudou.

> **Relatórios de erro.** Quando o app falha, ele envia um relatório para nos ajudar a corrigir o problema. O relatório diz qual foi o erro, em que parte do código aconteceu, as últimas telas abertas, a versão do app e a do sistema. Ele não leva seu nome, seu e-mail nem o que você escreveu. Quem recebe é o Sentry, que guarda os dados na União Europeia. Os relatórios vêm ligados, e você pode desligar em Ajustes, em "Relatórios de erro".

| Afirmação | Fonte |
|---|---|
| O que vai e o que não vai no relatório | `app/src/core/telemetry/filter.ts`; `ErrorReports.java`; `error-reports.test.ts`; `ErrorReportsTests` |
| União Europeia | Q166; `errorReportsDsn` recusa outra região |
| Ligado por padrão, desliga em Ajustes | Q166, Q354; legítimo interesse, Q229 |

A frase da política que diz não haver relatórios de erro precisa sair na mesma publicação.

## Decisões aplicadas e pontos ainda abertos

Rodada 15 de `lacunas.md` (G146–G149 = Q226–Q229), respondida por Pedro em 16/11/2026:

1. **Controlador** (Q226): Pedro Henrique Rodrigues dos Santos, pessoa física; contato `privacidade@phsdev.com`. Preenchido em privacidade, termos e excluir conta.
2. **Prazo de exclusão** (Q227): até 15 dias, em `/excluir-conta` e na seção "Como excluir a conta" da política.
3. **Foro** (Q228): domicílio do usuário, nos termos §8.
4. **Bases legais** (Q229 e Q239): consentimento, execução de contrato (art. 7º, V) para conta/sync e legítimo interesse (art. 7º, IX) para limitação de tentativas e segurança da conta. A política anuncia a base de relatórios de erro futuros. Sentry entra na fatia de acabamento (Q93).
5. **Android vitals**: a política diz que o Google coleta pelo sistema e o Ritmo só consulta; continua para Pedro confirmar na aprovação final (issue 04).

## Fora do texto, de propósito

Fornecedores e recursos futuros (Sentry, PostHog) não aparecem: a política é revista a cada fatia que trouxer subprocessador novo (spec/07 §5).
