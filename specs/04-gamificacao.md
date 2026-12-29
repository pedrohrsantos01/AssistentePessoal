# spec/04 — Engine de gamificação

**Prioridade:** P0. É a engine mais reutilizada do sistema — todo módulo futuro depende dela. Errar aqui custa reescrita.

Toda a lógica deste spec vive em `src/features/gamification/domain/` como **funções puras**, sem React e sem I/O, com cobertura de teste de 100% nas regras de ofensiva e XP.

**Decisões de 15/11/2026:** Q118–Q126 (G38–G46 do [inventário de lacunas](../.scratch/fase1-fatias/lacunas.md)), Q95/Q96 (XP de tarefas) e Q116 (silêncio noturno) estão incorporadas abaixo. Schema (`streak_protections`, `user_achievements`, `users.streak_reminder_time`, CHECK de `module`) em `specs/00-modelo-de-dados.md`; tipos de sync em `specs/06-sincronizacao.md`.

---

## 1. XP

**Recorte do primeiro marco (R6-Q27):** XP básico de hábitos binários diários, com concessão única por cumprimento, teto diário, reversão/restauração e reconciliação entre aparelhos. O Briefing mostra esse XP; interfaces de níveis, ofensivas, proteções e conquistas ficam para incrementos seguintes da Fase 1. As regras abaixo continuam sendo o contrato final da fase, sem exigir todos os seus mecanismos no primeiro marco.

### Tabela de concessão

| Evento | XP | Módulo |
|---|---|---|
| Hábito binário cumprido ou hábito negativo com "resisti hoje" explícito | 10 | `habits` |
| Hábito quantitativo atingindo a meta | 10 (uma vez) | `habits` |
| Tarefa concluída — prioridade nenhuma/baixa | 5 | `tasks` |
| Tarefa concluída — média | 8 | `tasks` |
| Tarefa concluída — alta | 12 | `tasks` |
| Marco de ofensiva por hábito (7, 30, 100, 365 dias) — uma vez por hábito na vida (Q119) | 50 / 200 / 500 / 2000 | `achievements` |
| Marco de ofensiva de hábito `times_per_week` (4, 13, 52 semanas) — uma vez por hábito na vida (Q120) | 50 / 200 / 500 | `achievements` |
| Conquista desbloqueada | `xp_reward` do catálogo (§5) | `achievements` |

Q121 (15/11/2026): marcos e conquistas pertencem ao módulo próprio `achievements` (CHECK de `module` ampliado em spec/00) e **não consomem** o teto diário de REQ-GAM-002. Marcos da ofensiva **global** não são marcos desta tabela: viram conquistas do catálogo (Q119).

### Regras invioláveis

**REQ-GAM-001 — Idempotência.** Reprocessar, sincronizar duas vezes ou marcar duas vezes **não** pode gerar XP duplicado. Para hábitos, a concessão corresponde ao mesmo cumprimento lógico da conta, hábito e dia, mesmo que os aparelhos criem IDs locais diferentes ou haja desfazer e remarcar. Para tarefas, refazer a mesma conclusão não cria outra concessão. O banco deve impor unicidade sobre a identidade canônica correspondente; a constraint atual `(user_id, source_type, source_id)` só é suficiente se `source_id` representar essa identidade. O mapeamento físico será fechado em spec/00 e no contrato de sync.

**REQ-GAM-002 — Teto diário por módulo, adaptativo.** O teto **não** é um número fixo: é `max(150, 15 × número de hábitos ativos devidos hoje)` para o módulo de hábitos, e **150 XP** para tarefas. O módulo `achievements` não tem teto (Q121). Um teto fixo de 100 seria atingido por quem tem 11 hábitos apenas cumprindo a própria rotina, e a mensagem de limite apareceria justamente quando o usuário fez tudo certo — o oposto do objetivo. O teto existe contra exploit, não contra uso legítimo. Ao atingir, a ação continua funcionando normalmente, apenas não gera XP, e a UI mostra discretamente "meta de XP do dia atingida". Isto é a defesa contra o exploit óbvio: criar e concluir 50 tarefas em um minuto.

