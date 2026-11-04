# Próximo recorte — experimento do checkmark persistente

Status: in-progress. Origem: issue06, spec/07 §1 e [perfil da apresentação](../../docs/analises/2026-10-21-apresentacao-do-cumprimento-m1.md).

A coorte diagnostico2 mantém o APK leve 9c6bdca5, acrescentando trace nativo: vinte interações, p50/p95/máximo 130,9812/219,4891/411,7630 ms, nenhuma ≤100 ms. No pico 10/1, React→frame tomou 309,3733 ms: residência JS/UI/render de 2,6748/34,2683/268,4081 ms. A seção glGenTextures encode ocupou 195,1819 ms de parede no RenderThread; a UI passou 257,9369 ms em postAndWait. Isso não identifica GPU, CPU útil ou interferência do host.

Cada uma das dez marcações criou um RCTImageView; os dez desfazimentos não o criaram. HabitRow monta condicionalmente o PNG checkIcon. Essa correlação permite escolher um experimento, sem provar que a imagem explica o pico do encoder.

Uma única intervenção candidata: conservar a instância Image do checkmark, com o mesmo bitmap/tamanho/alinhamento, alternando o tint entre onAccent e o token transparente. O estado aberto deve continuar visualmente vazio. Não substituir o asset por texto, redesenhar o símbolo, antecipar o checked ou alterar persistência/XP. Testar antes a identidade da imagem nos ciclos aberto→feito→aberto e manter a regressão de falha do SQLite.

Preservar o APK baseline e seu hash antes de reconstruir. Comparar com observação equivalente (-Performance -Presentation -PerformanceMode lightweight), mesma configuração de conta/aparelho e critérios: dez processos frios, vinte alterações offline, gesto/frame v4, trace integral sem perdas, clocks e threads validados, todas as amostras válidas. Medir também abertura/cards: não esconder trabalho deslocando a origem nem dispensar as metas 2 s/300 ms. A referência atual de abertura é 10/10≤2 s; cards 0/10≤300 ms. Não comparar causalmente com a confirmação sem trace de 20/10.

Conferir pelos marcadores se as novas montagens de RCTImageView saem do caminho do gesto. Se a alteração não trouxer benefício sustentado ou degradar as demais garantias, revertê-la e preservar o resultado negativo. Não repetir uma coorte válida para escolher números melhores. Limitar este recorte a esse experimento; outras hipóteses exigem novo recorte.

Checks completos app/API, comparação visual dos dois estados com o mesmo asset e ensaio visível com fechamento dos recursos próprios. Reinício e cliente HTTP/SQLite independente devem confirmar um hábito/10 XP sem duplicação. Metas de desempenho, aparelhos físicos/iPhone e aceite integral do M1 permanecem abertos até suas provas.

## Progresso — 03/11/2026

Concluída: não — implementação candidata e testes locais concluídos; ensaio nativo no emulador Android e check Java 21 pendentes.

- TDD Red→Green executado em `app/test/components/performance.test.tsx` e `app/src/features/journey/screens.tsx` (`HabitRow`): a instância de `Image` (`checkIcon`, `width: t.space.large`, `height: t.space.large`) permanece montada no estado aberto (`tintColor: t.bg.transparent`), preserva a mesma instância durante falha de escrita SQLite (`fail_perf`) e alterna `tintColor` no ciclo `open → done → open` (`t.bg.transparent → t.text.onAccent → t.bg.transparent`).
- Verificações executadas neste ambiente Linux/WSL2:
  - `app`: `pnpm typecheck`, `pnpm lint`, `pnpm test:domain` (212 aprovados, 1 opt-in ignorado, 0 falhas) e `pnpm test:components` (6 suítes, 51 aprovados, 0 falhas) — total 264 testes em `app`.
  - `web`: `pnpm typecheck`, `pnpm lint` e `pnpm test` (30 aprovados, 0 falhas).
  - `scripts`: `python3 -m unittest discover -s scripts -p "test_*.py"` (14 aprovados, 0 falhas).
- (Histórico de 03/11, superado pelo progresso de 04/11 abaixo.) Limites explícitos: neste ambiente WSL2 há apenas OpenJDK 17 em `/usr/lib/jvm` (a `api` e o build Android exigem Java 21) e o Android SDK/emulador (`Ritmo_ReadOnly`) não estão montados no ambiente Linux isolado. O APK baseline `9c6bdca5` permanece intacto; a reconstrução do APK (`scripts/build-android-readonly.ps1`), a coorte Perfetto equivalente (`scripts/verify-android-accessibility.ps1 -Performance -Presentation -PerformanceMode lightweight`) e `./gradlew check` continuam obrigatórios antes de decidir se a alteração permanece ou é revertida.

