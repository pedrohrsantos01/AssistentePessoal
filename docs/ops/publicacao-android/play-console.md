# Play Console — app, Play App Signing e teste interno (issue 13)

Quem executa: **Pedro**. Desbloqueia: issue 16 (SHA-256) e 17 (`eas submit`).

## Pré-requisitos

- Conta de desenvolvedor Google Play de Pedro, verificada.
- Issue 12 concluída (projeto EAS e keystore de upload).
- Política publicada ou ao menos aprovada (issue 04); a URL definitiva é `https://ritmo.phsdev.com/privacidade`.

## Passos

1. **Criar app**: nome `Ritmo`, idioma padrão português (Brasil), tipo App, gratuito. Aceitar as declarações.
2. **Play App Signing**: manter o padrão (chave de assinatura gerada e guardada pelo Google). A chave de upload é a do EAS.
3. **Teste interno**: Testar → Teste interno → criar faixa; lista de testadores com o e-mail Google de Pedro.
4. **Primeiro upload**: se o Console exigir upload manual antes da API de publicação, Pedro roda `eas build --profile production` (issue 17) e envia o AAB pela tela da faixa interna; os seguintes vão por `eas submit`.
5. **Conta de serviço para `eas submit`**: no Google Cloud do projeto vinculado, criar conta de serviço; no Play Console → Usuários e permissões, convidá-la só para o app `dev.ritmo.app` com permissão de liberar em faixas de teste. Gerar a chave JSON e **enviar direto ao EAS** (`eas credentials` → Google Service Account) ou guardar no cofre do Termbaker. Nunca no repositório.
6. **SHA-256**: Configuração → Integridade do app → Assinatura de apps → "Certificado da chave de assinatura do app" → copiar a impressão digital SHA-256 (`AA:BB:…`, 32 bytes). **Não** usar o certificado da chave de upload.
7. Formulários (Segurança dos dados, classificação, público-alvo, anúncios, acesso ao app): preencher na issue 19 com [o rascunho](play-formularios.md).

## Devolver ao agente

- SHA-256 da **app signing key** (valor público) → issue 16.
- Confirmação de que o pacote é `dev.ritmo.app` e a faixa interna existe.

## Como desfazer

- App em rascunho pode ser removido enquanto não publicado; depois de publicado, apenas despublicado. O pacote `dev.ritmo.app` fica reservado à conta.
- Conta de serviço: remover em Usuários e permissões e revogar a chave no Google Cloud.