Q285 (06/12/2026): para o teto diário, cada hábito `times_per_week` entra na contagem em todos os dias lógicos em que estiver ativo, mesmo se a meta semanal já foi cumprida. A elegibilidade semanal dos registros continua limitada a N.

**REQ-GAM-002a — Prêmio inteiro.** Q31 (30/09/2026): conceder os 10 XP somente quando couberem integralmente no saldo do teto. Caso contrário, confirmar o cumprimento e registrar `limit_reached`, sem prêmio parcial. A redução de N por exclusão não reabre orçamento nem altera decisões anteriores.

**REQ-GAM-003 — XP não é subtraído, é revertido.** Desfazer uma ação marca `reverted_at` no evento. O total nunca fica negativo e o histórico nunca é apagado.

**REQ-GAM-003a — Restaurar a concessão original.** Aceito em R3-Q14: refazer o mesmo fato após reversão restaura a concessão original, preservando seu valor e `day_key`. Não cria novo prêmio nem consome novamente o teto; desfazer continua sem devolver o orçamento já consumido. Exemplo: cumprimento com 10 XP → desfazer com 0 XP válido → refazer com os mesmos 10 XP. Em tarefas, aplica-se quando a reversão ocorreu dentro das 24 horas de REQ-TAR-004; se o XP não foi revertido, refazer não acrescenta nada. Q95 (15/11/2026): excluir ou cancelar tarefa concluída reverte o XP em até 24 h de `completed_at` e preserva depois; `canceled` nunca concede XP. Q196 (15/11/2026): a janela de 24 h é ancorada no `completed_at` da conclusão que gerou a concessão, não no de uma reconclusão; XP preservado após 24 h fica definitivo, e desmarcar depois disso não o reverte. Restauração não autoriza criar XP para uma ação que não recebeu concessão originalmente. O histórico de reversões e restaurações deve ser preservado; limpar `reverted_at` sem manter esse histórico não basta como modelo definitivo.

**REQ-GAM-004 — XP retroativo conta no dia de destino.** Registrar ontem consome o teto de ontem. Impede farming em lote.

**REQ-GAM-005 — Subtarefa não gera XP.** Apenas a tarefa-pai.

**REQ-GAM-006 — Tarefa criada e concluída em menos de 10 segundos gera XP normalmente**, mas conta duplamente para o teto diário. Amortiza o "tarefa fantasma" sem punir o usuário que realmente fez algo rápido. Q96 (15/11/2026): os 10 s são medidos entre `created_at` e `completed_at` registrados pelo cliente, como a janela de 24 h de REQ-TAR-004; o servidor recusa esses valores quando estão no futuro; Q263 (21/11/2026) tolera até 5 min à frente do aceite, gravando o aceite. Q197 (15/11/2026): o custo dobrado precisa caber inteiro no saldo do teto do módulo (REQ-GAM-002a); senão a conclusão é confirmada com `limit_reached`, sem prêmio. O consumo nunca excede o teto.

## 2. Dia lógico e fuso horário

> Esta é a fonte de metade dos bugs de app com ofensiva. Leia com atenção.

