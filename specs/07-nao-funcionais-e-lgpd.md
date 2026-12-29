# spec/07 — Requisitos não funcionais, privacidade e LGPD

---

## 1. Desempenho

| Métrica | Meta |
|---|---|
| Cold start até o Briefing interativo | ≤ 2,0 s (aparelho mediano Android) |
| Resposta visual ao marcar hábito | ≤ 100 ms |
| Toque no FAB → registro salvo por voz | ≤ 6 s (p75) |
| Busca em 5.000 tarefas | ≤ 200 ms |
| Tamanho do app | ≤ 60 MB |
| Consumo de bateria em uso normal | sem processo em background além de notificação local |

Listas sempre virtualizadas (`FlashList`). Nenhuma query síncrona na thread de UI.

### Evidência parcial de latência — 20/10/2026

[Comparação e limites](../docs/analises/2026-10-20-latencia-do-cumprimento-m1.md): atualização duplicada removida após commit. No AVD/API35/3 GB, p50 de 130,74→97,31 ms e 1/20→12/20 dentro de 100 ms; p95 corrigido160,58 ms/máximo 234,66 ms. Não aceita100 ms em todas as amostras, aparelho mediano físico ou M1. Probe v4 exige o mesmo PressEvent/UP e preserva amostras altas válidas; versões anteriores não permitem atribuir picos sem essa correlação. Cards continuam0/10≤300 ms. Próximo: decompor a cauda do cumprimento, depois partida dos cards.

### Evidência parcial da resolução IANA — 20/10/2026

[Perfil da cauda e limites](../docs/analises/2026-10-20-cauda-do-cumprimento-m1.md): resolução determinística memoizada, com um fuso/dois limites civis e sem cache de conta ou “hoje”. Comparação v4+sched1 com a mesma observação detalhada: p50 137,98→85,36 ms, p95 236,96→101,00 ms, máximo 270,67→120,76 ms e 0/20→18/20 dentro de 100 ms. As duas amostras altas permanecem; a meta não foi aceita. Spans de dia: p50 33,91→0,95 ms, redução de 97,19%. Escalonamento do convidado não prova CPU útil ou causa no host. Próximo: confirmar feedback com observação reduzida; cards continuam 0/10≤300 ms no perfil detalhado. Não aceita aparelho mediano físico, iPhone ou M1.

### Confirmação com probe leve — 20/10/2026

[Resultado e limites](../docs/analises/2026-10-20-feedback-com-probe-leve-m1.md): modos explícitos leve/detalhado, com conferência do modo/hash e ausência de fallback por dados faltantes. Coorte leve v4 válida: dez processos frios/vinte alterações offline, reinício/convergência de um hábito/10 XP. Feedback p50/p95/máximo 88,2632/242,4520/450,0828 ms, 11/20≤100 ms; nove amostras altas preservadas. Abertura 8/10≤2 s, máximo 5451,6263 ms; cards 0/10≤300 ms com a origem mantida. No maior feedback, React→frame 321,1195 ms, sem atribuição causal a componente/host. Modos diferentes não demonstram ganho ou regressão da aplicação. Próximo: perfil da apresentação, depois cards. Metas, aparelho físico/iPhone e M1 continuam abertos.

### Perfil da apresentação — 21/10/2026

[Diagnóstico e limites](../docs/analises/2026-10-21-apresentacao-do-cumprimento-m1.md): mesmo APK leve com trace nativo explícito, dez partidas/vinte alterações, reinício e confirmação independente de um hábito/10 XP. Feedback p50/p95/máximo 130,9812/219,4891/411,7630 ms, 0/20≤100 ms; abertura10/10≤2 s; cards0/10≤300 ms. No pico, React→frame309,3733 ms: residência JS2,6748/UI34,2683/render268,4081 ms, com espera da UI e seção glGenTextures encode no RenderThread. Não mede CPU útil/GPU/host nem prova qual componente causa o pico. As dez marcações criaram RCTImageView; o [experimento escolhido](../.scratch/interface-m1/checkmark-persistente.md) conserva o checkmark montado, antes da partida dos cards. Não houve mudança de componente nem aceite da meta; observação com trace não se compara causalmente à confirmação anterior. Falhas de captura/fixture ficaram separadas, sem descartar amostras altas válidas. Aparelhos físicos/iPhone e M1 permanecem abertos.

### Checkmark persistente — 04/11/2026

