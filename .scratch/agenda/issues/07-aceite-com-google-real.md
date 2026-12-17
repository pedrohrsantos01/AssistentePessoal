# 07 · Projeto Google Cloud e aceite com o Google real

Status: ready-for-human
Blocked by: 06-jornada-android.md; publicação da API com HTTPS (`.scratch/publicacao-android/issues/15-publicar-api-e-site-no-coolify.md`)

Origem: REQ-AGD-001c, Q139, Q332.

## Escopo

O agente prepara o roteiro: projeto, tela de consentimento External publicada sem verificação, credenciais e URIs de redirecionamento. Pedro cria o projeto e guarda as credenciais no cofre e nos segredos do Coolify; o agente nunca vê os valores. Aceite com a conta Google de Pedro no emulador ou no aparelho.

## Andamento (16/12/2026)

O roteiro do agente está em [`api/ops/google-agenda.md`](../../../api/ops/google-agenda.md). Ele cobre:
- projeto e Calendar API;
- Branding, Audience (External, "Publish app" para sair do modo Testing e da expiração de 7 dias), Data Access (`calendar.readonly`) e o cliente Web com o endereço de retorno exato;
- as quatro variáveis no cofre e no Coolify;
- seis passos de aceite.

Falta, pela parte de Pedro:
- **API publicada com HTTPS:** o Google não aceita retorno em IP nem sem HTTPS, então o aceite só acontece depois da issue 15 da publicação.
- **Política de privacidade:** a publicada não menciona a leitura do Google Agenda, e o texto depende da aprovação de Pedro.
- **Execução do roteiro.**