- O dia lógico do usuário começa em `day_start_hour` (padrão **04:00**) e termina imediatamente antes da próxima virada, no fuso `users.timezone`. No padrão das 04:00, 03:59 pertence ao dia anterior; o limite acompanha o horário configurado.
- `day_key` é uma **string `YYYY-MM-DD`**, calculada no cliente no momento da ação, e **imutável** depois de gravada.
- **Nunca** derive o dia a partir de `created_at` em UTC numa query. Sempre use `day_key`.
- O servidor valida: `day_key` não pode ser mais de 1 dia à frente do dia do servidor no fuso do usuário (defesa contra relógio adulterado).
- Mudança de fuso do perfil afeta apenas registros futuros.
- Prazos e grupos de tarefas seguem o calendário civil, com virada à meia-noite; o XP de uma conclusão segue seu `day_key`. Não usar a data de prazo como dia automático de contabilização (R4-Q18).
- Cumprimento e ofensiva de hábitos usam a agenda e a meta vigentes no período avaliado, inclusive ao recalcular o histórico. Após aceitação pelo servidor, novas regras começam no próximo dia lógico; mudanças de agenda que entram, saem ou alteram `times_per_week` começam na próxima segunda-feira lógica (REQ-HAB-007a/b, R6-Q25 e Q29). A proposta offline ainda não aceita não muda a avaliação corrente.
- Folgas das agendas `weekdays` e `interval` (Q278) não contam como ausência para a ofensiva ou os marcos do hábito, nem entram como hábitos devidos no Dia perfeito ou no teto de XP. Um registro explícito em folga conta como atividade global e para a conquista de registros de hábitos, sem XP de cumprimento diário.

**REQ-GAM-008a — Virada do dia com o app aberto.** Se o app fica aberto atravessando a hora de virada (03:59 → 04:00), o Briefing e os cards precisam se reconstruir sozinhos: hábitos voltam a aparecer como não cumpridos, a ofensiva é reavaliada e o XP marcado às 04:01 conta para o **dia novo**. Implementar por timer agendado para a próxima virada, recriado a cada volta do foreground — nunca por polling de minuto em minuto.

O exemplo acima usa o padrão das 04:00. A virada efetiva segue o perfil; os grupos de tarefas também precisam se atualizar à meia-noite civil, independentemente dessa virada. Agenda/meta de hábitos com nova vigência passam a ser consideradas no dia correspondente.

Função canônica: `getDayKey(date: Date, timezone: string, dayStartHour: number): string`. Testes obrigatórios: virada de meia-noite, 03:59 vs 04:01, horário de verão (23h e 25h), fusos com offset de 30 e 45 minutos, dispositivo com relógio adiantado.

Evidência técnica em 30/09/2026: função disponível em `app/src/features/gamification/domain/day-key.ts`; 21 testes do cálculo e 28 cenários HTTP verificam M1-12. Hora repetida usa a primeira ocorrência e hora inexistente o primeiro instante válido, conforme o contrato do M1. A API aplica o limite futuro do perfil atual sem recalcular registros históricos e preserva o orçamento no destino em envio tardio. [Relatório e limites](../docs/analises/2026-09-30-datas-e-fusos.md). Em 09/10/2026, o [recorte da primeira jornada](../docs/analises/2026-10-09-interface-primeira-jornada.md) implementa o timer da próxima virada para hábitos/XP e a integração com subscrições/foreground. Relógio controlado verifica a mudança com app aberto e o toque no novo dia, incluindo próxima fronteira DST. Não é um ensaio de virada às 04h no aparelho nem declara ofensivas/gamificação completas entregues.


## 3. Níveis

Curva (Q118, 15/11/2026): o nível 1 começa em **0 XP**. Para n ≥ 2, `xpParaNivel(n) = 100 * n^1.5` é o XP **acumulado** necessário para chegar ao nível n, arredondado à **dezena mais próxima**.

| Nível | XP acumulado |
|---|---|
| 1 | 0 |
| 2 | 280 |
| 5 | 1.120 |
| 10 | 3.160 |
| 20 | 8.940 |
| 50 | 35.360 |

**REQ-GAM-007** — Nível é sempre **derivado** de `sum(xp_events)`, nunca armazenado como fonte da verdade. `user_progress` é cache e deve ser recalculável por `recomputeProgress(userId)`.

**REQ-GAM-008** — Subir de nível mostra celebração breve (≤ 1,5 s), dispensável com um toque, e **nunca** bloqueia o fluxo. Nada de modal que exige "continuar". Q126 (15/11/2026): a celebração é um **banner** de até 1,5 s; o toque o dispensa; várias celebrações entram numa fila e aparecem uma de cada vez. A mesma forma vale para marcos e conquistas.

