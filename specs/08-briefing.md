# spec/08 — Briefing (tela inicial)

**Prioridade:** P0 na Fase 1, em versão reduzida. É a home do app e a superfície onde todos os módulos futuros aparecem.

**Decisões de 15/11/2026:** Q146–Q148 (G66–G68 do [inventário de lacunas](../.scratch/fase1-fatias/lacunas.md)), Q126 (card de retorno), Q137 (banner de fuso), Q167 (card de consentimento de analytics) e Q116 (silêncio noturno) estão incorporadas abaixo. Campos de `users` em `specs/00-modelo-de-dados.md`.

---

## 1. O que é

A primeira tela ao abrir o app, e a **única** tela de uso diário. Responde, em uma rolagem, à pergunta: **"o que eu preciso saber agora?"**

**REQ-BRF-000 — O Briefing absorve a antiga "tela Hoje".** Não existe tela Hoje separada. Hábitos e tarefas do dia são cards **dentro** do Briefing, marcáveis ali mesmo. As telas dedicadas de hábitos e tarefas existem para **gestão** (criar, editar, arquivar, ver histórico), não para o uso diário. Qualquer spec que ainda mencione "tela Hoje" refere-se ao Briefing.

Ela não é uma lista de tarefas com enfeites. É uma pilha de **cards independentes**, cada um pertencente a um módulo, ordenados por relevância do momento.

**Regra de ouro:** o Briefing sempre entrega algo antes de pedir algo. Se não houver nada a mostrar, ele mostra o resumo do dia anterior ou uma conquista recente — nunca uma tela que só cobra.

## 2. Arquitetura de cards

**REQ-BRF-001** — O Briefing é um **registro de providers**. Cada módulo registra um `BriefingCardProvider`:

```ts
type BriefingCardProvider = {
  id: string;                 // 'habits.today', 'sports.next_match'
  module: ModuleId;
  priority: (ctx: BriefingContext) => number | null;  // null = não exibir agora
  load?: (ctx: BriefingContext) => Promise<CardData>;
  render: (data: CardData) => ReactNode;
};
```

O Briefing **não conhece nenhum módulo**. Adicionar Notícias ou Esportes na Fase 2 é registrar um provider, não reescrever a home. Esta é a razão de a tela existir desde a Fase 1 mesmo com só três cards.

**REQ-BRF-002** — Um card que falha ao carregar **não derruba a tela**: ele some ou mostra estado de erro contido. Error boundary por card, obrigatório.

**REQ-BRF-003** — Cards carregam de forma independente e progressiva. A tela nunca espera o mais lento. Cards locais (hábitos, tarefas) aparecem instantaneamente; cards de rede (notícias, jogos) chegam depois com skeleton.

No M1, a sessão já entrega a projeção local confirmada. Esses providers renderizam o contexto diretamente, sem loader assíncrono que substitua controles por carregamento a cada atualização. Providers que precisam carregar dados conservam o loader opcional e o isolamento próprio de falha. A atualização de um cumprimento preserva a identidade do controle e o foco acessível; não expõe sucesso antes da gravação local.

**REQ-BRF-004** — O usuário pode ocultar e reordenar cards nas configurações. Ordem manual vence a automática.

Q146 (15/11/2026): a ordem e a ocultação são **por conta**, em `users.briefing_layout` — lista ordenada de `{card, hidden}` sincronizada por LWW do campo. Um card novo (de um módulo que chega depois) entra no fim da parte visível.

Q361 (19/12/2026, G281): sem ajuste, a ordem é a automática (`briefing_layout` nulo). Depois que a pessoa reordena, a ordem dela fica fixa e a prioridade só decide se o card aparece. Há "Voltar à ordem automática", que grava nulo. A saudação e os avisos (banner de fuso, reconexão da Agenda, "Bom te ver de volta", proteção de ofensiva, desfazer recaída, notificação negada) ficam sempre no topo, fora da configuração. São configuráveis `agenda.today`, `habits.today`, `tasks.today`, `day.closing` e `day.off`. Ids desconhecidos são ignorados, e o primeiro registro de um card repetido vale. Contrato: `BriefingLayout` (1–32 itens de `{card, hidden}`; `card` no formato `modulo.nome`); V33 em spec/00.

