# Rastreio da política, termos e exclusão de conta (issue 04)

Status: **proposta para aprovação de Pedro**; lacunas Q226–Q229 aplicadas em 16/11/2026. Cada afirmação das páginas legais aponta para o comportamento existente em 16/11/2026. Páginas: [privacidade](../../../site/privacidade/index.html), [termos](../../../site/termos/index.html), [excluir conta](../../../site/excluir-conta/index.html), [password-reset](../../../site/password-reset/index.html).

## Afirmações e fontes

| Afirmação | Fonte |
|---|---|
| Controlador é Pedro Henrique Rodrigues dos Santos, pessoa física; contato `privacidade@phsdev.com` | Q219; Q226 (16/11/2026); spec/07 §5 |
| Pedido de exclusão atendido em até 15 dias | Q227 (16/11/2026); spec/07 §5 |
| Foro no domicílio do usuário | Q228 (16/11/2026); spec/07 §5 |
| Bases legais: consentimento (art. 7º, I); execução de contrato para conta/sync (art. 7º, V); legítimo interesse (art. 7º, IX) para relatórios de erro (Sentry, ainda inativo) | Q229 (16/11/2026); spec/07 §5 e REQ-NFR-003 (Q166) |
| Coleta e-mail, nome de exibição, fuso, início do dia | `users` em `api/src/main/resources/db/migration/V1__m1_foundation.sql` |
| Senha guardada só como hash Argon2 | `Identity.java` (`Argon2PasswordEncoder`); `users.password_hash` |
| Hábitos, marcações e XP | tabelas `habits`, `habit_binary_facts`, `habit_day_states`, `xp_*` (V1) |
| Identificadores de sessão e aparelho | `identity_sessions.device_id`, `identity_refresh_tokens` (V1) |
| IP só em memória para limitar tentativas, não gravado | `api/.../shared/RateLimits.java` (mapa em memória); nenhuma coluna de IP nas migrations V1–V6 |
| Sem localização, contatos, fotos, áudio, saúde, finanças | manifesto do produto (issue 01: só `INTERNET` e `VIBRATE`); spec/07 §5 |
| Sem IA, anúncios, analytics ou relatórios de erro próprios | `app/package.json` sem Sentry/PostHog/IA (Q93) |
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

## Decisões aplicadas e pontos ainda abertos

Rodada 15 de `lacunas.md` (G146–G149 = Q226–Q229), respondida por Pedro em 16/11/2026:

1. **Controlador** (Q226): Pedro Henrique Rodrigues dos Santos, pessoa física; contato `privacidade@phsdev.com`. Preenchido em privacidade, termos e excluir conta.
2. **Prazo de exclusão** (Q227): até 15 dias, em `/excluir-conta` e na seção "Como excluir a conta" da política.
3. **Foro** (Q228): domicílio do usuário, nos termos §8.
4. **Bases legais** (Q229): consentimento, execução de contrato (art. 7º, V) para conta/sync e legítimo interesse (art. 7º, IX) para Sentry. Como o Sentry não está ativo no M1 (Q93), a política só anuncia que relatórios de erro futuros usarão essa base. O texto mantém também o legítimo interesse para limitação de tentativas e segurança da conta, proposto no rascunho e não citado em Q229: Pedro confirma ou retira ao aprovar o texto.
5. **Android vitals**: a política diz que o Google coleta pelo sistema e o Ritmo só consulta; continua para Pedro confirmar na aprovação final (issue 04).

## Fora do texto, de propósito

Fornecedores e recursos futuros (IA, voz, agenda, Sentry, PostHog, Google Calendar) não aparecem: a política é revista a cada fatia que trouxer subprocessador novo (spec/07 §5).