[Resultado e limites](../docs/analises/2026-11-04-checkmark-persistente.md): `coorte3` no emulador Android (`Ritmo_ReadOnly`, API 35/3 GB/GPU host), com imagem do checkmark montada e tint alternado em `HabitRow`. O feedback visual evoluiu para 18/20 ≤100 ms (P50 78,01 ms / P95 100,96 ms / máx 104,08 ms) contra 0/20 do baseline (P50 130,98 ms / máx 411,76 ms). Eliminação completa de `SurfaceMountingManager::createViewUnsafe(RCTImageView)` e `glGenTextures encode` no gesto (0/20). Decisão: manter a alteração em `HabitRow`. Abertura 10/10 ≤2 s (P50 1145,46 ms); cards locais continuam 0/10 ≤300 ms (próximo recorte). Metas integrais e aparelhos físicos/iPhone continuam abertos.

## 2. Confiabilidade

- Crash-free sessions ≥ 99,5%
- Perda de dado do usuário: **zero tolerância**. É o único tipo de bug que justifica hotfix imediato
- **Backup: é seu agora.** Backup agendado do Postgres pelo Coolify, com retenção de 30 dias e destino fora do próprio VPS
- **REQ-NFR-004 — Restauração testada.** Restaurar o dump num container limpo e subir a API contra ele é item do **Definition of Done da Fatia 0**, não boa intenção. Backup que ninguém restaurou não é backup. Repetir o teste a cada release maior
- A exportação local automática em JSON a cada 7 dias foi **retirada da v1** (Q170, 15/11/2026). Portabilidade fica pela exportação sob demanda do servidor (REQ-CTA-012)

### 2.1 Ensaio de backup/restauração — 30/09/2026

[Procedimento local](../api/ops/backup-restore.md) e [evidência de REQ-NFR-004](../docs/analises/2026-09-30-backup-e-restauracao.md): dump custom completo, checksum, banco destino vazio, grupos/logins separados recompostos, ACLs/RLS e histórico Flyway preservados, API real iniciada após encerrar a origem. Verificar dados de conta/hábito/XP, recibos, tombstones, isolamento e envio de intenções SQLite ainda não confirmadas no corte. Não sobrescrever backup nem limpar automaticamente banco destino ocupado.

O ensaio local não provisiona backup agendado, destino externo ou retenção de produção. Esses requisitos de §2 continuam obrigatórios antes da operação externa.

### 2.2 Recuperação pós-corte — Q33–Q43, confirmada em 02/10/2026

[ADR-019](../docs/adr/0019-recuperacao-operacional-sem-perda-de-confirmacoes.md) e [plano de execução](../.scratch/recuperacao-operacional/spec.md): RPO zero para transações confirmadas pela API na perda total da VPS primária, com WAL durável em destino independente antes da confirmação; RTO alvo até 24 h para reconstrução, restauração, verificações e reabertura. Sem fallback assíncrono; indisponibilidade do receptor pode impedir confirmação remota.

Base física completa e dump lógico diários às 03:00, America/Sao_Paulo; WAL contínuo. A retenção de 30 dias de §2 significa **janela PITR recuperável**, incluindo base âncora e WAL necessários anteriores ao início da janela. Expurgo por dependência. Ensaio integral mensal e por release major, com integridade, API e duração verificadas.

Quarentena bloqueia todas as rotas de clientes até comprovar completude. Conta local ativa conserva leitura, novas intenções, SQLite e envelopes. Não instalar snapshot antigo nem reenviar acknowledged para reconstruir perdas. Após recuperação integral, invalidar access/refresh, sessões e links antigos e exigir novo login, preservando senha correta e dados locais. Detalhamento de contenção/reativação em spec/13 §19.

Alertas por e-mail com detector fora da VPS primária: probes 60 s/duas falhas consecutivas; backup físico ou lógico válido >26 h; execução falha imediatamente; disco 80% aviso/90% crítico. Configuráveis, com e-mail na abertura/agravamento/resolução, sem repetição do mesmo estado. Segredos/configurações sensíveis e eventuais chaves em cofre externo aos servidores, acessível após perder a VPS; documentos contêm só referências.