## 3. Cards da Fase 1

**Recorte aprovado para o primeiro marco (R6-Q27):** saudação, hábitos binários diários acionáveis e XP básico. Ofensivas, níveis, proteções, conquistas, Agenda, tarefas e fechamento do dia chegam nos incrementos correspondentes da Fase 1; não exibir controles de capacidades indisponíveis. O estado vazio oferece uma ação útil de criação de hábito.

**Direção visual consolidada em 09/10/2026:** Pedro entregou o protótipo; [spec/11](11-design-system.md) define a referência e correções de acessibilidade. O [recorte 01](../docs/analises/2026-10-09-interface-primeira-jornada.md) implementa saudação, data/dia lógico, hábitos e XP com providers locais independentes, vazio útil e subscrições da projeção real. Os [recortes M1](../.scratch/interface-m1/spec.md) seguintes e o aceite integral nos aparelhos permanecem pendentes.

A tabela abaixo descreve o Briefing da Fase 1 completa.

| Card | Prioridade | Conteúdo |
|---|---|---|
| **Saudação e data** | sempre no topo | nome, data por extenso, ofensiva global. Q371 (29/12/2026), na tela nova: só a data, sem o nome |
| **Agenda de hoje** | alta se houver evento hoje | até 4 eventos (Q370, 29/12/2026, na tela nova: até 3, ou 2 e "Mais N"); próximo evento em <1h ganha destaque (spec/12 §4). Aplicado na Agenda issue 04 (16/12/2026): prioridade 100, oculto sem evento hoje; dia inteiro numa linha fora do limite (Q338). Na issue 05, com o acesso revogado no Google o card sai e o aviso `agenda.reconnect` (prioridade 100) oferece "Reconectar" (REQ-AGD-005) |
| **Hábitos de hoje** | alta se houver hábito devido não cumprido | lista marcável direto no card, sem navegar |
| **Tarefas de hoje** | alta se houver atrasada ou vencendo hoje; baixa quando nada vence (Q205 (15/11/2026)) | até 5 itens, concluíveis direto no card. Q205 (15/11/2026): sempre presente, com o campo de criação rápida, mesmo sem tarefas devidas (REQ-TAR-001) |
| **Fechamento do dia** | após as 21:00 civis do perfil, só se tudo devido foi cumprido (REQ-BRF-005b) | resumo do dia, XP ganho |
| **Bom te ver de volta** | ao abrir após ≥ 7 dias lógicos sem registro explícito na conta, derivado dos dados sincronizados, sem campo novo (Q126, Q180 (15/11/2026)) | boas-vindas acolhedoras e o que continua lá; **sem** contagem de dias perdidos (REQ-GAM-019) |
| **Banner de fuso** | ao voltar ao foreground com fuso do aparelho diferente do perfil (Q137) | ações "Atualizar" e "Manter" (REQ-HAB-011) |
| **Consentimento de analytics** | a partir do 2º dia lógico distinto com o app aberto, enquanto não respondido; "Agora não" o traz de volta uma única vez após 30 dias, depois só em Ajustes (Q167, Q188 (15/11/2026)) | pedido de opt-in do PostHog, não bloqueante; o controle permanente fica em Ajustes |

**REQ-BRF-005** — Hábito e tarefa são acionáveis **dentro do card**. Se o usuário precisa navegar para marcar, o Briefing falhou.

**REQ-BRF-005a — Viradas independentes.** Aceito em R4-Q18: o card de tarefas usa a data civil no fuso do perfil e atualiza seus grupos à meia-noite; hábitos e XP usam o dia lógico configurado. À 00h30, uma tarefa de ontem já pode estar atrasada enquanto o hábito ainda pertence ao dia lógico anterior. Os cards devem respeitar o calendário do próprio domínio, sem aplicar a virada das 04h a todos os dados.

