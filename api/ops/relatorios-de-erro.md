# Relatórios de erro

Quando algo quebra no app ou na API, um relatório pequeno vai para o Sentry, na região da União Europeia (Q166, Q354, Q356). Sem endereço configurado, nada é enviado. É assim que o código sai hoje, e o primeiro teste interno continua sem Sentry (Q93).

## Ligar

Quem faz: Pedro.

1. Antes de ligar em qualquer versão entregue a outras pessoas, aprove o texto novo da [política de privacidade](../../docs/ops/publicacao-android/rastreio-politica.md). A política publicada diz que o app não envia relatórios de erro.
2. Crie a conta em `sentry.io` e escolha **European Union** como local dos dados. Essa escolha não pode ser trocada depois; uma organização nos Estados Unidos não serve.
3. Crie dois projetos: um React Native (app) e um Java (API).
4. Nos dois, em *Security & Privacy*, ligue **Prevent Storing of IP Addresses** e deixe o *Data Scrubber* ligado.
5. Copie o DSN de cada projeto. Ele tem a forma `https://<32 caracteres>@o<número>.ingest.de.sentry.io/<número>`. O app e a API recusam qualquer endereço fora da região `de`.
6. API: no Coolify, preencha `RITMO_SENTRY_DSN` e reinicie. No ambiente de teste, preencha também `RITMO_SENTRY_ENVIRONMENT=test`.
7. App: gere a versão com `EXPO_PUBLIC_RITMO_SENTRY_DSN` no ambiente do build. O valor fica dentro do app e qualquer pessoa consegue ler. O DSN só permite enviar relatórios, não ler; mesmo assim, use o do projeto do app, nunca o da API.

Um endereço em formato errado impede o build do app e o início da API. Para desligar, apague a variável e reinicie a API ou gere outra versão do app.

## O que é enviado

Cada relatório é montado de novo a partir de uma lista do que pode sair. Um campo novo do SDK não sai por acidente.

| | App | API |
|---|---|---|
| Tipo do erro e lugar no código | Sim | Sim |
| Mensagem do erro | Só códigos nossos, como `invalid_appearance` | Nunca |
| Contexto | Nome das últimas telas, sistema e versão | Rota (`GET /api/v1/tasks/{id}`, sem o id) ou nome da rotina |
| Conta, nome, e-mail, títulos, corpo do pedido | Nunca | Nunca |

O endereço IP aparece na conexão com o Sentry, como em qualquer acesso à internet. O passo 4 impede que ele seja guardado.

## Limites de envio

O plano gratuito tem 5 mil eventos por mês.

- App: até 20 relatórios por abertura.
- API: o mesmo erro no mesmo lugar é enviado uma vez a cada 10 minutos.

## A escolha da pessoa

Em Ajustes, "Relatórios de erro" vem ligado e pode ser desligado. A escolha vale para aquele aparelho e não muda ao entrar ou sair da conta. Se a escolha não puder ser lida, nada é enviado. A opção só aparece em versões com endereço configurado.

## O que ainda falta

- **Falhas nativas do Android.** O relatório nativo não passa pelo filtro do app, então essa parte fica desligada. O Android vitals continua mostrando essas falhas.
- **Sessões sem falha.** A meta de 99,5% do PRD ainda não é medida pelo Sentry; depende da parte nativa.
- **Nomes originais do código do app.** Sem enviar os *source maps*, o lugar do erro aparece com o código compactado. O envio precisa de um token do Sentry no build.
- **Ensaio com o Sentry de verdade.** Os testes usam um transporte falso. Falta conferir a chegada de um erro do app e de um da API depois de criar os projetos.
