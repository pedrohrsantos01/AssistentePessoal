# Migração do app para o Expo SDK 58

Data: 16/12/2026. Pedido de Pedro: "migrar o sdk do expo pro 58 pra manter padrão atualizado". O SDK 58 é o estável atual (`expo@latest` = 58.1.3, lançado em 15/10/2026). A tag `next` do npm já aponta para o 59, que não foi adotado.

Fontes: [changelog do SDK 58](https://expo.dev/changelog/sdk-58), [guia de atualização 57→58](https://docs.expo.dev/bare/upgrade/?fromSdk=57&toSdk=58), [migração do Expo Router 57→58](https://docs.expo.dev/router/migrate/sdk-57-to-58/), [testes com Jest no Worklets](https://docs.swmansion.com/react-native-worklets/docs/guides/testing) e [no Reanimated](https://docs.swmansion.com/react-native-reanimated/docs/guides/testing).

## Versões

| Componente | SDK 57 | SDK 58 |
|---|---|---|
| Expo | 57.0.25 | 58.1.3 |
| React Native / React | 0.86.3 / 19.2.3 | 0.88.2 / 19.3.0 |
| Expo Router | 57.0.23 | 58.1.0 |
| expo-sqlite / expo-secure-store | 57.0.3 / 57.0.4 | 58.0.19 / 58.0.4 |
| expo-notifications / expo-task-manager | 57.0.25 / 57.0.23 | 58.1.11 / 58.0.15 |
| Reanimated / Worklets / Gesture Handler | 4.5.1 / 0.10.1 / 2.32.0 | 4.7.1 / 0.13.0 / 3.3.0 |
| Screens / Safe Area Context | 4.26.0 / 5.7.0 | 4.31.0 / 5.11.1 |
| Jest / jest-expo / babel-preset-expo | 29.7.0 / 57.0.5 / 57.0.13 | 30.5.2 / 58.0.16 / 58.0.30 |
| `@react-native/jest-preset` | 0.86.3 (transitivo) | 0.88.2 (declarado) |
| TypeScript / Drizzle / NativeWind | 6.0.3 / 0.45.3 / 4.2.7 | sem mudança |
| Android: Gradle / compileSdk, targetSdk / minSdk / NDK | 9.3.1 / 36 / 24 / 27.1.12297006 | 9.4.1 / 36 / 24 / 27.1.12297006 |

As versões vieram de `npx expo install expo@^58.0.0`, `npx expo install --fix` e `--check`, e foram fixadas exatas, como antes. `npx expo-doctor` passa 20/20.

## O que mudou no código

- **Tipos do React Native 0.88:** a API TypeScript estrita passou a ser o padrão. `Text`, `View` e `ScrollView` deixaram de ser classes, então os refs usam `TextInstance`, `HostInstance` e `ScrollViewInstance`.
  - `Keyboard.metrics()` e `Linking.getInitialURL()` podem devolver `undefined`.
  - O handler de `Dimensions.addEventListener` virou `Function` e ganhou anotação explícita.
  - Na lista de tarefas, o tipo da seção do `SectionList` declara `data`, e o rodapé vazio passa a ser `undefined`.
  - Nada disso muda o comportamento.
- **Config plugins:** `expo-status-bar` e `expo-web-browser` passaram a ter config plugins. Sem opções, os dois não fazem nada e foram registrados só para seguir o doctor. O `experimentalLauncherActivity` do web browser continua desligado.
- **Lockfile:** o pnpm manteve dois pacotes antigos do SDK 57.
  - `@expo/dom-webview` 57.0.1, peer opcional, foi re-resolvido para 58.0.2.
  - `@react-native/jest-preset` é peer obrigatório do `jest-expo` 58 e foi declarado em 0.88.2. Sem ele, o preset 0.86 não mapeia `react-native/react-private-interface`.
- **Jest:**
  - O resolver passou a ser `react-native-reanimated/jest/resolver`, como no guia atual do Reanimated. Com o do Worklets 0.13.0, o inicializador nativo do Reanimated chamava `runOnUISync`, que não existe sem runtime de UI.
  - O setup usa o mock oficial do Worklets e o `jestSetup.js` do Gesture Handler 3.
  - O Gesture Handler 3 exige `GestureHandlerRootView` acima de `GestureDetector`. O app já o tem em `_layout.tsx`, e os testes de componente das tarefas passaram a renderizar dentro dele.

## Quebras do SDK 58 que não atingem o app

- Expo Router: o app usa só `<Slot/>`, sem `initialRouteName`, `redirect`, `beforeRemove` ou `expo-router/react-navigation`.
- expo-notifications: o primeiro plano agora mostra notificações por padrão, mas o `setNotificationHandler` do app já decide explicitamente por conta.
- expo-sqlite sem libSQL: não era usado.
- `File.write()` assíncrono: o app não usa `expo-file-system`.
- APIs removidas do RN 0.88 (`InteractionManager`, `Touchable`, `StatusBar.backgroundColor` e outras): não eram usadas.

## Android

O template do SDK 58 liga o R8 no release (`android.enableMinifyInReleaseBuilds=true`, `proguard-android-optimize.txt`). O padrão do Expo foi mantido; a pasta `android/` é gerada e fica fora do git.

O APK de jornada (`dev.ritmo.journeytest`, x86_64) compilou em 26 min 36 s com 35,1 MB. Os 106 avisos de compilação vêm de bibliotecas: react-native-screens, expo-modules-core, Reanimated e outras. Há também um aviso do `MainActivity.kt` gerado pelo template do Expo, sobre um construtor depreciado do `DefaultReactActivityDelegate`. Nenhum vem do código do app.

## Verificação

- `pnpm typecheck`, `pnpm lint` e `pnpm test` passam sem warning. São 503 testes de domínio (502 passam, 1 pulado, como antes) e 20 suítes de componentes com 131 testes.
- Validação no emulador, com o R8 ligado, em 16/12/2026:
  - a jornada da Agenda passou (issue 06, `.scratch/agenda/issues/06-jornada-android.md`);
  - a jornada de Tarefas (`RuntimeTests.androidProductTasksJourneyWorksOfflineAndConverges`) passou em 13 min 40 s. Ela usa o arrastar do Gesture Handler 3. As 36 capturas estão em `docs/design/evidencias/2026-12-16/tarefas-android/`;
  - uma navegação manual completa serviu de base ao [manual do usuário](../manual/README.md). Os achados visuais estão na [rodada visual](../manual/rodada-visual-2026-12-16.md).