## Progresso — 04/11/2026

Concluída: experimento sim — coorte nativa válida, decisão "manter" e auditoria de recursos aprovadas. Ressalva aberta: o check completo da API ainda não passou numa única execução (ver último item).

- APK candidato lightweight `7d08754f…` (bundle `d1020385…`); baseline `9c6bdca5…`, APK normal `d9c8fd34…` e instalação journeytest preservados. Evidências: `docs/design/evidencias/2026-11-04/checkmark-persistente/` (trace bruto fora do Git: `.scratch/runtime/checkmark-persistente/traces/coorte3.pftrace`, SHA256 `937b17ae…f392`, 145627788 bytes).
- Tentativas preservadas, sem amostras: `coorte1` — o subprocesso do lançador não encontrou `node` (PATH do Windows não herdado a partir do WSL); `coorte2` — app saiu do primeiro plano ao preencher "Nome do hábito", antes do trace e das medições (0 frames). Nenhuma das duas mediu tempos; `coorte3` é a primeira coorte com medição, não uma escolha entre resultados.
- `coorte3` (mesmo método de diagnostico2: dez processos frios, vinte alterações offline, gesto/frame v4, Perfetto integral sem perdas, analisador e `--verify-exports` aprovados, replay TS aprovado, reinício e cliente HTTP/SQLite independente com um hábito/10 XP):

| Medida | diagnostico2 (baseline) | coorte3 (checkmark persistente) |
|---|---:|---:|
| Feedback P50 / P95 / máx | 130,98 / 219,49 / 411,76 ms | 78,01 / 100,96 / 104,08 ms |
| Feedback ≤100 ms | 0/20 | 18/20 |
| React→frame (UI, parede) P50 / P95 / máx | 36,18 / 56,16 / 309,37 ms | 21,57 / 31,54 / 33,30 ms |
| Gestos com `createViewUnsafe(RCTImageView)` | 10/20 | 0/20 |
| Gestos com `glGenTextures encode` | presente no pico | 0/20 |
| Abertura interativa | 10/10 ≤2 s (P50 1685,89 ms) | 10/10 ≤2 s (P50 1145,46 ms) |
| Cards locais | 0/10 ≤300 ms | 0/10 ≤300 ms |

- Decisão: manter a alteração. As montagens de RCTImageView saíram do caminho do gesto e a distribuição de feedback melhorou sem degradar abertura/cards. Ressalva: duas coortes em dias diferentes no mesmo AVD; a melhora é consistente com a hipótese, mas a meta de feedback continua aberta (2/20 acima de 100 ms: 8/2 com 100,9553 ms e 9/1 com 104,0781 ms), assim como cards ≤300 ms.
- Comparação visual: aberto mostra o quadro vazio e feito mostra o check no mesmo asset (`coorte3/02-cold-1.png`, `coorte3/03-toggle-1-1.png`).
- Checks: app (tipos, lint, 264 testes), 14 testes dos analisadores e replay TS aprovados. API: o `check --rerun-tasks` completo no Windows teve 113 casos, 1 falha (`PrimaryTelemetryTests`: timeouts do probe SSH/`systemctl` dentro do container privilegiado), 11 opt-in ignorados; log preservado em `.scratch/runtime/checkmark-persistente/api-check-first.txt`. A mesma suíte tinha passado isolada mais cedo no mesmo dia; a alteração deste recorte não toca API/ops.
- Repetição isolada de `PrimaryTelemetryTests` com `--rerun-tasks`: aprovada em 1 min 23 s (`primary-rerun.txt`). Isso não substitui um check completo aprovado numa só execução; a instabilidade fica registrada sem atribuir causa ao host.
- Auditoria de recursos (`preservation.json`): `passed=true` — servidor ADB, 16 containers preexistentes, metadados selecionados dos AVDs pessoais, APKs normal/baseline/candidato, configuração nativa normal, configurações do aparelho e instalação journeytest preservados; pacote temporário e emulador próprio encerrados.
- Ambiente desta execução: emulador, Gradle e driver no Windows (`C:\workspace\…`, cópia com o mesmo HEAD `bc7c538` mais as fontes deste recorte), Docker do WSL via `tcp://127.0.0.1:2375`. Um `docker.exe` temporário em `%LOCALAPPDATA%\Temp\ritmo-docker-shim` encaminha para o CLI do WSL; PATH/JAVA_HOME/ANDROID_HOME/DOCKER_HOST passados por `WSLENV`. Nada disso entrou no repositório.