## 4. Ofensiva (streak)

**REQ-GAM-009 — Ofensiva por hábito.** Conta apenas **dias devidos**. Hábito de seg/qua/sex não quebra no domingo. Marcos por hábito (7/30/100/365 dias; 4/13/52 semanas em `times_per_week`) são pagos uma única vez por hábito na vida (Q119/Q120): perder e refazer a série não paga o mesmo marco de novo.

Q288 (08/12/2026): a ofensiva de `times_per_week` soma a semana lógica corrente assim que a cota é atingida. Sem a cota, a série não quebra antes do fim da semana.

Q279/Q280/Q284 (06/12/2026): a primeira semana parcial de um novo hábito `times_per_week` admite registros e XP, com a avaliação da ofensiva e dos marcos a partir da primeira semana lógica completa. A elegibilidade dos primeiros N cumprimentos segue a ordem de aceite, e registros retroativos posteriores não deslocam XP concedido. Ao desfazer, a vaga do XP fica reservada ao mesmo cumprimento. Repeti-lo após incorporar o desfazer restaura a concessão original (REQ-GAM-003a).

**REQ-GAM-010 — Ofensiva global.** Sequência de dias lógicos com **pelo menos um** registro explícito (hábito ou tarefa), preservada nas ausências cobertas por REQ-GAM-011. É esta que aparece na home. O avanço automático de um hábito negativo sem recaída não é registro explícito nem incrementa a global (R5-Q21). A recaída registrada é registro explícito: o dia conta para a global e para as conquistas de registros de hábito e de dias ativos, sem XP (Q319, 13/12/2026).

