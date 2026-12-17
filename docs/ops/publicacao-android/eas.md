# EAS — projeto e credenciais (issue 12)

Quem executa: **Pedro**. Desbloqueia: issue 17 e o `projectId` no config do app.

## Pré-requisitos

- Conta Expo de Pedro (o agente não cria conta nem faz login).
- Repositório com a issue 01 aplicada: `app/eas.json` e `app/app.config.ts`.
- Node 24 e `pnpm install` no `app/`.

## Passos

1. No `app/`: `pnpm dlx eas-cli@latest login` (ou `npx eas-cli login`).
2. `EXPO_PUBLIC_RITMO_API_ORIGIN=https://ritmo.phsdev.com pnpm dlx eas-cli@latest init` — escolha criar o projeto `ritmo` na conta/organização de Pedro. Como o config é dinâmico (`app.config.ts`), o EAS mostra o `projectId` e pede para adicioná-lo manualmente; **não** edite o arquivo, apenas anote o valor.
3. Confira owner e slug: `pnpm dlx eas-cli@latest project:info` (slug `ritmo`).
4. Credenciais Android: `RITMO_EAS_PROJECT_ID=<projectId> EXPO_PUBLIC_RITMO_API_ORIGIN=https://ritmo.phsdev.com pnpm dlx eas-cli@latest credentials -p android` → perfil `production` → gerar **keystore de upload** gerenciada pelo EAS. Não baixe a keystore para o repositório.
5. Não rode `eas build` ainda: o primeiro build é a issue 17, depois de 13, 15 e 16.

## Development client (opcional, fora da publicação)

O perfil `development` gera o APK `dev.ritmo.development` com `expo-dev-client` para desenvolver com o Metro; não vai para a Play Store. Depende só dos passos 1 a 3. Pedro executa, no `app/`: `RITMO_EAS_PROJECT_ID=<projectId> pnpm dlx eas-cli@latest build --platform android --profile development`. Se o EAS pedir uma keystore para esse pacote, deixe-o gerar uma nova; não reutilize a keystore de upload do produto. Uso do APK: [README do app](../../../app/README.md#development-client-e-metro).

## Devolver ao agente

- `projectId` (UUID público do projeto EAS) e o owner (nome da conta Expo). O agente grava o valor como `RITMO_EAS_PROJECT_ID` no `env` dos perfis do `eas.json` e confere com `expo config`.

## Como desfazer

- Projeto criado por engano: apagar em expo.dev → Project settings → Delete project. Keystore de upload: só substituir pelo fluxo de "upload key reset" da Play (a app signing key fica no Google e não muda).
