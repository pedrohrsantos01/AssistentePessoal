# 01 — Spike REQ-HAB-008b: ação "marcar como feito" sem abrir o app (Android, release)

Status: ready-for-agent
Blocked by: none

## Problema e resultado

REQ-HAB-008b (spec/02:149, Q109/G29) proíbe prometer na UI a ação rápida sem prova em build release no aparelho físico. Esta issue entrega o build de prova, o protocolo e a execução no emulador; a execução no aparelho físico é a issue 02. Resultado: evidência para escolher a rota da issue 06 (registro em segundo plano ou fallback "abre o app e registra na abertura").

## Escopo

- Fixar `expo-notifications` (e `expo-task-manager` só se necessário) na versão do SDK 57; config plugin no `app.config.ts` sem `SCHEDULE_EXACT_ALARM` (Q114).
- Variante de harness isolada por flag (padrão dos harnesses existentes, nunca no build de produto): agenda uma notificação com ação "marcar como feito" para um hábito binário existente da conta de teste, alguns minutos à frente.
- Handler da resposta com o app fechado: abre a base local da conta ativa e grava `habit.mark` + projeção na mesma transação pela API do `account-store` (CLAUDE §1 regra 5), sem rede; remove a notificação. Mesma resposta repetida = um cumprimento.
- Protocolo de medição conforme Q246 (4 cenários × 10 ações — segundo plano, removido dos recentes, após reinício, Doze/economia de bateria; aprova só com 40/40 sem duplicata; "forçar parada" fora) e Q247 (atraso instante previsto × entregue, mediana e p95, sem gate).
- Execução no emulador visível (CLAUDE §6) para validar o protocolo; roteiro para Pedro executar no aparelho (issue 02).
- Relatório `docs/analises/AAAA-MM-DD-spike-acao-rapida-android.md`.

## Aceite

- TDD: teste de integração do handler (store real em SQLite de teste) escrito antes — ação grava intenção + projeção numa transação; repetir não duplica; após sync contra a API real, um cumprimento e uma concessão de XP.
- Build release (`assembleRelease`) instalável com a variante; protocolo Q246 executado no emulador com resultados por cenário; atraso medido conforme Q247.
- Relatório com versões, cenários, contagens, atrasos, limitações ("forçar parada") e recomendação de rota.
- `pnpm typecheck && pnpm lint && pnpm test` verdes; nenhum warning novo; nada da variante entra no build de produto.

## Arquivos prováveis