O Briefing deriva as contagens dos cumprimentos válidos de hábitos binários diários e das conclusões de tarefas, incluindo conclusões sem XP. A partir do recorte quantitativo diário, um lançamento vigente conta para a ofensiva global. A ofensiva do hábito quantitativo usa o cumprimento da meta. Um dia em andamento mantém a sequência anterior até a próxima virada lógica. A contagem por hábito usa a janela de Q135. O dia da conclusão da tarefa vem do `dayKey` aceito. Para tarefas anteriores ao recorte, Pedro escolheu em 26/11/2026 contar os dias comprovados. A projeção reaproveita o dia do XP apenas quando instante e revisão da conclusão correspondem à concessão original. [Modelo e migration](00-modelo-de-dados.md#131-tarefas).

**REQ-GAM-011 — Proteção de ofensivas (congelamento).** Aceito em R5-Q22: **dois dias lógicos protegidos por conta a cada mês civil**, automaticamente, sem acumular saldo para o mês seguinte. A cota não é por hábito. O mês de referência corresponde à data do dia lógico protegido; sincronizar depois não transfere seu consumo para outro mês.

- Uma unidade cobre conjuntamente as ofensivas avaliadas por dia que precisariam de proteção naquele dia, incluindo a global quando necessário. Três hábitos devidos sem cumprimento no mesmo dia não gastam três unidades
- O dia protegido preserva a série, mas não conta como cumprimento, não aumenta sua contagem e não concede XP. Uma série de seis continua com seis durante a proteção; o próximo cumprimento pode avançar para sete
- Agendas `times_per_week` não recebem proteção no v1. Recaída explícita de hábito negativo continua zerando sua ofensiva; proteção não apaga uma recaída
- Consumo é automático, sem interromper o usuário. A UI informa depois, em linguagem neutra, por exemplo "usamos uma proteção ontem"
- Clientes precisam convergir para os mesmos dias protegidos e o mesmo saldo da conta; contadores locais por hábito não são fonte da verdade
- Q123 (15/11/2026): as proteções são **calculadas pelo servidor** e gravadas em `streak_protections` (`UNIQUE (user_id, day_key)`), entregues ao app pelo pull `streakProtection`. Offline, o app mostra uma projeção provisória, substituída pelo estado do servidor na sincronização

Em 27/11/2026 Pedro decidiu aplicar a proteção ao histórico disponível. A avaliação usa apenas dias lógicos encerrados, em ordem cronológica, e reserva primeiro as unidades confirmadas que ainda sustentam uma série. A previsão do app acompanha os fatos locais. O pull completo confirma a avaliação até o último dia lógico encerrado no servidor. Os fatos elegíveis incluem hábitos binários (diários ou em dias fixos) e quantitativos diários e conclusões válidas de tarefas, segundo os critérios de cada ofensiva. [Sincronização](06-sincronizacao.md#82-kinds-de-pull).

**REQ-GAM-011a — Proteção após correção retroativa.** Aceito em R6-Q24: quando registros retroativos eliminarem a necessidade de proteção de todas as ofensivas daquele dia, a unidade deixa de consumir a cota do mês original. Corrigir só um dos hábitos não devolve a unidade se outro hábito ou a global ainda depender dela. A unidade pode proteger outra ausência no mesmo mês, mas nunca é transferida para um mês posterior. O recálculo precisa convergir entre aparelhos sem duplicar saldo. Esta devolução não altera a regra de não devolver teto de XP ao desfazer uma ação.

**REQ-GAM-012 — Registro retroativo restaura ofensiva.** Dentro da janela de 7 dias (REQ-HAB-006), registrar um dia perdido recalcula e pode restaurar a série.

**REQ-GAM-013 — Ofensiva é desligável.** `users.streaks_enabled = false` remove toda a UI de ofensiva do app. XP e conquistas continuam. Esta opção fica visível nas configurações, não escondida. Q125 (15/11/2026): `streaks_enabled` (padrão `true`) é sincronizado e fica em Ajustes.

**REQ-GAM-014 — Ofensiva nunca é fonte de culpa.** Ver §6.

## 5. Conquistas

Catálogo estático versionado em `src/features/gamification/achievements.ts`, com `code` estável.

**REQ-GAM-014a — O catálogo é dado local, embarcado no bundle do app.** A tabela `achievements` no Postgres é apenas espelho para consulta; ela **não** é a fonte que o app lê. Sem isso, o primeiro uso offline não consegue desbloquear nada.

**REQ-GAM-015** — Conquista desbloqueada **nunca** é revogada, mesmo que a ação de origem seja desfeita. Retirar medalha é punição desproporcional e destrói confiança.

**REQ-GAM-016** — Ao adicionar conquista nova numa versão futura, roda-se avaliação retroativa: quem já cumpriu o critério recebe na atualização.

**REQ-GAM-016a — Avaliação e concessão (Q124, 15/11/2026).** A conquista é avaliada localmente e celebrada na hora. O servidor reavalia o critério e concede o XP de forma idempotente (`UNIQUE (user_id, code)`). Até a confirmação do servidor, a conquista aparece como "pendente", sem XP. Conquista confirmada nunca é revogada (REQ-GAM-015). A reavaliação no servidor também cobre a avaliação retroativa de REQ-GAM-016.

**Catálogo inicial (Q122, 15/11/2026):**

| Conquista | Critério | XP |
|---|---|---|
| Primeira semana | 7 dias lógicos distintos com registro explícito desde a criação da conta, não necessariamente consecutivos (Q189, 15/11/2026) | 50 |
| Ofensiva global de 7 dias | 7 dias na ofensiva global (REQ-GAM-010) | 50 |
| Ofensiva global de 30 dias | 30 dias na ofensiva global | 200 |
| Ofensiva global de 100 dias | 100 dias na ofensiva global | 500 |
| 100 hábitos registrados | 100 registros de hábito | 100 |
| 100 tarefas | 100 tarefas principais concluídas | 100 |
| 500 tarefas | 500 tarefas principais concluídas | 300 |
| Dia perfeito | um dia com pelo menos um hábito devido na avaliação e todos os hábitos da avaliação cumpridos. Exclui a meta `times_per_week` (Q281) e exige `resisted` explícito para hábito negativo devido (Q282) | 30 |
| 30 dias usando o app | 30 dias lógicos com registro explícito | 200 |

A conquista de primeira ação por voz entra na fatia 10 (voz), não no catálogo inicial.

Em 28/11/2026 Pedro confirmou que a conquista de 100 hábitos registrados conta cada hábito quantitativo no máximo uma vez por dia lógico, desde que exista pelo menos um lançamento válido. A meta pode estar parcial. Desfazer todos os lançamentos retira esse dia da avaliação seguinte, preservando conquistas já confirmadas. Para Dia perfeito e para os marcos do próprio hábito, quantitativos exigem a meta atingida.

Pedro confirmou em 27/11/2026 que a avaliação retroativa usa os registros que ainda são válidos e que subtarefas ficam fora dos totais de 100 e 500 tarefas. Uma tarefa principal ainda concluída, com dia lógico desconhecido, entra nos totais de conclusão. Dias distintos e ofensivas exigem datas comprovadas. O dia perfeito considera os hábitos devidos na data avaliada dentro do histórico disponível. Marcos de hábitos binários diários usam também o histórico de ofensivas já encerradas, com o dia do cumprimento que cruzou o marco. Marcos semanais serão avaliados quando os hábitos `times_per_week` tiverem registros sincronizáveis.

Q372 (29/12/2026): na tela nova, nível e conquistas abrem pela aba Você, e não por Ajustes.

Em Ajustes, a seção Gamificação mostra o estado pendente ou o XP confirmado de cada conquista alcançada. No app, a previsão é registrada junto à intenção local, sem acrescentar XP. Uma confirmação para a mesma conquista atualiza o estado sem reproduzir o banner.

## 6. Guardrails de bem-estar — obrigatórios

Gamificação de comportamento pessoal tem risco real de dano. Estas regras são requisito, não recomendação.

**REQ-GAM-017 — Proibida copy de culpa.** Nada de "você falhou", "você desistiu", "está perdendo tudo". Ao quebrar uma ofensiva, a mensagem é factual e neutra, com opção imediata de recomeço. Revisar toda string de `src/i18n/pt-BR.ts` contra esta regra.

**REQ-GAM-018 — Proibida notificação de aversão à perda agressiva.** No máximo **uma** lembrança por dia sobre ofensiva em risco, enviada no horário definido pelo usuário, nunca à noite por padrão, e desligável em um toque. Q125 (15/11/2026): o horário fica em `users.streak_reminder_time`, sincronizado e editável em Ajustes; o padrão é nulo, que significa lembrete **desligado**.

Pedro confirmou em 27/11/2026 que o lembrete acompanha a ofensiva global ativa quando o dia lógico ainda não tem registro explícito e nenhuma proteção pode ser usada. O planejador usa uma vaga livre do teto compartilhado de 64. A decisão usa a projeção local de atividade e proteção. Ao reconciliar, o aparelho agenda somente o risco que pode avaliar no dia lógico corrente e cancela o aviso quando recebe um registro ou quando a pessoa desliga a preferência. A mesma instalação programa no máximo um disparo que chega ao horário por dia lógico.

**REQ-GAM-019 — Sem punição por ausência.** Voltar depois de 30 dias sumido não gera tela de vergonha, não mostra contagem de dias perdidos, não zera XP. A tela de retorno é acolhedora e mostra o que ainda está lá. Q126 (15/11/2026): ao voltar após **≥ 7 dias lógicos sem registro explícito na conta** (critério derivado dos dados sincronizados, sem campo novo; Q180, 15/11/2026), o Briefing mostra o card "Bom te ver de volta" (spec/08), sem contagem de dias perdidos; não há tela separada.

O card usa o histórico confirmado e a mesma evidência de dia explícito da ofensiva global. Cumprimentos ainda na fila permanecem na projeção otimista de hábitos e tarefas. O card é reavaliado na virada lógica e quando a base recebe confirmações.

**REQ-GAM-020 — Limite de hábitos de contagem corporal.** Quando módulos de Fase 2/3 chegarem (treino, alimentação), XP **não** pode ser vinculado a peso, déficit calórico ou restrição. Registrar pode dar XP; atingir número de peso ou caloria, não. Regra permanente.

**REQ-GAM-021 — Silêncio noturno.** Nenhuma notificação de gamificação entre 22:00 e 07:00, salvo se o usuário configurar explicitamente. Q116 (15/11/2026): o silêncio vale **só** para lembretes de gamificação; lembretes de hábito, de tarefa e o briefing matinal seguem o horário configurado.

## 7. Edge cases mapeados

1. Dois dispositivos offline geram XP para o mesmo hábito/dia → reconciliar a identidade lógica e manter uma concessão; UUIDs diferentes dos logs locais não autorizam ganhos separados
2. Usuário muda o fuso e "ganha" um dia → `day_key` imutável impede ofensiva inflada
3. Teto diário atingido e depois uma ação é desfeita → o teto **não** é devolvido no mesmo dia (senão vira brecha)
4. Relógio adiantado em 3 dias → servidor rejeita `day_key` futura; app avisa que a data do aparelho parece incorreta
5. Conquista e marco de ofensiva disparando juntos → celebrações são enfileiradas, nunca empilhadas em cima uma da outra (banner em fila, Q126)
6. Usuário desliga ofensiva e liga de novo → a série é recalculada do histórico real, sem lacuna
7. Hábito excluído com XP já concedido → Q30 (30/09/2026) substitui a regra anterior: reverter as concessões ativas do hábito, preservar transições técnicas e orçamento consumido, sem permitir restauração desse ID excluído. Não é penalidade por ausência
8. Migração de curva de nível numa versão futura → nível é derivado, então o recálculo é automático; nunca migrar XP
9. Conquista desbloqueada offline e servidor não confirma o critério → continua "pendente", sem XP; não é celebrada de novo (Q124)
10. Ofensiva de 7 dias perdida e refeita no mesmo hábito → o marco de 7 dias não é pago de novo (Q119)
11. Teto de hábitos atingido no dia em que um marco é alcançado → o marco paga integralmente, pois `achievements` não consome teto (Q121)

## 8. Testes obrigatórios

`streak.test.ts` precisa cobrir no mínimo: dia devido vs não devido, quebra, congelamento consumido, congelamento esgotado, restauração retroativa, virada de mês, mudança de fuso, horário de verão, série de 365 dias, hábito `times_per_week`, hábito negativo.

Incluir as decisões R5: uma proteção por conta/dia cobrindo vários hábitos e a global; cota mensal sem acúmulo; proteção sem aumentar contagem ou conceder XP; ausência de proteção para quota semanal/recaída explícita; hábito negativo sem registro avança apenas sua ofensiva, sem 10 XP diários nem incremento automático da global; marcos de ofensiva preservados; transição de agenda semanal na segunda-feira lógica.

R6-Q24 acrescenta: correção de todas as ausências libera a unidade; correção parcial mantém o consumo; devolução pertence ao mês original, inclusive após virada de mês; retry/recálculo não duplica saldo nem altera o teto de XP.

Q118–Q124 acrescentam: curva de nível com nível 1 = 0 e arredondamento à dezena mais próxima; marco por hábito pago uma vez na vida; marcos semanais de `times_per_week`; marcos/conquistas fora do teto; proteção convergindo para o estado do servidor após projeção offline; conquista pendente sem XP até confirmação.

Os testes de XP devem cobrir: dupla marcação em aparelhos distintos; ciclos de desfazer/refazer sem ganho adicional; restauração do valor e dia originais sem novo consumo do teto; tarefa refeita com e sem reversão anterior. A concessão reconciliada pelo servidor determina o total válido nos aparelhos (ADR-015).
