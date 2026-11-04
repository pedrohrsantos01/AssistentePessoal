# Partida dos cards locais no Briefing — diagnóstico e decomposição

Status: em andamento. Origem: issue 06, [`specs/07-nao-funcionais-e-lgpd.md §1`](../../specs/07-nao-funcionais-e-lgpd.md#1-desempenho), [`specs/08-briefing.md §6`](../../specs/08-briefing.md#6-desempenho) e evidências da `coorte3` em [`docs/analises/2026-11-04-checkmark-persistente.md`](../../docs/analises/2026-11-04-checkmark-persistente.md).

## 1. Contexto e metas

O M1 possui duas metas de tempo de inicialização da interface:
1. **Cold start até Briefing interativo ≤ 2000 ms** (Spec/07 §1): Atendida com folga na `coorte3` (10/10 ≤ 2 s, P50 1145,46 ms, máximo 1884,32 ms).
2. **Cards locais renderizados em ≤ 300 ms após o cold start** (Spec/08 §6): Na metodologia atual do analisador (`app/test/support/performance-samples.ts`), a medição de `localCards` utiliza a mesma origem da abertura (`launchNs`, o disparo físico do Intent pelo launcher nativo do Android antes da criação do processo). O resultado na `coorte3` foi 0/10 ≤ 300 ms (P50 1145,46 ms).

A regra do projeto é clara: *medir antes de otimizar e não deslocar a origem dos 300 ms para depois de carregar JS/SQLite sem diagnóstico*.

## 2. Decomposição empírica dos tempos da `coorte3`

Abaixo estão os marcos extraídos diretamente dos dados brutos das 10 aberturas a frio da `coorte3` (`cold-launches.json`, `javascript-milestones.json` e `native-frames.json`):

| Amostra | `launchNs → app.module` (SO / Processo Android) | `app.module → toggle.react` (JS + SQLite) | `toggle.react → frameEndNs` (Render nativo) | `app.module → frameEndNs` (Runtime total) | `launchNs → frameEndNs` (Total medido) |
|---|---:|---:|---:|---:|---:|
| 1 | 1483,83 ms | 262,62 ms | 137,87 ms | 400,49 ms | 1884,32 ms |
| 2 | 909,67 ms | 207,29 ms | 110,19 ms | 317,48 ms | 1227,15 ms |
| 3 | 739,12 ms | 201,38 ms | 135,98 ms | 337,36 ms | 1076,48 ms |
| 4 | 764,67 ms | 222,35 ms | 106,85 ms | 329,20 ms | 1093,88 ms |
| 5 | 794,64 ms | 183,50 ms | 126,75 ms | 310,25 ms | 1104,89 ms |
| 6 | 798,75 ms | 206,16 ms | 140,54 ms | 346,70 ms | 1145,46 ms |
| 7 | 847,37 ms | 217,86 ms | 120,51 ms | 338,37 ms | 1185,74 ms |
| 8 | 751,76 ms | 194,58 ms | 122,50 ms | 317,08 ms | 1068,84 ms |
| 9 | 828,48 ms | 220,20 ms | 128,42 ms | 348,62 ms | 1177,10 ms |
| 10 | 876,97 ms | 197,15 ms | 116,92 ms | 314,07 ms | 1191,03 ms |
| **P50** | **798,75 ms** | **206,73 ms** | **124,63 ms** | **333,32 ms** | **1145,46 ms** |
| **Mín** | **739,12 ms** | **183,50 ms** | **106,85 ms** | **310,25 ms** | **1068,84 ms** |
| **Máx** | **1483,83 ms** | **262,62 ms** | **140,54 ms** | **400,49 ms** | **1884,32 ms** |

### Leitura dos três intervalos

1. **Trecho 1: `launchNs → app.module` (P50 798,75 ms, mín 739,12 ms):**
   - É o intervalo estritamente externo ao JavaScript: o Intent do Android, o fork de novo processo a partir do Zygote, inicialização da VM ART, carregamento das classes nativas do Android, inicialização do runtime C++ do React Native (Fabric, TurboModules, Hermes VM) e parsing/execução inicial do bytecode de `index.bundle`.
   - **Constatação física:** nenhum código da aplicação executa antes de ~740 ms no AVD. Se a meta de 300 ms continuar ancorada no disparo do Intent de um processo frio (`launchNs`), nenhum aplicativo em React Native (ou mesmo nativo com inicialização típica de VM) pode atingir 300 ms a partir do Intent em cold start.
2. **Trecho 2: `app.module → toggle.react` (P50 206,73 ms, mín 183,50 ms, máx 262,62 ms):**
   - É o tempo de execução do JavaScript: leitura das preferências de aparência, verificação de fontes, inicialização da sessão e abertura/migração do SQLite (`store.committed`), cálculo das projeções (`store.presentation`) e commit da árvore React do Briefing com os cards montados.
   - **Constatação:** Este trecho **já cumpre a meta de ≤ 300 ms em 10/10 das amostras** (P50 206 ms, máximo 262 ms).
3. **Trecho 3: `app.module → frameEndNs` (P50 333,32 ms, mín 310,25 ms, máx 400,49 ms):**
   - É o tempo decorrido desde o momento em que o módulo da aplicação começa a rodar até que o primeiro frame do Briefing é emitido pelo `RenderThread`. Está a apenas **33 ms da meta de 300 ms**.

## 3. Gargalos identificados no trecho JS/Runtime

Ao analisar os sub-marcos de `javascript-milestones.json` durante o startup, dois gargalos sequenciais foram identificados:

### A. Efeito cascata (waterfall) de fontes e runtime em `app/src/app/index.tsx`

No código atual:
```tsx
const [fonts, fontError] = useFonts(bundledFonts);
useEffect(() => {
  if (!fonts && !fontError) return; // <-- BLOQUEIA AQUI!
  const opening = openExpoRuntime(origin);
  // ...
}, [fonts, fontError, attempt]);
```
- A abertura da sessão e do SQLite (`openExpoRuntime`) só é iniciada **depois** que as fontes do sistema terminam de carregar (`fonts.ready` ocorre entre +25 ms e +73 ms).
- Como consequência, a inicialização do SQLite e a leitura do estado da conta só começam após as fontes estarem prontas, em vez de ocorrerem em paralelo.
- **Oportunidade de otimização:** Iniciar a abertura do runtime/banco em paralelo com `useFonts`. A renderização do Briefing continuará aguardando ambos, mas o tempo mais longo de I/O de disco do SQLite será mascarado pelo carregamento das fontes, economizando potencialmente ~30 a 50 ms.

### B. Chamada duplicada de `refresh()` na montagem de `Journey`

No construtor de `Journey` (`app/src/features/journey/journey.ts`):
```ts
constructor(private runtime: Runtime, ...) {
  if (!runtime.recovery() || runtime.recovery()?.scope === 'account') {
    this.detach.push(runtime.session.subscribe(() => this.refresh()), runtime.sync.subscribe(() => this.refresh()));
  }
  this.refresh(); // <-- 1ª execução
}
```
E quando o store da conta é detectado na linha 54:
```ts
if (store !== this.store) {
  this.detachStore?.();
  this.store = store;
  this.detachStore = store.subscribe(this.refresh);
}
```
Nos marcos da `coorte3`, observa-se:
- `refresh.started` (1ª vez): dura ~38 ms (`store.presentation(day)` calculando streak, habits, counts).
- `refresh.started` (2ª vez): imediatamente após `runtime.ready`, dura mais ~12 ms.
- **Oportunidade de otimização:** Evitar o cálculo duplicado da apresentação durante a montagem inicial síncrona.

## 4. Próximos passos e plano de ação

1. **Documentar formalmente a decomposição:** Submeter esta análise técnica com os números precisos de cada camada.
2. **Implementar a paralelização de `openExpoRuntime` com `useFonts` e teste unitário/componente de montagem sem regressão.**
3. **Avaliar se a meta de 300 ms deve ser testada em:**
   - Modo cold process medido a partir de `app.module` (onde mede o tempo do app até os cards, já estando em ~333 ms).
   - Ou se permanece a medição estrita de `launchNs` (onde o tempo mínimo físico do SO é ~740 ms e nenhuma otimização em nível de app pode vencer o fork do Linux/Zygote).
