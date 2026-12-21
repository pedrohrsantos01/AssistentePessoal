# Google Agenda: projeto no Google Cloud e aceite com o Google real

Roteiro da [issue 07 da Agenda](../../.scratch/agenda/issues/07-aceite-com-google-real.md) (REQ-AGD-001c, Q139, Q332). **Pedro executa** o console do Google, o cofre e o Coolify; o agente não vê nem registra credenciais. Preparado em 16/12/2026, a partir das páginas oficiais listadas no fim. A interface do console muda com frequência: se um rótulo não bater, siga o equivalente na tela.

## Antes de começar

1. **A API publicada com HTTPS em `https://ritmo.phsdev.com`** ([issue 15 da publicação](../../.scratch/publicacao-android/issues/15-publicar-api-e-site-no-coolify.md)). O Google só aceita endereço de retorno em HTTPS, num domínio real (não IP), com correspondência exata. Sem isso dá para criar o projeto, mas não fazer o aceite.
2. **Política de privacidade com o Google Agenda:**
   - O console exige os links de página inicial, privacidade e termos para app External em produção.
   - A política publicada (`site/privacidade/index.html`) ainda não fala da leitura da agenda: o que o Ritmo lê, onde guarda, por quanto tempo, como revogar e o uso limitado aos dados da API do Google.
   - O texto depende de aprovação de Pedro, como na issue 04 da publicação. O agente pode redigir a proposta quando Pedro pedir.
3. **Conta Google de Pedro** com verificação em duas etapas, para criar o projeto e ser o contato do desenvolvedor.

## 1. Projeto e API

