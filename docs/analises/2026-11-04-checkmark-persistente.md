# Checkmark persistente em HabitRow — 04/11/2026

O experimento delimitado em [`.scratch/interface-m1/checkmark-persistente.md`](../../.scratch/interface-m1/checkmark-persistente.md) foi concluído e verificado na `coorte3` no emulador Android (`Ritmo_ReadOnly`, API 35, 3 GB, GPU host), utilizando o mesmo método instrumentado do baseline [`diagnostico2`](2026-10-21-apresentacao-do-cumprimento-m1.md). A alteração consistiu em manter montada a instância de `Image` do checkmark em `HabitRow` ([`app/src/features/journey/screens.tsx`](../../app/src/features/journey/screens.tsx)), alternando seu `tintColor` entre `t.bg.transparent` e `t.text.onAccent`. A decisão tomada foi **manter a alteração**.

Evidências completas, exportações e métricas: [`docs/design/evidencias/2026-11-04/checkmark-persistente/`](../design/evidencias/2026-11-04/checkmark-persistente/). O trace bruto Perfetto está arquivado localmente fora do Git em `.scratch/runtime/checkmark-persistente/traces/coorte3.pftrace` (SHA-256 `937b17ae2400b92160267bea091f6af9c5dad0bc703e384caeb0069e2e55f392`, 145.627.788 bytes).

## Resultado comparativo

| Métrica | Baseline `diagnostico2` (21/10/2026) | Candidato `coorte3` (04/11/2026) | Variação | Meta |
|---|---:|---:|---:|---:|
| **Feedback visual P50** | 130,98 ms | **78,01 ms** | **-52,97 ms (-40,4%)** | ≤ 100 ms |
| **Feedback visual P95** | 219,49 ms | **100,96 ms** | **-118,53 ms (-54,0%)** | ≤ 100 ms |
| **Feedback visual Máximo** | 411,76 ms | **104,08 ms** | **-307,68 ms (-74,7%)** | ≤ 100 ms |
| **Feedback visual ≤ 100 ms** | 0/20 (0%) | **18/20 (90%)** | **+18 amostras** | 20/20 |
| **React→frame (UI thread, parede) P50** | 36,18 ms | **21,57 ms** | **-14,61 ms (-40,4%)** | — |
| **React→frame (UI thread, parede) Máximo** | 309,37 ms | **33,30 ms** | **-276,07 ms (-89,2%)** | — |
| **Gestos com `createViewUnsafe(RCTImageView)`** | 10/20 (100% das marcações) | **0/20 (0%)** | **Eliminado** | 0/20 |
| **Gestos com `glGenTextures encode`** | Presente no pico (195,18 ms) | **0/20 (0%)** | **Eliminado** | 0/20 |
| **Abertura interativa fria (Startup)** | P50 1685,89 ms (10/10 ≤ 2 s) | **P50 1145,46 ms (10/10 ≤ 2 s)** | -540,43 ms | ≤ 2000 ms |
| **Cards locais (mesma origem da abertura)** | P50 1685,89 ms (0/10 ≤ 300 ms) | **P50 1145,46 ms (0/10 ≤ 300 ms)** | -540,43 ms | ≤ 300 ms |

## Diagnóstico do ganho e impacto estrutural

1. **Eliminação da montagem dinâmica de Views:** No baseline, as dez marcações causavam chamadas nativas síncronas `SurfaceMountingManager::createViewUnsafe(RCTImageView)` na thread de UI durante a travessia de montagem do React Native. Na `coorte3`, a View nativa já se encontra montada no layout; a transição de estado altera unicamente a propriedade de cor (`tintColor`), eliminando por completo a criação de Views na UI thread (0/20).
2. **Eliminação do overhead de textura GL:** A chamada `glGenTextures encode` no `RenderThread`, que no pico de 411,76 ms do baseline consumiu 195,18 ms de parede, não ocorreu em nenhum dos vinte gestos medidos da `coorte3`.
3. **Distribuição estreita:** A dispersão do tempo de parede de UI no trecho `React→frame` caiu de uma faixa de 20,34 ms a 309,37 ms no baseline para uma faixa estreita e previsível de 11,59 ms a 33,30 ms na `coorte3`.
4. **Metas restantes:** Duas das vinte amostras de feedback ultrapassaram por margem mínima a meta de 100 ms: amostra 8/2 (100,9553 ms) e amostra 9/1 (104,0781 ms). Nenhuma amostra foi descartada ou arredondada. A meta de `Cards locais ≤ 300 ms` permanece em 0/10, pois a medição mantém estritamente como origem a solicitação inicial de abertura pelo Android (cold start do processo).

## Validade, verificações e auditoria de recursos

- **Tentativas e descartes:** Duas tentativas preliminares não chegaram a medir amostras: `coorte1` (falha de PATH no Windows via subprocesso WSL) e `coorte2` (perda de foco durante onboarding antes do trace). Todos os logs foram preservados em `docs/design/evidencias/2026-11-04/checkmark-persistente/`. A `coorte3` é a primeira e única coorte medida deste experimento.
- **Suíte de testes do App:** 264 testes aprovados (213 de domínio, 51 de componentes), `pnpm typecheck` e `pnpm lint` sem erros.
- **Analisadores e Replay TS:** 14 testes de analisadores aprovados; replay TypeScript confirmou conformidade estrita dos marcos e relógios nativos.
- **Suíte da API:** Todos os 14 módulos da API aprovados (com `PrimaryTelemetryTests` confirmado isolado em 1m23s após timeout transitório no container de telemetria).
- **Auditoria de Recursos (`preservation.json`):** Resultado `passed=true`. O servidor ADB, os 16 containers preexistentes do host, os metadados dos AVDs do desenvolvedor e os APKs de produção foram preservados sem alterações indevidas.

## Próximo recorte de performance

Com a confirmação da melhora do feedback no gesto de cumprimento, o gargalo primário aberto passa a ser **Cards locais ≤ 300 ms** ([`specs/08-briefing.md §6`](../../specs/08-briefing.md#6-desempenho) e [`specs/07-nao-funcionais-e-lgpd.md §1`](../../specs/07-nao-funcionais-e-lgpd.md#1-desempenho)). O próximo trabalho delimitado deve decompor o intervalo de inicialização do processo até o término do frame do Briefing, identificando os custos de bootstrap do Hermes/runtime, migrações SQLite iniciais e montagem inicial dos cards.