**Implementação e aceite em andamento:** o dump já testado não comprova RPO zero pós-corte. [Recorte 2 local](../docs/analises/2026-10-02-wal-e-recuperacao-fisica.md) comprovou WAL síncrono/cauda/timelines e recusa de confirmação sob cancelamento/timeout/falta de espaço, com recuperação física e API real. [Configuração e limites](../api/ops/wal-recovery.md): RITMO_REQUIRE_WAL obrigatório na exposição; a barreira não verifica a base/retencão. [Incremento 3 local](../docs/analises/2026-10-02-ciclo-operacional-de-backups.md) concretiza inventário/seleção de alvo fora do primário, agenda, expurgo e detector/alertas em [jobs finitos](../api/ops/operations.md). A prova não instala cron/supervisor/monitor externo nem aceita SMTP/PITR/RTO de produção; esses critérios permanecem no incremento 4. Fornecedor/custos/acessos/configuração reais ficam para provisionamento após a prova local. Manter a operação externa bloqueada até esses critérios passarem. O [preparo do recorte 4](../api/ops/external-provisioning.md) organiza inventário/custos, pacote, instalação isolada e aceite; Q44 confirmou VPS Hostinger/Campinas e Q46 informou Resend; Q47 autorizou artefatos locais no perfil A e adiou fornecedores/orçamento; Q48 escolheu Bitwarden Free. [Relatório local](../docs/analises/2026-10-02-preparacao-do-provisionamento.md). Não configura nem aceita o ambiente externo.

A [imagem local da API](../api/ops/container-deployment.md) concretiza a primeira parte de 4B: build na raiz com contrato/migrations, Java 21 fixado, execução sem privilégios e WAL/quarentena ativos por padrão. [Prova por Docker/PG/HTTP e checks completos](../docs/analises/2026-10-02-imagem-de-implantacao-da-api.md). Os pacotes de supervisão e agenda nativas têm provas locais; transporte privado/detector têm [prova local](../docs/analises/2026-10-03-transporte-privado-do-probe.md); proxy/TLS têm [pacote e prova local](../docs/analises/2026-10-03-proxy-tls-e-origem-confiavel.md); todas as provas externas continuam pendentes. Esses incrementos não aceitam REQ-NFR-004 externo nem M1.

### 2.3 Exceção temporária para teste interno com conta sintética — Q175, 15/11/2026

Exceção **explícita, temporária e documentada** ao ADR-019, válida **somente** para o teste interno da Play Store com conta sintética antes da VPS secundária existir (Q82, Q83):

- `RITMO_REQUIRE_WAL=false` apenas nesse ambiente
- Banco **descartável**, sem nenhum dado real
- Backup lógico diário no Cloudflare R2. Q221 (15/11/2026): retenção de 7 dias e uma restauração de prova em container limpo no primeiro backup. Q230 (16/11/2026): pelo backup S3 nativo do Coolify, conferindo que o `pg_dump` não usa `--no-acl`; a restauração de prova confirma GRANTs/RLS
- Banner "ambiente de teste" visível no app enquanto a exceção vigorar. Q213 (15/11/2026): ligado pela flag de build `EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT=1`; faixa fixa, não dispensável, "Ambiente de teste — os dados podem ser apagados"
- Q215 (15/11/2026): `RITMO_RECOVERY_QUARANTINE=false` apenas nesse ambiente, restrito a esta exceção e documentado junto dela; o procedimento de spec/13 §19 pressupõe dados recuperados que um banco descartável não tem

Roteiro operacional (variáveis, papéis, backup R2, restauração de prova e remoção): [ambiente de teste interno](../api/ops/ambiente-teste-interno.md).

A exceção é removida e o banco é **recriado** antes de qualquer dado real. Ela não aceita RPO zero, REQ-NFR-004 externo nem M1, e não autoriza desligar a barreira de WAL em nenhum outro ambiente. O gate do ADR-019 continua obrigatório para dados reais (Q83). Q214 (15/11/2026): ao recriar o banco, enquanto Pedro for o único testador, a instrução é limpar os dados/reinstalar com o build que remove a exceção; havendo outros testadores, a decisão é revista.

### Evidência operacional complementar — 03/10/2026

A [telemetria privada do primário](../api/ops/primary-telemetry.md) concretiza localmente saúde PG18/configuração síncrona/slot físico e ocupação dos filesystems dados/WAL. C consulta A por SSH restrito com chave/pin próprios e SQL operacional mínimo; não remove/avança slot nem emite WAL. Estados desconhecidos não resolvem alertas. Q42 mantém 60 s/duas coletas e disco 80/90%; retainedBytes não introduz quota/limite novo. O detector acompanha o ciclo mais antigo das coletas receptor/primário. [Prova local e limites](../docs/analises/2026-10-03-telemetria-do-primario.md). Escopo atual do pacote local 4B verificado; capacidade/instalação/alertas/independência/RPO/RTO reais permanecem gates de 4A/4C/4D.