1. Em <https://console.cloud.google.com/>, crie o projeto `ritmo` (o seletor de projetos oferece "Novo projeto").
2. Em **APIs e serviços → Biblioteca** (<https://console.developers.google.com/apis/library>), procure **Google Calendar API** e clique em **Ativar**. O escopo da agenda só aparece na etapa 4 depois disso.

## 2. Google Auth Platform → Branding

Menu **Google Auth Platform → Branding**:

| Campo | Valor |
|---|---|
| Nome do app | `Ritmo` |
| E-mail de suporte do usuário | uma caixa monitorada de Pedro (por exemplo `privacidade@phsdev.com`) |
| Logotipo | deixe vazio. Com logotipo o Google pede verificação, e o nome e o logo só aparecem depois dela |
| Página inicial | `https://ritmo.phsdev.com` |
| Política de privacidade | `https://ritmo.phsdev.com/privacidade` |
| Termos de serviço | `https://ritmo.phsdev.com/termos` |
| Domínios autorizados | `phsdev.com` |
| Contato do desenvolvedor | e-mail de Pedro |

## 3. Audience

1. **Tipo de usuário: External** (Q139).
   - Existe também o tipo "Personal", restrito à própria conta Google, sem limite de usuários nem expiração. É uma escolha única e definitiva, e não atende outras pessoas no teste interno.
   - A decisão do projeto continua sendo External.
2. Clique em **Publish app** (Publicar app) para sair de **Testing** para **In production**. Isso é obrigatório:
   - em Testing, a autorização expira 7 dias depois do consentimento, junto com o refresh token;
   - nesse caso o Ritmo mostraria "Reconectar" toda semana (REQ-AGD-005).
3. Publicado **sem verificação**, que é o que o Q139 aceita:
   - o Google mostra a tela de "app não verificado", e a pessoa segue por "Avançado";
   - o projeto aceita no máximo **100 usuários novos em toda a vida**, sem como zerar o limite.

   A verificação oficial (justificativa e vídeo de demonstração) só entra se o Ritmo virar produto.

## 4. Data Access

1. **Adicionar ou remover escopos**. Em "Adicionar escopos manualmente", informe `https://www.googleapis.com/auth/calendar.readonly` e clique em **Atualizar**.
2. Do mesmo jeito, acrescente `https://www.googleapis.com/auth/calendar.events.owned` e clique em **Atualizar** e em **Salvar**. É o que deixa o assistente criar eventos nos calendários da própria pessoa (REQ-AGD-002a). O Ritmo só o pede quando a pessoa confirma o primeiro evento; conectar a agenda continua pedindo só leitura.
3. Confira na tabela que esses são os **únicos** dois escopos além dos básicos, e veja a classificação que o Google dá a cada um. Se algum aparecer como "restrito", pare e avise antes de seguir: as regras de verificação são outras.

## 5. Clients

1. **Clients → Create Client** (Criar cliente), tipo **Web application** (Aplicativo da Web), nome `ritmo-api`.
2. Em **URIs de redirecionamento autorizados**, exatamente:

   ```text
   https://ritmo.phsdev.com/api/v1/agenda/google/callback
   ```

   Sem barra no fim e sem curinga. "Origens JavaScript autorizadas" fica vazio. A mudança pode levar de minutos a algumas horas para valer.
3. **O secret só aparece inteiro uma vez, na criação.**
   - Copie o client ID e o secret direto para o cofre do Termbaker, sem colar em chat, arquivo ou print.
   - Depois disso o console mostra só os últimos quatro caracteres. Para trocar, use **Add Secret** e apague o antigo depois.

## 6. Cofre e Coolify

| Variável da API | Valor | Onde guardar |
|---|---|---|
| `RITMO_GOOGLE_CLIENT_ID` | client ID da etapa 5 | cofre e segredo no Coolify |
| `RITMO_GOOGLE_CLIENT_SECRET` | secret da etapa 5 | cofre e segredo no Coolify |
| `RITMO_GOOGLE_REDIRECT_URI` | `https://ritmo.phsdev.com/api/v1/agenda/google/callback` | variável no Coolify (não é segredo) |
| `RITMO_CALENDAR_TOKEN_KEY` | `k1:` seguido de 32 bytes aleatórios em Base64, por exemplo gerado com `echo "k1:$(openssl rand -base64 32)"` direto no campo do segredo | cofre e segredo no Coolify |
| `RITMO_AGENDA_WEBHOOK_URL` | `https://ritmo.phsdev.com/api/v1/agenda/google/notifications`, só depois dos passos 1 a 6 do aceite passarem pelo polling | variável no Coolify (não é segredo) |

Reimplante a API. Sem essas variáveis, a conexão responde 503 e o resto da API segue igual ([ambiente de teste interno](ambiente-teste-interno.md)).

O webhook (REQ-AGD-004a, issue 08 da Agenda) fica desligado enquanto `RITMO_AGENDA_WEBHOOK_URL` estiver vazia. Antes de ligar:

- confirme o limite de avisos (`RITMO_RATE_GOOGLE_NOTIFICATIONS`, 120 por minuto por endereço, [rate limits](rate-limits.md));
- confira que o Cloudflare não desafia nem bloqueia `POST` sem navegador nessa rota (o Google envia com o agente `APIs-Google`);
- confira que um `robots.txt` em `ritmo.phsdev.com`, se houver, não proíbe `/api/`, porque o Google respeita o arquivo ao enviar os avisos.

Para desligar, esvazie a variável e reimplante: o ciclo seguinte fecha os canais abertos, e o polling continua.

Para trocar a chave de cifra depois, acrescente a nova na frente, por exemplo `k2:<nova>,k1:<antiga>`. Os tokens são recifrados com a chave nova na próxima atualização de cada conta (REQ-AGD-001b). Nunca remova a chave antiga antes disso.

## 7. Aceite com o Google real

No aparelho ou no emulador, com o APK de teste interno ou `preview` apontado para `https://ritmo.phsdev.com`:

1. **Ajustes → Agenda Google → Conectar Google Agenda.** Entre com a conta de Pedro, passe pela tela de app não verificado e permita só a leitura da agenda. O app volta com "Agenda Google conectada".
2. Os calendários da conta aparecem, só o principal ligado. Ligue mais um.
3. Em até 15 minutos (o polling), os eventos dos calendários escolhidos aparecem na aba Agenda, e os de hoje no card do Briefing.
4. Crie, mude e cancele um evento no Google Agenda. A mudança chega ao app no ciclo seguinte.
5. Em <https://myaccount.google.com/permissions>, remova o acesso do Ritmo. No ciclo seguinte, o card sai do Briefing e aparece "Reconectar". Reconecte e confira que a seleção foi mantida.
6. Desconecte em Ajustes. O Ritmo some da página de permissões da conta Google, e os eventos somem do app.
7. Conecte de novo e, no assistente, peça "dentista amanhã às 14h" e confirme:
   - o Google pede a permissão de criar eventos; permita, com a mesma conta;
   - o evento aparece na Agenda com "Ainda não foi para o Google" e, passados os 10 segundos e a sincronização, sem a marca;
   - no Google Agenda ele está no calendário principal, uma vez só.
8. Peça outro evento e toque em "Desfazer" antes dos 10 segundos: nada chega ao Google.
9. Teste a recusa: desconecte e conecte de novo, peça um evento e recuse a permissão. O aviso oferece "Dar acesso", e a leitura da agenda continua. Dê o acesso: o evento vai sozinho.
10. Depois de ligar o webhook: conecte de novo, crie um evento no Google Agenda e espere um minuto, traga o app para a frente e confira que o evento já está lá, sem esperar o ciclo de 15 minutos. Nos logs da API não deve aparecer `agenda channel not opened` para o calendário principal.

Pedro devolve só o resultado de cada passo, sem e-mail, IDs, tokens ou prints com dados da conta.

## Fontes

- [Configurar a tela de consentimento](https://developers.google.com/workspace/guides/configure-oauth-consent) e [criar credenciais](https://developers.google.com/workspace/guides/create-credentials)
- Ajuda do Google Auth Platform: [Branding](https://support.google.com/cloud/answer/15549049), [Audience](https://support.google.com/cloud/answer/15549945), [Data Access](https://support.google.com/cloud/answer/15549135), [Clients](https://support.google.com/cloud/answer/15549257) e [verificação](https://support.google.com/cloud/answer/9110914)
- [OAuth 2.0 para aplicativos de servidor web](https://developers.google.com/identity/protocols/oauth2/web-server)
- [Notificações push da Calendar API](https://developers.google.com/workspace/calendar/api/guides/push), [events.insert](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert), [events.watch](https://developers.google.com/workspace/calendar/api/v3/reference/events/watch) e [channels.stop](https://developers.google.com/workspace/calendar/api/v3/reference/channels/stop)
