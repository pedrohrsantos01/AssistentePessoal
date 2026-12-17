# 08 · Webhook do Google

Status: done (desligado até o HTTPS de produção)
Blocked by: 06-jornada-android.md; publicação da API com HTTPS (`.scratch/publicacao-android/issues/15-publicar-api-e-site-no-coolify.md`) só para ligar

Origem: REQ-AGD-004, 004a; Q141.

## Escopo

Canal `watch` renovado 24 h antes de vencer; `POST /api/v1/agenda/google/notifications` validando `X-Goog-Channel-Token` contra o hash do segredo do canal, com rate limit Bucket4j. Sem canal ativo, segue o polling de 15 minutos.

Decisão de Pedro (16/12/2026, opção a do bloqueio): implementar agora, desligado até a publicação, com **um canal por calendário escolhido**. No Google o canal de eventos é por calendário (`events.watch`); o "canal por conta" do spec só avisaria mudanças na lista de calendários. Migration V29 e spec/00 e spec/12 atualizados no mesmo commit.

## Resultado (16/12/2026)

- **Modelo (V29):** as colunas `watch_*` saem de `calendar_accounts` e vão para `calendars`, com `watch_resource_id`, que o Google pede para fechar um canal. O CHECK da conexão removida foi refeito sem elas. Um calendário removido não guarda canal.
- **Canais:**
  - O ciclo de atualização abre o canal de cada calendário selecionado e troca por um novo o que vence em menos de 24 h; o antigo é fechado.
  - Desmarcar fecha o canal no ciclo seguinte. Desconectar fecha os canais antes de revogar o token. Reconectar a mesma conta troca os canais da autorização anterior.
  - A gravação só acontece sobre o canal que o ciclo leu. Se outra atualização chegou antes, o canal novo é fechado.
  - Um calendário que recusa canal fica no polling, sem `error`.
- **Rota:**
  - `POST /api/v1/agenda/google/notifications` não exige sessão nem cabeçalhos do protocolo.
  - O id do canal leva o id da conta e 16 bytes aleatórios, então a consulta roda na transação da conta, com RLS.
  - O token é comparado com o SHA-256 guardado, e o recurso também é conferido.
  - Aceito: 204. A mensagem `sync` não lê nada. Um aviso de mudança pede uma atualização da conta, juntada a outra que já esteja na fila.
  - Qualquer outra coisa: 404 sem efeito.
- **Rate limit:** `RITMO_RATE_GOOGLE_NOTIFICATIONS`, 120 por minuto por endereço, além do limite geral por IP.
- **Desligado:** `RITMO_AGENDA_WEBHOOK_URL` vazio é o padrão. Com ele vazio, nenhum canal abre, e os que estiverem abertos são fechados. Endereço que não seja `https://` impede o start.
- **Polling:** continua para todas as contas. O Google avisa que parte das notificações se perde e que o app deve sincronizar mesmo sem elas.
- **Testes:**
  - `AgendaConnectionTests` roda com o webhook ligado e tem dois testes novos:
    - aviso que atualiza sem o ciclo, segredo só como hash, `sync` sem leitura, e recusas de token, recurso, canal desconhecido ou malformado, cabeçalhos faltando e canal de A apresentado como conta de B;
    - canais seguindo a seleção, calendário que recusa canal, renovação com menos de 24 h, reconexão e desconexão fechando tudo.
  - `RateLimitTests` ganhou o limite próprio da rota.
  - O Google simulado ganhou `events.watch` e `channels.stop`.
- **Docs:** roteiro `api/ops/google-agenda.md` (variável, cuidados antes de ligar, passo 7 do aceite), `api/ops/rate-limits.md`, spec/07 §4.1, contrato OpenAPI.

### Limites

- Não foi ligado de verdade: o Google só envia avisos para HTTPS com certificado válido. Ligar e conferir é o passo 7 do roteiro, depois da issue 15 da publicação.
- O limite de 120 avisos por minuto é um valor inicial meu, a confirmar por Pedro antes de ligar.
- O Google simulado não envia avisos sozinho. Os testes enviam os avisos como o Google enviaria.
- Um calendário que recusa canal é tentado de novo a cada ciclo, com um log `info`.