## 3. Observabilidade

- **Sentry** para crash e erro (Q166): SaaS na região UE (`de.sentry.io`, plano gratuito de 5 mil eventos/mês), no app e no backend. `sendDefaultPii=false` e `beforeSend` removendo títulos, e-mail e corpos de requisição; breadcrumb das últimas ações sem conteúdo. Ligado por padrão sob legítimo interesse e desligável em Ajustes
- **PostHog** para produto (Q167): PostHog Cloud UE, somente com opt-in (REQ-NFR-003), com os eventos mínimos: `app_opened`, `onboarding_completed`, `habit_created`, `log_created` (com `source`), `task_completed`, `assistant_invoked`, `assistant_action_confirmed`, `assistant_action_reverted`, `level_up`, `streak_broken`, `sync_failed`
- Dashboard semanal de custo de IA (REQ-IA-016)
- Nenhum evento carrega título de tarefa, de hábito ou conteúdo de transcrição
- **Primeiro teste interno sem Sentry e sem PostHog (Q93).** Os dois entram na fatia de acabamento (10.9). Até lá, crashes são acompanhados pelo Android vitals do Play Console
- **Aplicado em 29/12/2026 (Sentry, primeira parte):** erros de JavaScript no app e falhas inesperadas da API, montados a partir de uma lista do que pode sair; opção em Ajustes por instalação (Q354); sem endereço configurado, nada é enviado. **Falta:** falhas nativas do Android (o relatório nativo não passa pelo filtro), sessões sem falha, *source maps* e o ensaio com o Sentry de verdade. Como ligar e o que é enviado: [relatórios de erro](../api/ops/relatorios-de-erro.md)

## 4. Segurança

- **Isolamento por usuário em três camadas** — filtro no repositório, RLS no Postgres, teste de vazamento por módulo. Ver `CLAUDE.md` §5 e spec/00 §10. Com backend próprio, esta é a superfície de risco número um
- JWT de acesso curto (15 min) + refresh rotacionado e revogável; tokens em `expo-secure-store`. Reuso de refresh já usado fora da janela de graça de 60 s revoga a sessão inteira (spec/13 §2, G262/G263)
- Senha com hash forte: argon2id com no mínimo m=19 MiB, t=2, p=1 (mínimo OWASP); hash com parâmetros menores é refeito no próximo login bem-sucedido. Login com e-mail desconhecido executa a mesma verificação contra um hash fixo, para o tempo de resposta não revelar se a conta existe. Nunca MD5, SHA, nem hash sem sal
- **Bucket4j** em todo endpoint exposto, com limite por `user_id` e por IP no login (defesa contra força bruta)
- Bean Validation em **toda** entrada de API. Nunca confiar no cliente
- Refresh token do Google Calendar cifrado em repouso com AES-256-GCM, chave `RITMO_CALENDAR_TOKEN_KEY` nos secrets do Coolify e prefixo de key id para rotação preguiçosa (spec/12 REQ-AGD-001, Q142)
- Chave própria de IA (BYOK) cifrada com AES-GCM no mesmo padrão; nunca volta ao app (spec/05 REQ-IA-019, Q160)
- TLS gerenciado pelo Coolify; HSTS ativo; porta do Postgres **não** exposta à internet
- Certificate pinning e SQLite local criptografado: fora do v1
- Dependências auditadas no CI (`pnpm audit` e `./gradlew dependencyCheckAnalyze`), build falha com vulnerabilidade alta

### 4.1 Rate limiting do primeiro marco — Q32, 30/09/2026

Valores iniciais aprovados, configuráveis por ambiente:

| Escopo | Capacidade e reposição | Identidade |
|---|---|---|
| Rotas autenticadas da API | 120/minuto | `user_id` do JWT validado, compartilhado entre aparelhos/rotas |
| Toda a API `/api/v1/` | 300/minuto | IP do peer, inclusive requisições inválidas/recusadas |
| Login | 10/minuto | IP |
| Cadastro | 5/minuto | IP |
| Solicitar recuperação | 3/15 minutos | IP, sem distinguir existência do e-mail |
| Confirmar recuperação | 10/minuto | IP |
| Refresh / revoke | 60/minuto cada | IP, buckets independentes |
| Avisos do Google Agenda (`POST /api/v1/agenda/google/notifications`, REQ-AGD-004a/Q141) | 120/minuto | IP. Valor inicial da issue 08 da Agenda (16/12/2026), a confirmar por Pedro antes de ligar o webhook |

