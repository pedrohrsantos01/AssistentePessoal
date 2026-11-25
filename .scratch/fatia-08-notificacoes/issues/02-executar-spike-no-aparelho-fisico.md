# 02 — Executar a spike no aparelho Android físico e escolher a rota

Status: ready-for-human
Blocked by: .scratch/fatia-08-notificacoes/issues/01-spike-acao-rapida-android.md

## Problema e resultado

Q109 exige o aparelho físico em build release. Pedro instala o build da issue 01, executa o roteiro e registra os resultados; o agente consolida no relatório e marca a rota da issue 06.

## Escopo

- Pedro instala o APK release da variante da spike no aparelho físico (conta sintética, G3/G95).
- Executa cada cenário do protocolo Q246 e registra contagens e atrasos (Q247) no roteiro da issue 01.
- O agente lê os resultados (via `adb`, se o aparelho estiver conectado, ou pelo registro de Pedro), completa o relatório e atualiza a issue 06 com a rota.

## Aceite

- Relatório da spike com a seção "aparelho físico" preenchida: modelo, versão do Android, cenários, contagens, atrasos.
- Rota decidida pelo limiar de Q246 (40/40, sem duplicata): **segundo plano** (aprovada) ou **fallback** de Q109 (reprovada). Nenhuma promessa de "sem abrir o app" na UI sem aprovação.
- spec/02 REQ-HAB-008b e PRD Q6 anotados com o resultado e a data.

## Arquivos prováveis

`docs/analises/*-spike-acao-rapida-android.md`, `specs/02-habitos.md`, `PRD.md`, `.scratch/fatia-08-notificacoes/issues/06-acao-rapida-pela-notificacao.md`.

## Comments

Execução humana: só Pedro tem o aparelho físico.

21/11/2026: protocolo fixado por Q246/Q247 (rodada 16 de `lacunas.md`). Continua `ready-for-human`.

25/11/2026: Pedro adiou esta execução. A rodada atual usa somente o emulador previsto na issue 01. Esta issue continua aberta para a decisão da rota em aparelho físico.

## Roteiro (preparado pela issue 01, 22/11/2026)

Protocolo, critérios e limites: [relatório da spike](../../../docs/analises/2026-11-22-spike-acao-rapida-android.md) §5. Tempo estimado: cerca de 1 h 15 (4 cenários de cerca de 15 min, mais o reinício).

**Antes de começar**

1. Use o aparelho Android físico com a depuração USB ligada, conectado por USB ao Windows. Confira no PowerShell: `& "$env:ANDROID_HOME\platform-tools\adb.exe" devices`. Anote o serial; ele aparece abaixo como `<SERIAL>`.
2. O APK é `app/android/app/build/outputs/apk/release/app-release.apk` do worktree da issue 01: `\\wsl$\<distro>\home\pedro\workspace\assistente-pessoal\.claude\worktrees\agent-a82585fe3c49777ee\app\android\app\build\outputs\apk\release\app-release.apk`. Confira o SHA-256 registrado em `## Resultado` da issue 01. O pacote é `dev.ritmo.notificationspike` e usa uma conta sintética offline: não precisa de servidor, login ou dados reais, e não toca no `dev.ritmo.app`.
3. Instale e conceda a permissão de notificação: `.\scripts\verify-notification-spike.ps1 -Serial <SERIAL> -Scenario background -Install -Apk <caminho do APK>` (o primeiro cenário já instala). Rode o script da raiz do repositório com `$env:ANDROID_HOME` configurado. Se o Android mostrar o pedido de permissão, toque em Permitir.
4. Mantenha o aparelho com o perfil de bateria que você usa no dia a dia. Não ligue "sem restrições" para o app, a menos que queira medir também essa condição, e então registre isso.

**Cada cenário** roda com `.\scripts\verify-notification-spike.ps1 -Serial <SERIAL> -Scenario <cenário>`, sem `-AutoTap`. O script agenda 10 lembretes ("Spike <cenário> … 01" a "… 10"), o primeiro em cerca de 2 min e os seguintes a cada 1 min, e põe o aparelho no estado do cenário.

- Em cada lembrete que chegar, toque **só** no botão "Marcar como feito". Não toque no corpo da notificação e não abra o app. Se um lembrete não chegar, ou se o botão não sumir depois do toque, anote o número e o horário.
- `background`: o script vai para a Home. Só toque nos lembretes.
- `recents`: o script tenta remover o app dos recentes. Se aparecer o aviso "Processo ainda vivo", abra os recentes e deslize o cartão do app para cima. Nunca use "Forçar parada".
- `reboot`: o script reinicia o aparelho e espera o boot. Desbloqueie e aguarde os lembretes.
- `doze`: o script liga a economia de bateria, simula o aparelho fora da carga, apaga a tela e força o Doze. Deixe o aparelho parado com a tela apagada. Quando um lembrete acender a tela (ou ao conferir), toque no botão e apague a tela de novo. O script restaura bateria e Doze ao final, inclusive em falha.

Ao final, o script abre o relatório e grava `docs/design/evidencias/2026-11-22/spike-notificacao-android/<cenário>-<run>.json` e o logcat. A linha "Resultado: x/10 registrados, d duplicatas, atraso mediana m s, p95 p s" resume o cenário.

**Registro** (preencha ou deixe os JSON no diretório de evidências; o agente consolida no relatório):

| Campo | Valor |
|---|---|
| Modelo / versão do Android / fabricante | |
| Perfil de bateria do app | |
| background: registrados / duplicatas / mediana / p95 | |
| recents: registrados / duplicatas / mediana / p95 | |
| reboot: registrados / duplicatas / mediana / p95 | |
| doze: registrados / duplicatas / mediana / p95 | |
| Lembretes que não chegaram ou botões que não responderam | |

**Decisão (Q246)**: os 4 cenários com 10/10 e 0 duplicata dão a rota **segundo plano**. Qualquer falha dá o **fallback Q109** (a ação abre o app e registra na abertura). O atraso é só registrado (Q247).

**Limpeza**: `adb -s <SERIAL> uninstall dev.ritmo.notificationspike` remove a variante e os dados sintéticos.
