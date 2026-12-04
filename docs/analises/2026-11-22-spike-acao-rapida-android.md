# Spike REQ-HAB-008b — ação "marcar como feito" sem abrir o app (Android, release)

Data: 22/11/2026. Fatia 8, issues [01](../../.scratch/fatia-08-notificacoes/issues/01-spike-acao-rapida-android.md) (agente) e [02](../../.scratch/fatia-08-notificacoes/issues/02-executar-spike-no-aparelho-fisico.md) (Pedro, aparelho físico).

**Status em 25/11/2026 · protocolo e build prontos.** A rodada no emulador segue pendente pela indisponibilidade da interop WSL–Windows. Pedro escolheu usar só o emulador nesta retomada. O aceite físico e a escolha da rota da issue 06 ficam para uma etapa posterior (Q109).

## 1. Pergunta

Com o app fechado, a ação "Marcar como feito" da notificação local registra o cumprimento sem abrir o app, de forma confiável, num build release Android? Critério Q246: aprova só com 40/40 ações registradas, sem duplicata, em 4 cenários × 10. Qualquer falha leva ao fallback Q109: a ação abre o app e registra na abertura. Q247: o atraso do alarme inexato (instante previsto × entregue) é medido por mediana e p95, sem gate.

## 2. Versões

| Item | Versão |
|---|---|
| Expo / React Native / React | 57.0.25 / 0.86.3 / 19.2.3 |
| `expo-notifications` | 57.0.25 (`bundledNativeModules` do Expo 57.0.25: `~57.0.21`; fixado em versão exata) |
| `expo-task-manager` | 57.0.23 (`~57.0.20`; fixado em versão exata) |
| Build | `assembleRelease`, `x86_64` + `arm64-v8a`, assinado com a chave de debug do template (só para teste local) |
| Pacote | `dev.ritmo.notificationspike`, separado de `dev.ritmo.app` |
| APK | 66,1 MB, SHA-256 `a4cf06e00ced9c678fc74e8841c95205c037cf1754173c96f91fc8015e71a99c`; `aapt2`: sem `SCHEDULE_EXACT_ALARM`/`USE_EXACT_ALARM`; com `POST_NOTIFICATIONS` e `RECEIVE_BOOT_COMPLETED` |

`expo-task-manager` é necessário. No `expo-notifications` 57, `ExpoHandlingDelegate.handleNotificationResponse` só executa as tasks registradas com `Notifications.registerTaskAsync` quando o app não está em primeiro plano e o botão não é o toque padrão. A documentação de `registerTaskAsync` diz o mesmo: "Only on Android, the task also runs in response to a notification action tap when the app is backgrounded or terminated". Sem essa rota, o botão com `opensAppToForeground:false` não executa JS com o app morto.

Q114 é garantido pela configuração. `app.config.ts` bloqueia `SCHEDULE_EXACT_ALARM` e `USE_EXACT_ALARM` (`tools:node="remove"` no manifesto gerado). Sem a permissão, o `ExpoSchedulingDelegate` agenda com `setAndAllowWhileIdle`, um alarme inexato.

## 3. O que foi construído

- `app/src/core/notifications/response.ts` traduz a resposta em `habit.mark` pela API do `AccountStore` (`enqueue`), que grava a intenção e a projeção na mesma transação, sem rede (CLAUDE §1 regra 5). O dia gravado é o dia lógico lembrado, que vem nos dados da notificação, dentro da janela de 7 dias (Q257). Resposta de outra conta é ignorada (Q256). Hábito ausente, excluído ou já cumprido não grava nada (suposição 9). Por isso a mesma resposta repetida gera um único cumprimento. A issue 04/06 adota esse tradutor ou o descarta.
- `app/harness/notification-spike.ts` é a variante isolada, ativada por `EXPO_PUBLIC_RITMO_NOTIFICATION_SPIKE=1`, que não combina com nenhuma outra flag. Ela usa uma conta sintética offline, sem servidor. A task é definida e registrada no escopo do módulo, como exige o modo headless. Os deep links `ritmo://notification-spike/schedule?...` e `.../report?run=` criam 10 hábitos sintéticos, um por ação, para que cada ação seja contável, e agendam 10 lembretes no canal "Hábitos" (Q253), com a categoria de ação "Marcar como feito". A medição fica num SQLite próprio do harness (`ritmo-notification-spike.db`), fora do schema do produto.
- `app/harness/notification-spike-report.ts` resume cada cenário: registrados, ausentes, duplicatas (mais de um `habit.mark` por hábito), execuções do handler, mediana e p95 do atraso.
- `scripts/verify-notification-spike.ps1` roda um cenário, agenda, coloca o Android no estado do cenário, espera as respostas e grava o relatório JSON e os registros da spike. O toque automático por `uiautomator` só é permitido no emulador, com `-AutoTap`. O script restaura a configuração de economia de bateria ao sair do cenário Doze.