Bucket4j usa capacidade inicial cheia e reposição contínua (greedy). Cada requisição custa um token; um push com até 50 operações continua sendo uma requisição. Requisições recusadas não alteram dados de domínio, credenciais ou recibos nem descartam fila. Cotas da API e do endpoint são cumulativas; trocar endereço/e-mail/dispositivo no corpo não cria orçamento novo. Rotas anônimas não inferem conta de campos enviados.

Excesso retorna HTTP 429, `rate_limited` e `Retry-After` em segundos inteiros arredondados para cima. Não dormir/bloquear a thread para esperar reposição. O app conserva intenções e segue o backoff existente. A resposta de recuperação continua uniforme para conta existente/inexistente.

Implementação inicial local em memória, uma instância de API conforme §9. Reinício de processo restaura a capacidade inicial; não representa quota persistente nem proteção distribuída. Armazenamento de buckets é limitado, sem evicção antecipada de dívida: pressão de cardinalidade recusa novas identidades com 503/Retry-After até haver espaço seguro. Bucket parado por um período inteiro ou já de volta à capacidade cheia não carrega dívida e pode sair. Endereço IPv6 conta pelo prefixo /64 (auditoria de 18/12/2026), para que um único bloco não crie milhares de identidades. Não gravar IP/credenciais/payload em logs/banco/memória durável.

Por padrão, cabeçalhos de IP encaminhado não são confiáveis: a origem é o peer TCP. Identificação por proxy depende de configuração explícita de peers confiáveis no recorte operacional antes da exposição externa. Não aceitar IP arbitrário de `X-Forwarded-For`, `Forwarded` ou campo do corpo. O [contrato local](../api/ops/proxy-tls.md) aceita um único literal XFF somente de peer TCP na allowlist exata, com sanitização obrigatória na borda; cabeçalhos ambíguos voltam ao peer. Encaminhamento genérico é recusado no startup.

**Cloudflare na borda (Q174, 15/11/2026).** A API lê `CF-Connecting-IP` **somente** quando a conexão vem de borda Cloudflare; de qualquer outra origem, o cabeçalho é ignorado e vale a regra acima. `RITMO_TRUSTED_PROXY_PEERS` continua existindo para o Traefik. Cadeia Cloudflare → Traefik → API (Q210 (15/11/2026)): como o peer TCP da API é sempre o Traefik, a API usa `CF-Connecting-IP` (literal único, normalizado) só quando o peer ∈ `RITMO_TRUSTED_PROXY_PEERS` **e** o único `X-Forwarded-For` ∈ `RITMO_CLOUDFLARE_RANGES`; senão, o comportamento atual. O Traefik não recebe `forwardedHeaders.trustedIPs`. Certificado de origem para SSL Full (strict): ACME Let's Encrypt gerenciado pelo Coolify, com HTTP-01 atravessando a Cloudflare na porta 80 liberada às faixas (Q211 (15/11/2026)). Teste de spoofing obrigatório: `CF-Connecting-IP` forjado vindo de peer fora das faixas não altera a identidade usada pelo rate limit. Implementação local de 15/11/2026: `ritmo.proxy.cloudflare-ranges` (vazio desliga; CIDR inválido impede o startup), contrato e provas em [proxy-tls](../api/ops/proxy-tls.md#cloudflare-na-frente-do-traefik-q174-q186-q210--15112026); prova pela Internet pendente da publicação.

**Faixas da Cloudflare (Q186, 15/11/2026).** A lista vem da configuração por ambiente `RITMO_CLOUDFLARE_RANGES`, a mesma lista usada pelo `cf-origin-lock`. Um check semanal compara a lista configurada com `cloudflare.com/ips` e alerta divergência, sem atualizar a configuração automaticamente. Q212 (15/11/2026): o check é um workflow agendado do GitHub Actions que compara `cloudflare.com/ips-v4|v6` com a lista versionada no repositório, fonte canônica das faixas (de onde Pedro copia para a configuração e o firewall), e falha com notificação do GitHub. Depende de um remoto GitHub, a criar por Pedro.

## 5. LGPD

O app trata **dado pessoal** e, com a Fase 2, passará a tratar **dado sensível de saúde** e financeiro. As obrigações abaixo valem desde o v1.