**REQ-BRF-005b — Fechamento do dia.** Q147 (15/11/2026): regra literal — o card aparece após as **21:00 civis no fuso do perfil**, e **somente** se tudo o que era devido no dia foi cumprido. Dia incompleto não mostra o card. O card some na virada do dia lógico. Q362 (19/12/2026, G282): "tudo o que era devido" segue a regra do Dia perfeito para hábitos (spec/04: sem `times_per_week`, negativo só com `resisted`, quantitativo com a meta, folgas de agenda fora) e inclui as tarefas com prazo nesse dia; atrasadas de dias anteriores não bloqueiam. As 21:00 contam no dia civil do dia lógico corrente, então o card continua após a meia-noite até a virada. Dia sem nada devido (nenhum hábito devido, nenhuma tarefa aberta com prazo hoje ou atrasada, nenhum evento hoje) mostra o card de folga (`day.off`) no lugar do aviso de "nenhum hábito devido".

**REQ-BRF-005c — Retorno, fuso e consentimento.**
- Q126: o card "Bom te ver de volta" substitui qualquer tela de retorno; não mostra quantos dias o usuário ficou fora
- No recorte de retorno, a regra conta os sete dias lógicos completos entre o último registro explícito comprovado e o dia corrente. A partir da virada seguinte, o card aparece se também não houver registro confirmado no dia corrente. A avaliação usa a cópia local do histórico confirmado, inclusive offline. Uma conta sem registros anteriores segue com o estado inicial do Briefing.
- Q137: "Manter" silencia o banner de fuso até uma nova mudança de fuso do aparelho; a troca afeta só registros futuros. A marca é por instalação e guarda o fuso recusado; o banner volta quando o aparelho mudar para outro fuso (Q179, 15/11/2026). Q327–Q330 (16/12/2026): a marca é apagada quando o aparelho volta ao fuso do perfil; o fuso do aparelho é lido ao abrir o app e ao voltar do segundo plano; o banner fica acima dos outros cards até ser respondido, e o aviso depois de "Atualizar" lembra o registro retroativo do dia anterior (REQ-HAB-011)
- Q167: o card de consentimento de analytics não aparece no primeiro dia e não impede o uso dos demais cards; revogar em Ajustes apaga a pessoa no PostHog (spec/07)

## 4. Cards da Fase 2 (planejados, não implementar agora)

| Card | Módulo | Gatilho |
|---|---|---|
| Manchetes do dia | Notícias | sempre, com 3 a 5 itens |
| Mediação de agenda | Agenda + IA | choque de horário, deslocamento inviável, dia sobrecarregado (spec/12 §9) |
| Jogo hoje | Esportes | dia de jogo de time favorito |
| Ao vivo | Esportes | partida em andamento — sobe para o topo |
| Resultado | Esportes | até 12h após o fim da partida |
| Treino de hoje | Treinos | dia previsto na rotina |
| Resumo financeiro | Finanças | segundas e dia 1º |

## 5. Entrega proativa

**REQ-BRF-006 — Notificação de briefing matinal.** Uma notificação local por dia, em horário escolhido pelo usuário (padrão 07:00), abrindo direto no Briefing. Texto = a manchete do card de maior prioridade, não uma mensagem genérica.

Q148 (15/11/2026):
- O horário fica em `users.briefing_time` (padrão 07:00), sincronizado
- Ligado por padrão quando a permissão de notificação já existe; desligável
- O texto é pré-calculado no aparelho com a prioridade evento > tarefas > hábitos, e recalculado a cada abertura do app e a cada sync
- Q363 (19/12/2026, G283): agenda só a próxima ocorrência do horário, em uma vaga reservada do teto de 64 notificações, reagendada a cada abertura, sync ou mudança local; canal privado na tela de bloqueio (padrão G264); o toque abre o Briefing
- Q364 (19/12/2026, G284): dia sem evento, tarefa ou hábito devido não gera notificação matinal