`app/package.json`, `app/app.config.ts`, `app/harness/*` (variante nova), `app/src/core/notifications/response.ts` (protótipo do handler), `app/test/integration/notification-action.test.ts`, `scripts/verify-notification-spike.ps1`, `docs/analises/*-spike-acao-rapida-android.md`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test
pwsh scripts/verify-notification-spike.ps1   # emulador visível
```

## Comments

Primeira issue por G1 ("spike primeiro"). Critério e medição fixados em Q246/Q247.

21/11/2026: lacunas resolvidas por Pedro (rodada 16 de `lacunas.md`, G166–G180 = Q246–Q260). Marcadores `[Lx]` substituídos pelas decisões. Passa a `ready-for-agent`.

## Resultado

22/11/2026. **Build, protocolo e handler entregues. A rodada no emulador não foi executada (BLOQUEIO de ambiente), e não há veredito, nem provisório.** Relatório: [docs/analises/2026-11-22-spike-acao-rapida-android.md](../../../docs/analises/2026-11-22-spike-acao-rapida-android.md). Roteiro do aparelho físico: issue 02, seção "Roteiro".

- **Dependências** (`npx expo install`, depois fixadas em versão exata): `expo-notifications` 57.0.25 e `expo-task-manager` 57.0.23. O task manager é necessário: no `expo-notifications` 57, o botão de ação com o app em segundo plano ou fechado só executa JS pela task de `registerTaskAsync` (`ExpoHandlingDelegate.handleNotificationResponse`).
- **Q114**: `SCHEDULE_EXACT_ALARM` e `USE_EXACT_ALARM` estão bloqueadas no manifesto (`tools:node="remove"`). Com isso o agendamento usa `setAndAllowWhileIdle`, um alarme inexato.
- **Handler** `app/src/core/notifications/response.ts`: grava `habit.mark` por `AccountStore.enqueue`, que faz intenção + projeção numa transação, sem rede. Usa o dia lembrado dentro de 7 dias (Q257) e ignora outra conta (Q256). Ausente, excluído ou já cumprido não grava nada. TDD: `test/notification-response.test.ts` (6) ficou vermelho e depois verde. O teste de integração `test/integration/notification-action.test.ts`, via `RuntimeTests.notificationActionConvergesAsOneFulfilmentThroughTheRealHttpApi` (API e Postgres reais), passou: dois aparelhos respondem e o resultado é 1 cumprimento e 10 XP.
- **Variante** `dev.ritmo.notificationspike` (`EXPO_PUBLIC_RITMO_NOTIFICATION_SPIKE=1`, isolada de outras flags): conta sintética offline e task headless no escopo do módulo. Os deep links agendam e relatam, e a medição fica num SQLite do harness. O resumo Q246/Q247 está em `harness/notification-spike-report.ts`, com 4 testes.
- **Protocolo**: `scripts/verify-notification-spike.ps1 -Scenario background|recents|reboot|doze` (10 ações; `-AutoTap` só no emulador). Nunca usa "forçar parada" e restaura Doze e bateria. Evidências em `docs/design/evidencias/2026-11-22/spike-notificacao-android/`.
- **APK release**: `app/android/app/build/outputs/apk/release/app-release.apk` do worktree `agent-a82585fe3c49777ee`. Pacote `dev.ritmo.notificationspike`, rótulo "Ritmo — spike de notificação", `arm64-v8a` + `x86_64`, 66,1 MB, SHA-256 `a4cf06e00ced9c678fc74e8841c95205c037cf1754173c96f91fc8015e71a99c`. `aapt2` confirma que não há `SCHEDULE_EXACT_ALARM`/`USE_EXACT_ALARM` e que `POST_NOTIFICATIONS` e `RECEIVE_BOOT_COMPLETED` estão presentes. O bundle Hermes contém a task da spike e não contém `expo-router` (entrada isolada). O build levou 3 tentativas: as duas primeiras caíram por falta de memória (worker daemon morto, load 60–140 de outras sessões); a terceira saiu incremental, com load 3.
- **Checks**: `pnpm typecheck && pnpm lint && pnpm test` verdes, sem aviso. Domínio: 344 aprovados e 1 pulado (a jornada opt-in). Componentes: 79/79. Uma execução anterior de componentes deu 11 timeouts de 5 s com load em torno de 70, vindo de outras sessões; ela foi refeita com load 4 e passou. API, `./gradlew check` (JDK 21): 179 testes, 7 falhas, todas em `WebSessionTests` com `HttpTimeoutException: request timed out`, durante um pico de load em torno de 70. `ModularityTests` e o método novo de `RuntimeTests` passaram. A mudança na API é só esse teste novo; a reexecução isolada de `WebSessionTests` não rodou: a memória disponível ficou abaixo de 3 GB, ocupada por outras sessões. Ela continua pendente antes do merge.

```
BLOQUEIO: REQ-HAB-008b, rodada da spike no emulador (issue 01)
Ambiguidade: a interop WSL→Windows está desligada nesta sessão (`cmd.exe` → "MZ...: not found"; `/proc/sys/fs/binfmt_misc/WSLInterop` não existe), sem `/dev/kvm` nem `emulator` no WSL. O agente não alcança o `adb.exe` nem o AVD `Pixel_9`.
Opções: (a) Pedro reativa a interop (`sudo sh -c 'echo ":WSLInterop:M::MZ::/init:PF" > /proc/sys/fs/binfmt_misc/register'` ou `wsl --shutdown` e reabrir), e o agente roda os 4 cenários com `-AutoTap` no emulador (cerca de 1 h); (b) seguir direto para a issue 02 no aparelho físico, que é quem decide a rota (Q109).
Recomendo: (b), porque o emulador só valida o protocolo e não reproduz a gestão de bateria do fabricante; o roteiro manual já está pronto.
```

Processos: nenhum emulador ou painel foi aberto, porque não havia interop. Os builds Gradle desta sessão terminaram por conta própria. Nenhum processo preexistente foi tocado.

25/11/2026 — A preparação da spike e o planejador foram integrados em `feat/fatia-08-notificacoes` (`6ed0ca3`). Pedro optou por usar o emulador nesta retomada e adiar a issue 02. O roteiro passou a preservar os parâmetros do deep link e o estado Doze enquanto aguarda a notificação. A rodada visível segue pendente pelo acesso ao AVD do Windows. A issue 04 pode avançar com a configuração Expo integrada, conforme a onda B do spec. [Resultado da retomada](../../../docs/analises/2026-11-22-spike-acao-rapida-android.md#8-retomada-de-25112026).
