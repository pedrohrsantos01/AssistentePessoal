# Entrega adicional — Ritmo M1 em PWA

Atualizado: 23/10/2026. Estado: provas locais01/09/10 e contrato02a concluídos; pacote local HTTPS11 concluído; cliente técnico12 concluído no escopo local. Jornada, publicação e Safari/Tela de Início físicos continuam pendentes; Q67–Q75 preservadas. Fontes: [spec/14](../../specs/14-pwa-primeiro-marco.md), PRD v3.1 e [plano/alternativas](../../docs/analises/2026-10-21-plano-pwa-m1.md).

## Objetivo e fronteira

M1 no Safari e na Tela de Início do iPhone16e, preservando nativo, conta/API, Ritmo-App e domínio. Q61–Q65 aprovados: M1 funcional, dois acessos, limite de durabilidade explícito, uma aba proprietária por instalação. Planejamento e prova01 local autorizados; sem publicação/contratação ou aceite funcional.

Não duplicar tarefas de domínio, nome/domínio/Resend, aceite nativo ou operação externa. Tarefas/Agenda/voz e gamificação ampliada ficam fora deste marco.

## Sequência

| Tarefa | Resultado | Triagem |
|---|---|---|
| [01 — Portabilidade/persistência](issues/01-provar-portabilidade-e-persistencia.md) | Ensaio React/Vite/Dexie/Workbox no Chrome; Safari continua gate02 | done |
| [02 — Contratos web](issues/02-fechar-contratos-do-navegador.md) | Evidência Safari, ADR/contratos da jornada funcional | needs-info |
| [03 — Jornada vertical](issues/03-entregar-jornada-vertical.md) | Login→hábito offline→reabrir→convergir com API real | needs-info |
| [04 — Completar jornada](issues/04-completar-jornada-e-excecoes.md) | Gestão, preferências, reset e sessão/recuperação | needs-info |
| [05 — Atualização/concorrência](issues/05-provar-atualizacao-e-concorrencia.md) | Abas, crash, upgrade e contêineres distintos | needs-info |
| [06 — Interface no iPhone](issues/06-validar-interface-no-iphone.md) | Ritmo-App, VoiceOver, teclado e desempenho | needs-info |
| [07 — Publicação/aceite](issues/07-preparar-publicacao-e-aceite.md) | WEB-01–10 e ambiente apto para uso real | needs-info |
| [08 — Contrato executável02a](issues/08-especificar-contrato-executavel.md) | Documento/schemas/fixtures concluídos; ver Resultado da tarefa08 | ready-for-agent |
| [09 — Prova de sessão/cookies](issues/09-provar-sessao-web-e-cookies.md) | Servidor/V6 e provas locais concluídos; ver Resultado da tarefa09 | ready-for-agent |
| [10 — Coordenação/commits](issues/10-provar-coordenacao-e-commits-web.md) | AdaptersV1/provas locais concluídos; ver Resultado da tarefa10 | ready-for-agent |
| [11 — Pacote HTTPS/iPhone](issues/11-preparar-https-e-ensaio-fisico.md) | Fragmentos/ensaio de hospedagem e roteiro físico; ver Resultado da tarefa11 | ready-for-agent |
| [12 — Controles do ensaio](issues/12-preparar-controles-do-ensaio-iphone.md) | Controles por toque/prova local concluídos em build isolado; ver Resultado da tarefa12 | done |

Expo Web foi descartado e Pedro escolheu a opção1 do [comparativo](../../docs/analises/2026-10-21-alternativas-pwa-sem-expo.md). A [ADR-020](../../docs/adr/0020-pwa-com-frontend-web-proprio.md) libera a definição da prova01 em React DOM/TypeScript/Vite/React Router, IndexedDB/Dexie e Workbox. Os recortes só ficam prontos após suas decisões/dependências; não declarar prontidão com sessão/banco em aberto.

## Resultado

Concluída: não — prova01 local entregue; jornada funcional, contratos e aceite físico pendentes. [Resultado da prova](../../docs/analises/2026-10-21-prova-tecnica-pwa.md). Pesquisa não é prova executada de compatibilidade.

## Aceite conjunto — Q65

A evidência PWA no iPhone e a do app Android poderão encerrar o M1 funcional. A [tarefa existente de aceite M1](../aceite-m1/issues/04-aceitar-m1-nos-aparelhos.md) consolida a decisão; tarefa07 desta trilha prepara a prova web. Instalação/links nativos iOS ficam na entrega posterior05 de aceite-m1. M1 continua aberto até as provas; não iniciar os 30 dias da Fase1 completa automaticamente.

21/10/2026 — Revisão após Q65: Expo Web excluído da PWA; app nativo preservado. Comparação de React DOM/Vite, Next.js e SvelteKit preparada. Q61–Q65 continuam aprovadas; stack e prova01 aguardam escolha.

21/10/2026 — Escolha confirmada por Pedro: opção1. Tarefa01 voltou a ready-for-agent; demais contratos/gates continuam pendentes. Nenhuma implementação ou aceite foi concluído nesta consolidação.