Implementação no app (20/12/2026, [fatia](../.scratch/briefing-completo/spec.md)): o teto fica em 40 hábitos + 23 tarefas + 1 briefing, e a vaga volta às tarefas só quando não há briefing a agendar. Um briefing já entregue guarda a data, então trocar o horário no mesmo dia leva o próximo para o dia seguinte. A manchete de evento usa o próximo evento com horário a partir do aviso ou, sem ele, um evento de dia inteiro. Perfil guardado antes da V33 usa 07:00. O fechamento exige ao menos um item devido; sem item devido, vale a folga.

**REQ-BRF-007** — Desligável em um toque. Nunca mais de uma por dia. Q116 (15/11/2026): o silêncio noturno (REQ-GAM-021) vale só para lembretes de gamificação e **não** se aplica ao briefing matinal.

## 6. Desempenho

- Cards locais renderizados em ≤ 300 ms após o cold start
- [Perfil nativo de 21/10/2026](../docs/analises/2026-10-21-apresentacao-do-cumprimento-m1.md): cards 0/10≤300 ms, mesma origem da abertura (p50 1685,8937 ms). Abertura 10/10≤2 s nessa coorte com trace; não aceita aparelho físico. Feedback 0/20≤100 ms, pico 411,7630 ms. Próximo experimento: manter o checkmark montado; partida dos cards vem depois. Metas e M1 abertos; não deslocar a origem nem comparar causalmente observações diferentes.
- [Checkmark persistente de 04/11/2026](../docs/analises/2026-11-04-checkmark-persistente.md): feedback visual avançou para 18/20 ≤100 ms (P50 78,01 ms / P95 100,96 ms / máx 104,08 ms). Decisão: manter a alteração. Abertura 10/10 ≤2 s (P50 1145,46 ms); cards locais permanecem em 0/10 ≤300 ms (P50 1145,46 ms, compartilhando a origem com o cold start). Próximo recorte de performance: investigar e decompor a partida dos cards locais.
- Cards de rede com cache: sempre mostra o último conteúdo conhecido enquanto revalida (stale-while-revalidate). **Nunca card vazio esperando rede**
- Pull-to-refresh força atualização de todos os cards de rede

## 7. Edge cases mapeados

1. Primeiro dia de uso, sem nada cadastrado → card de boas-vindas com 3 ações sugeridas, nunca tela vazia
2. Todos os cards de rede falhando (avião) → tela funciona com cards locais, com indicação discreta de offline
3. Dia sem nada devido → card de folga, com tom neutro e sem sugerir que o usuário está sendo improdutivo
4. Usuário abre o app 15 vezes por dia → o conteúdo do card de notícias não pode mudar de ordem a cada abertura; estabilizar por janela de 3 horas
5. Card de "ao vivo" durante uma partida → sobe para o topo e atualiza sem o usuário precisar puxar; ao fim da partida, vira card de resultado
6. Mais de 10 cards elegíveis → limite de 7 na tela, com "ver mais"
7. Às 21:30 com um hábito devido ainda aberto → sem card de fechamento; cumprir o hábito faz o card aparecer (Q147)
8. Card oculto em um aparelho → some também no outro após sync, pois `briefing_layout` é por conta (Q146)
9. Estado muda depois do último cálculo do briefing matinal → o texto agendado é recalculado na próxima abertura do app ou sync (Q148)