## 4. Testes

| Teste | Resultado (22/11/2026) |
|---|---|
| `test/notification-response.test.ts` (SQLite real): registra intenção + projeção; repetir/reabrir não duplica; falha da projeção não deixa intenção; dia passado na janela; fora da janela, outra conta, ausente e excluído não gravam; dados inválidos | 6/6 verdes (escrito antes do handler, vermelho por módulo ausente) |
| `test/notification-spike-report.test.ts`: percentis, aprovação só sem ausente nem duplicata, entrega repetida | 4/4 verdes |
| `test/integration/notification-action.test.ts` via `RuntimeTests.notificationActionConvergesAsOneFulfilmentThroughTheRealHttpApi` (API e Postgres reais): dois aparelhos respondem offline, sincronizam, e o resultado é um cumprimento e 10 XP nos dois; outra conta não recebe nada | verde |
| `pnpm typecheck && pnpm lint && pnpm test` | verdes, sem aviso (domínio 344 + 1 pulado; componentes 79) |
| `./gradlew check` | `ModularityTests` e o teste novo verdes; 7 falhas de `WebSessionTests` por `HttpTimeoutException` sob load em torno de 70 (sem relação com a spike; reexecução isolada pendente por memória < 3 GB) |

## 5. Protocolo (Q246/Q247)

Cada cenário agenda 10 lembretes, o primeiro a +120 s e os seguintes a cada 60 s. O operador toca "Marcar como feito" em cada um quando chega, sem abrir o app. O relatório é aberto só depois do cenário.

| Cenário | Estado do app/aparelho antes dos lembretes |
|---|---|
| `background` | Home: processo vivo em segundo plano |
| `recents` | App removido dos recentes (cartão deslizado), o que encerra o processo sem "forçar parada" |
| `reboot` | Aparelho reiniciado depois de agendar; os lembretes precisam sobreviver ao boot |
| `doze` | Economia de bateria ligada, desconectado da carga, tela apagada e `deviceidle force-idle` (no físico, Doze natural ou forçado por `adb`) |

Aprovação de cada cenário: 10/10 com `recorded=10`, `duplicates=0` e `missing=[]`. Aprovação da spike: os 4 cenários aprovados no **aparelho físico** (Q109). O emulador só valida o protocolo. "Forçar parada" fica fora: ela cancela alarmes e bloqueia receivers por definição do Android. Fica registrado aqui como limite, não como falha.

Atraso: `entregue − previsto`, onde "entregue" é `notification.date` da resposta. É reportado por cenário, sem gate.

## 6. Resultados

### Emulador (validação do protocolo)

Não executado: BLOQUEIO de ambiente (§8).

| Cenário | Registrados | Duplicatas | Atraso mediana / p95 |
|---|---|---|---|
| background | — | — | — |
| recents | — | — | — |
| reboot | — | — | — |
| doze | — | — | — |

### Aparelho físico (issue 02)

Adiado por Pedro em 25/11/2026. O roteiro da issue 02 permanece disponível.

| Campo | Valor |
|---|---|
| Modelo / Android | — |
| background | — |
| recents | — |
| reboot | — |
| doze | — |