21/10/2026 — Prova01 concluída no escopo local: build, reabertura offline, rollback e transferência entre abas no Chrome visível; migração determinística. Próximo: contratos02. Não promover o ensaio sintético a schema/sessão de produto nem a aceite do iPhone.

21/10/2026 — [Rodada1 de contratos](../../docs/analises/2026-10-21-contratos-pwa-rodada-1.md) preparada após apuração do código e fontes oficiais. [Entrevista](entrevista.md) registra Q66=iOS26.6.2 e perguntas Q67–Q69 pendentes. Task02 continua needs-info; task03 não está liberada.

21/10/2026 — Q67–Q69=A consolidadas no [ADR-021](../../docs/adr/0021-fronteira-de-sessao-e-armazenamento-web.md). [Rodada2](../../docs/analises/2026-10-21-contratos-pwa-rodada-2.md) e Q70–Q72 abertas; task02 continua needs-info, task03 bloqueada.

21/10/2026 — Q70–Q72=A consolidadas no [ADR-022](../../docs/adr/0022-sessao-opaca-e-entrada-por-instalacao-web.md). Login explícito por instalação, sessão web opaca e rascunho só na aba definidos; contrato exato de validade/recuperação ainda pendente.

21/10/2026 — Q73/Q74=A:30dias de inatividade/90dias absolutos e até quatro contextos. [Desenho candidato](contratos-navegador.md) e [rodada3](../../docs/analises/2026-10-21-contratos-pwa-rodada-3.md) concretizam plano02a (contrato executável),02b (provas locais) e02c (HTTPS/iPhone). Confirmação final de entendimento pendente; task02 permanece needs-info e task03 bloqueada por contrato/provas, não por nova escolha de stack.

22/10/2026 — Q75=A confirmou início02a, agora concluído como [contrato executável](../../contracts/pwa-m1/README.md). [Relatório](../../docs/analises/2026-10-22-contrato-executavel-pwa.md):50 exemplos e61 cenários do oráculo; baseline app/API aprovado. Próximo recorte recomendado09 pronto, seguido de10 e gate02c. Sem nova confirmação, sem liberação da jornada03/aceite físico.

22/10/2026 — [Recorte09](issues/09-provar-sessao-web-e-cookies.md) concluído:17 rotas Java/V6, cookies reais em HTTPS/Chrome visível, barreira na transação do domínio e preservação da rota nativa. [Relatório](../../docs/analises/2026-10-22-prova-sessao-web.md):16 casos web na rodada visível; check final111 casos Java (102 aprovados/9 opt-in),13 operacionais e checks app/web aprovados. Recorte10 pronto; IndexedDB/jornada e Safari/HTTPS público seguem pendentes. Sem nova aprovação, publicação ou aceite M1.

23/10/2026 — Adapters/prova10 implementados;20 testes web e regressão nativa264 aprovados. O ensaio final Chrome com Java/IDB reais e o check completo112/102/10 passaram; resultado no [relatório10](../../docs/analises/2026-10-23-prova-coordenacao-web.md). Tarefa02 mantém HTTPS público/Safari/Tela de Início como gate02c; jornada03 permanece bloqueada. Sem nova decisão de produto, contratação ou publicação.

23/10/2026 — [Recorte11](issues/11-preparar-https-e-ensaio-fisico.md) concluído no preparo local:17 cenários Nginx/Traefik, roteiro02c e ficha pública, com checks app/web/API aprovados. [Relatório](../../docs/analises/2026-10-23-preparo-https-iphone.md). Próximo recorte12 prepara controles técnicos por toque, sem esperar domínio nem publicar o bridge atual.02c/Safari e03 continuam com os gates existentes.

23/10/2026 — [Recorte12](issues/12-preparar-controles-do-ensaio-iphone.md) implementa o cliente técnico isolado e controles de02c com Java/IndexedDB reais. [Relatório](../../docs/analises/2026-10-23-controles-do-ensaio-iphone.md) registra verificações e limites. Próximo gate é definir origem HTTPS e executar Safari/Tela de Início físicos; não há publicação, tarefa03 liberada ou aceite M1 por esse cliente.

24/10/2026 — Domínio phsdev.cloud e origem https://ritmo.phsdev.cloud confirmados por Pedro; Coolify informado em https://coolify.continuumcare.app.br. [Registro](../../docs/analises/2026-10-24-dominio-pwa-phsdev-cloud.md). Endereço definido não comprova publicação: login/estrutura do painel, destino, DNS/TLS e ensaio02c continuam pendentes.

14/11/2026 — Alinhamento documental: desde 05/11/2026 o domínio do Ritmo é phsdev.com (zona Cloudflare), não phsdev.cloud. Valores vigentes: origem `https://ritmo.phsdev.com`, envio `mail.ritmo.phsdev.com`, remetente `Ritmo <nao-responda@mail.ritmo.phsdev.com>`. Menções anteriores a phsdev.cloud nesta tarefa são histórico. [Registro](../../docs/analises/2026-11-05-dominio-phsdev-com.md).

15/11/2026 — Trilha pausada por Q80: M1 fecha só com Android. Nenhuma tarefa desta pasta avança até nova decisão de Pedro; resultados existentes preservados.