20/10/2026 — [Desempenho instrumentado](../docs/analises/2026-10-20-desempenho-instrumentado-m1.md). Rodada8/schema2 válida no AVD/API35/3GB:10 processos frios/20 alterações offline. Abertura: p95/máximo1091,88ms,10/10≤2s. Cards: p50 de883,51ms,0/10≤300ms. Feedback: p95 de135,03ms/máximo3014,37ms,0/20≤100ms. Origem de abertura/cards no launcher do próprio Android antes do Intent; PID ausente/novo e relógios correlacionados ao frame, sem incluir comunicação do ADB. Reinício/convergência independente10XP e restauração confirmados; recursos próprios fechados. Tipos/lint e249 testes app; check API85 executados/oito opt-in ignorados,13 operacionais/modularidade, zero falhas. Sete tentativas rejeitadas separadas; metas não relaxadas. Próximo: atribuir/reduzir latência do cumprimento, depois partida dos cards. AVD não aceita aparelho mediano físico/iPhone;06/M1 continuam abertos.

20/10/2026 — [Latência do cumprimento](../docs/analises/2026-10-20-latencia-do-cumprimento-m1.md). Removida a atualização duplicada após commit, com regressão SQLite red/green e uma publicação por alteração em 20/20. Comparação v4 completa: mediana130,74→97,31 ms, p95 175,56→160,58 ms, máximo 189,90→234,66 ms e 1/20→12/20≤100 ms. A meta permanece aberta. Probe exige DOWN/UP elegível e PressEvent correspondente; diagnóstico v3 com UP antigo e tentativa com FrameMetrics perdida ficaram separados. Tipos/lint/253 testes app e check API isolado em 12 min 17 s aprovados:85 executados/oito opt-in ignorados,zero falhas/erros,modularidade. Primeira execução WAL503 preservada, causa não estabelecida. Reinício/convergência 10 XP, configuração/instalação e recursos próprios encerrados verificados. Próximo: decompor handler→commit/refresh restante, depois cards. AVD não aceita aparelho físico/iPhone;06/M1 continuam abertos.

20/10/2026 — [Cauda do cumprimento](../docs/analises/2026-10-20-cauda-do-cumprimento-m1.md). Resolução IANA memoizada após perfil validado do escalonador. Coortes v4+sched1 completas: p50 137,98→85,36 ms, p95 236,96→101,00 ms, máximo 270,67→120,76 ms e 0/20→18/20 dentro de 100 ms. Custo mediano dos spans de dia 33,91→0,95 ms. Duas amostras altas preservadas; meta continua aberta. Traces com relógio/cobertura/perdas conferidos; contador Debug rejeitado e tentativas inválidas separadas. Reinício/convergência de um hábito/10 XP, configurações restauradas e emulador/painel próprios fechados. Tipos/lint/259 testes app e seis testes do analisador aprovados; check API aprovado em 12 min 56 s: 85 executados/oito opt-in ignorados, zero falhas/erros e modularidade. Próximo: confirmar com observação reduzida, depois cards. Perfil detalhado não se compara diretamente ao ensaio anterior sem essas observações. Aparelho físico/iPhone, demais estados/leitura/paletas e gates externos mantêm 06/M1 abertos.

20/10/2026 — [Confirmação com probe leve](../docs/analises/2026-10-20-feedback-com-probe-leve-m1.md). Modos explícitos e coorte v4 válida: dez partidas/vinte alterações offline, reinício/convergência de um hábito/10 XP, restauração/isolamento e fechamento dos recursos próprios. Feedback p50/p95/máximo 88,2632/242,4520/450,0828 ms e 11/20≤100 ms; nove amostras altas preservadas. Abertura 8/10≤2 s, máximo 5451,6263 ms; cards 0/10≤300 ms. Observação diferente não permite comparação causal com o perfil detalhado anterior. Tipos/lint e 261 testes app aprovados; check API completo em 15 min 54 s: 85 executados/oito opt-in ignorados, zero falhas/erros e modularidade. Fixture de expiração alinhada ao Clock da API após regressão vermelha/verde; primeira falha preservada. Próximo: perfil da apresentação do cumprimento, depois cards. Metas, demais estados/leitura/paletas, aparelho físico/iPhone e gates externos mantêm 06/M1 abertos.