| Obrigação | Como cumprimos |
|---|---|
| Base legal | Consentimento (art. 7º, I) para uso do app e consentimento **separado e específico** para envio de conteúdo ao provedor de IA. Q229 (16/11/2026): execução de contrato (art. 7º, V) para conta e sincronização; legítimo interesse (art. 7º, IX) para relatórios de erro do Sentry (REQ-NFR-003, Q166) |
| Finalidade e minimização | Só coletamos o necessário para as funções descritas no PRD. Nada de coleta "por garantia" |
| Acesso e portabilidade | Exportação `ritmo-export-v1` em JSON gerada no servidor, formato em `docs/export-v1.md` (REQ-CTA-012, Q168) |
| Controlador e contato | Q219 (15/11/2026): controlador é Pedro, pessoa física; contato do titular `privacidade@phsdev.com` (caixa dedicada no MX Hostinger, criada por Pedro). Q226 (16/11/2026): nome declarado na política e nos termos, Pedro Henrique Rodrigues dos Santos |
| Eliminação | Exclusão de conta no app com efeitos imediatos e job diário `@Scheduled` de exclusão física em até 30 dias, monitorado pelo detector; backups PITR expiram em 30 dias, o que a política declara (REQ-CTA-011, Q169). Com backend próprio, o job é responsabilidade sua: precisa ter teste e monitoramento. Q220 (15/11/2026): no teste interno da Play, sem exclusão no app, a página estática `https://ritmo.phsdev.com/excluir-conta` instrui o pedido por e-mail, atendido manualmente; REQ-CTA-011 (exclusão no app) é obrigatório antes de qualquer faixa fechada ou aberta. Q227 (16/11/2026): pedidos por essa página são atendidos em até 15 dias. Implementação de 19/12/2026 (Q349–Q353): exclusão no app com senha e `EXCLUIR`, expurgo na primeira execução diária após a confirmação e registro mínimo sem dado pessoal ([spec/13 §23](13-contrato-primeiro-marco.md#23-exclusão-e-exportação-da-conta--q349q353-19122026), [spec/00 §12.12](00-modelo-de-dados.md#1212-exclusão-de-conta-e-expurgo--v32-19122026)). **Lacuna de monitoramento:** o detector externo (§2.2) não tem gancho para jobs internos da API; o job emite uma linha de status sem dado pessoal (`status`, contagens e `overdue`, contas excluídas há mais de 24 h ainda não expurgadas), que é o sinal a vigiar até o detector ganhar essa coleta (por exemplo, `overdue` pela telemetria do primário) |
| Transparência | Política de privacidade e termos em pt-BR, em linguagem simples, estáticos em `https://ritmo.phsdev.com/privacidade` e `/termos`, acessíveis dentro do app e antes do cadastro (no app, abertas via `expo-web-browser`, Q218 (15/11/2026)). Texto cobre o que está publicado e é revisado a cada fatia com subprocessador novo; o agente redige e Pedro aprova (Q92) |
| Subprocessadores | Listar explicitamente, com país de processamento: provedor de VPS e demais fornecedores de infraestrutura efetivamente usados; Google (Calendar e, quando o aparelho não tem modelo de fala pt-BR, reconhecimento de voz online, Q187); **todos os provedores de IA possíveis** — Anthropic, OpenAI, DeepSeek (China, com aviso explícito) e OpenRouter com os provedores para os quais roteia (spec/05 REQ-IA-021, Q164); Sentry (UE); PostHog (UE). Com chave própria, o provedor é contratado pelo usuário e a política de treino é a da conta dele (Q171) |
| Transferência internacional | Declarada, já que provedores de IA, Sentry, PostHog e parte da infraestrutura processam fora do Brasil |
| Incidente | Plano escrito de resposta e comunicação à ANPD e ao titular em `docs/ops/plano-de-incidente.md`; o agente redige e Pedro aprova (Q172) |
| Menores | O app **não** é destinado a menores de 18 anos no v1; declarado nos termos |
| Foro | Q228 (16/11/2026): os termos elegem o foro do domicílio do usuário, sob a lei brasileira (CDC e LGPD) |

**REQ-NFR-001** — Nenhum dado do usuário é usado para treinar modelo, nosso ou de terceiro. Isso é declarado na política e verificado na configuração de cada provedor do servidor (opt-out de treinamento; OpenRouter com `data_collection: "deny"`). Com chave própria (BYOK), a política de treino é a da conta do usuário no provedor; isso é avisado na tela BYOK e declarado na política (Q171).

**Reconhecimento de fala (Q187, 15/11/2026).** O app usa reconhecimento no aparelho (`requiresOnDeviceRecognition`) quando há modelo pt-BR instalado; nesse caso o áudio não sai do aparelho. Sem esse modelo, usa o reconhecimento online do Google, e a política declara o Google como possível subprocessador de voz (spec/05 REQ-IA-009).

**REQ-NFR-002** — Analytics não recebe conteúdo, apenas eventos e metadados.

**REQ-NFR-003 — Consentimento de analytics (Q167, 15/11/2026).** Telemetria de produto (PostHog) exige **opt-in explícito**, com recusa possível e sem penalidade. O pedido **não** fica no onboarding: aparece como card não bloqueante no Briefing a partir do 2º dia lógico distinto com o app aberto, e o controle permanente fica em Ajustes. Registrar em `users.analytics_consent_at`. Revogar apaga a pessoa no PostHog pela API. Crash reporting (Sentry) roda sob legítimo interesse por ser essencial à segurança do serviço, é declarado na política, ligado por padrão e desligável em Ajustes (Q166). Sem consentimento, **nenhum** evento de produto é enviado — nem anonimizado.

**Card de analytics (Q188, 15/11/2026).** "2º dia" é o 2º dia lógico distinto do perfil em que o app foi aberto. Dispensar com "Agora não" faz o card voltar uma única vez após 30 dias; depois disso, o consentimento fica só em Ajustes.

## 6. Acessibilidade

- Alvo de toque ≥ 44 pt
- Contraste mínimo WCAG AA (4,5:1 em texto normal)
- `accessibilityLabel` e `accessibilityRole` em todo controle
- Suporte a fonte grande do sistema sem quebra de layout até 200%
- Nada comunicado só por cor (hábito cumprido tem ícone, não só cor)
- Suporte a `prefers-reduced-motion`: celebrações viram estado estático
- VoiceOver e TalkBack testados nos fluxos de marcar hábito e concluir tarefa

## 7. Internacionalização

pt-BR apenas no v1, mas **sem string hardcoded**. Datas, números e plurais via `Intl`. Nenhuma concatenação de frase que impeça tradução futura.

## 8. Qualidade e entrega

**Ambientes de validação inicial (24/09/2026, entrevista R1-Q2):** iPhone 16e do Pedro para uso real e emulador Android como segundo cliente de teste. Esses ambientes devem comprovar a convergência da mesma conta. Versões dos sistemas e o caminho de build/distribuição serão definidos na preparação técnica.

- Cobertura mínima: **100%** em `features/*/domain/` e `core/sync/`; 60% no restante
- E2E no Maestro para: onboarding completo, criar e marcar hábito, criar e concluir tarefa, registro por voz, ciclo offline → online
- CI no GitHub Actions: app (typecheck, lint, teste) e API (`./gradlew check`, incluindo `ModularityTests`)
- Deploy da API pelo Coolify a partir do repositório; migrations Flyway aplicadas no start
- **Distribuição Android (Q82, Q88–Q90, Q173).** EAS Build com perfis `preview` (APK) e `production` (AAB); `eas submit` para a faixa de **teste interno** da Play Store, publicada assim que a API estiver em produção, com um build novo por fatia. Play App Signing com chave de upload gerada e guardada pelo EAS; o SHA-256 da chave de assinatura do app vai no `assetlinks.json`. `versionCode` com autoIncrement remoto do EAS; `version` semântica manual (0.2.0 = M1 publicado; minor por fatia). O build de produção não declara `SYSTEM_ALERT_WINDOW` nem permissões de armazenamento e não usa o `networkSecurityConfig` do harness (sem cleartext). O agente prepara rascunho da seção Segurança dos dados e da classificação de conteúdo; Pedro preenche no Play Console. Q216 (15/11/2026): o perfil `preview` usa o pacote `dev.ritmo.preview`, mesma origem, sem App Links verificados; o `assetlinks.json` lista só a chave de assinatura do app `dev.ritmo.app`. Decisão de Pedro em 12/12/2026 (sem número de questão atribuído): o perfil `development` gera um development client (`expo-dev-client`, build debug, APK interno) com o pacote `dev.ritmo.development`, que carrega o JavaScript do Metro e usa a mesma origem HTTPS exata do produto (`https://ritmo.phsdev.com`); não declara App Links verificados, não entra no `assetlinks.json`, não é publicado e mantém as permissões das ferramentas de depuração. Produto, `preview` e harnesses continuam sem o esquema `exp+ritmo` do launcher. Q217 (15/11/2026): `https://ritmo.phsdev.com/password-reset` aberto fora do app é página estática sem JavaScript ("abra este link no Android com o Ritmo instalado"); o fragmento com o token não é lido nem consumido
- TestFlight fica fora do M1, que é só Android (Q80)
- **Primeiro build Android (Q283, 06/12/2026).** O AAB de teste interno parte da `main` integrada. A política, os termos e os formulários da Play cobrem os dados e permissões das capacidades incluídas no build e são revistos se seu conteúdo mudar. Registrar o commit do build na [issue de envio](../.scratch/publicacao-android/issues/17-gerar-e-enviar-primeiro-build-interno.md).
- Feature flags simples por tabela de config remota, para desligar a IA sem publicar nova versão

## 9. Escala alvo

V1: 1 usuário, numa VPS. Arquitetura preparada para alguns milhares sem reescrita — Spring Modulith com fronteiras explícitas é justamente o que permite extrair um módulo depois, **se** um dia precisar. **Não otimize além disso.** Nenhum cache distribuído, nenhuma fila, nenhum microserviço, nenhum Kubernetes na Fase 1.


## Evidência de contenção e retomada — 02/10/2026

Recorte 1 local de REQ-NFR-004 concluído: quarentena, preparação de credenciais e retomada preservando SQLite/pendências comprovadas por HTTP/PostgreSQL/SMTP/SQLite reais. [Relatório e limites](../docs/analises/2026-10-02-contencao-e-retomada-operacional.md). Em quarentena, spec/13 §19 prevalece sobre a cobrança normal de quotas: resposta 503 antes dos filtros de requisição. Durabilidade pós-base/WAL, RPO/RTO medidos e operação externa continuam pendentes.

03/10/2026 — supervisão local 4B: [serviço/controle nativos](../api/ops/receiver-supervision.md) com inibição persistente, verificação de supervisor/filho/UID/cgroup/escritor e guarda exclusiva durante todo o freeze. [Ensaios reais e limites](../docs/analises/2026-10-03-supervisao-do-receptor-wal.md) cobrem reconexão/crash, perda do primário, Stop/Start/reboot, congelamento/restauração, impostor e erro de armazenamento. A agenda tem prova local no incremento seguinte; transporte/detector/proxy e todo o aceite externo continuam pendentes; REQ-NFR-004/M1 não estão encerrados.


03/10/2026 — agenda nativa local 4B: [pares service/timer e evidências privadas](../api/ops/linux-scheduling.md) executam jobs finitos por minuto, preservam exclusão/Persistent/boot e falhas/tentativas sem término até reconhecimento. Probe/detector verificam ausência de agenda e falha de execução, com regras Q42 e dedupe. [Ensaios e limites](../docs/analises/2026-10-03-agenda-operacional-linux.md). Transporte privado, vigilância do detector/canal, proxy/TLS, instalação e todo o aceite externo permanecem pendentes; REQ-NFR-004/M1 abertos.

03/10/2026 — proxy/TLS local 4B: [contrato](../api/ops/proxy-tls.md), [fragmentos/ativação](../api/ops/proxy-activation.md) e [evidência](../docs/analises/2026-10-03-proxy-tls-e-origem-confiavel.md). TLS 1.2/1.3, HSTS, redirecionamento, quotas independentes, spoofing, peer privado não confiável, indisponibilidade/quarentena e configuração inválida ensaiados com proxy/JAR/PG/clientes reais. Artefatos não configuram a VPS. Telemetria de disco/slot primário, fornecedores/canal alternativo, implantação e RPO/RTO/aceite reais permanecem pendentes; 4B/REQ-NFR-004/M1 abertos.

20/10/2026 — [Desempenho instrumentado](../docs/analises/2026-10-20-desempenho-instrumentado-m1.md). Rodada8/schema2 válida no AVD/API35/3GB:10 processos frios/20 alterações offline. Abertura: p95/máximo1091,88ms,10/10≤2s. Cards: p50 de883,51ms,0/10≤300ms. Feedback: p95 de135,03ms/máximo3014,37ms,0/20≤100ms. Origem de abertura/cards no launcher do próprio Android antes do Intent; PID ausente/novo e relógios correlacionados ao frame, sem incluir comunicação do ADB. Reinício/convergência independente10XP e restauração confirmados; recursos próprios fechados. Tipos/lint e249 testes app; check API85 executados/oito opt-in ignorados,13 operacionais/modularidade, zero falhas. Sete tentativas rejeitadas separadas; metas não relaxadas. Próximo: atribuir/reduzir latência do cumprimento, depois partida dos cards. AVD não aceita aparelho mediano físico/iPhone;06/M1 continuam abertos.