## 7. Limites conhecidos e riscos

- **Forçar parada**: fora do protocolo (Q246). Depois dela, nenhum lembrete do app dispara até a próxima abertura.
- **Fabricantes com gestão agressiva de bateria** (Xiaomi, Samsung e outros) podem não iniciar o JS headless ou atrasar alarmes. Só o aparelho físico de Pedro decide. O resultado vale para esse modelo e essa versão do Android.
- **Cofre com a tela bloqueada**: o handler abre a sessão pelo `SecureStore`. Se o Keystore recusar a leitura com o aparelho bloqueado, a ação falha e conta como falha da spike.
- **Duas conexões SQLite**: com o processo vivo, a task roda no runtime existente. O harness abre e fecha a própria sessão, e as respostas são enfileiradas uma de cada vez. A verificação "já cumprido" acontece fora da transação do `enqueue`. Uma corrida entre o toque no card e a ação no mesmo instante poderia gerar dois `habit.mark` locais. O servidor converge para um cumprimento e uma concessão (teste de integração), mas a issue 06 deve mover a verificação para dentro da transação, se adotar o handler.
- **Origem `notification`** (Q259) não entra na spike: `source` em `habit.mark` é da issue 06 (V11).
- **Dependência no produto**: `expo-notifications` e `expo-task-manager` são autolinkados também em `dev.ritmo.app`, mas nenhum código do produto os importa. Se a rota for o fallback, a issue 06 remove `expo-task-manager`.

## 8. Retomada de 25/11/2026

- A branch `feat/fatia-08-notificacoes` passou a reunir o planejador e a prova Android no merge `6ed0ca3`. O APK existente veio do commit `2a295e1`, com o SHA-256 da §2.
- A execução de `cmd.exe` falhou com `Exec format error` também fora do sandbox. O SDK Linux desta sessão tem `adb` e build-tools, mas falta o emulador e o acesso a `/dev/kvm`. Os AVDs estão no Windows.
- A revisão do runner ajustou as aspas do deep link para preservar os parâmetros no shell Android. No Doze, a sondagem consulta notificações ativas antes de acordar a tela e retorna ao repouso depois da tentativa de toque. Os registros da spike são filtrados a partir do início da rodada, preservando o logcat. Esses ajustes ainda aguardam a execução no AVD. [Implementação do comando de listagem no Android](https://android.googlesource.com/platform/frameworks/base/%2B/android16-qpr2-release/services/core/java/com/android/server/notification/NotificationShellCmd.java).
- App integrado: typecheck e lint passaram, com 381 testes de domínio aprovados e 1 ignorado, além de 79 testes de componentes aprovados. A tentativa de rodar os testes dentro do sandbox falhou em desempenho e recuperação de senha. As falhas desapareceram na execução autorizada fora do sandbox.
- API com Java 21 e Docker: 166 aprovados, 12 ignorados e uma falha de fixture em `OperationalSchedulingTests` no `gradlew check`. O diário do systemd mostrou que o `ExecStopPost` ultrapassou os 2 s configurados no cenário de teste. A classe passou na reexecução isolada. `WebSessionTests`, `ModularityTests`, o teste do novo handler com API e PostgreSQL reais e as 13 verificações Python passaram na rodada completa.

### Bloqueio do emulador

```
BLOQUEIO: REQ-HAB-008b, rodada da spike no emulador (issue 01)
Ambiguidade: a interop WSL→Windows está desligada nesta sessão (`cmd.exe` falha com "Exec format error"/`MZ...: not found`; `/proc/sys/fs/binfmt_misc/WSLInterop` não existe). Sem ela, o agente não alcança o `adb.exe` nem o emulador `Pixel_9` do Windows. O WSL não tem `/dev/kvm` nem o binário `emulator`.
Opções: (a) retomar em uma sessão Windows com PowerShell e acesso ao SDK; (b) usar uma sessão WSL com interop funcional e acesso ao AVD visível.
Recomendo: (a) para a rodada atual, conforme a escolha de Pedro de adiar o aparelho físico.
```
