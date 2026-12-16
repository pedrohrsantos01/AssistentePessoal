# 05 · Revogação e reconexão

Status: done
Blocked by: 03-eventos-e-aba-agenda.md

Origem: REQ-AGD-005; spec/12 §8 casos 5 e 7.

## Escopo

Renovação automática do access token. Revogação na conta Google (`invalid_grant`) leva a `disconnected`: o card some do Briefing e aparece aviso não bloqueante com "Reconectar". Erro transitório do Google não desconecta; vira `error` com nova tentativa. Nunca falha silenciosa.

## Critérios de aceite

- O Google simulado cobre renovação, revogação e indisponibilidade.
- Reconectar preserva a seleção anterior quando a conta Google é a mesma.
- Checks completos.

## Resultado (16/12/2026)

- **Servidor:**
  - A renovação do access token acontece a cada ciclo.
  - Na renovação, só `invalid_grant` marca a conta `disconnected`. `invalid_client`, 5xx, 429 e falhas de rede não desconectam.
  - Falha na renovação transitória, na lista de calendários ou em algum calendário marca `error`. O próximo ciclo completo volta a `active`.
  - Cada transição publica `calendarAccount` no feed, sob o lock da conta. `disconnected` só sai por reconexão ou desconexão, e a conta sai do polling.
  - Reconectar a mesma conta Google reativa a linha existente e preserva a seleção e os eventos.
- **App:**
  - Com `disconnected`, o card "Agenda de hoje" sai do Briefing. Em seu lugar entra o aviso `agenda.reconnect` com "Reconectar"; ele não bloqueia o resto e mostra o resultado da tentativa, como "sem conexão".
  - A aba Agenda mantém o cache legível, com o aviso no topo.
  - Ajustes mostra "Reconectar" e "Desconectar".
  - Com `error`, a aba e Ajustes dizem que o Ritmo tenta de novo sozinho.
- **Testes:**
  - API, com Google simulado:
    - renovação com access tokens expirados;
    - indisponibilidade (503) virando `error` e voltando a `active`, sem perder o cache;
    - `invalid_client` sem desconexão;
    - revogação (`invalid_grant`) virando `disconnected`, sem novas chamadas ao Google;
    - reconexão da mesma conta preservando seleção, ids e eventos.
  - Componente: aviso no Briefing (offline, reconexão, volta do card), aba Agenda com cache e erro transitório, e Ajustes.
  - Os testes da API agora esperam a fila de atualizações em segundo plano depois de conectar ou selecionar. Antes, uma atualização atrasada podia publicar um evento antes do cursor do teste da janela.

### Limites

- O aviso de revogação não tem "Fechar": some ao reconectar ou ao desconectar em Ajustes. Isso segue "aviso não-bloqueante com botão de reconectar".
- O caso 7 de §8 (canal `watch` expirado) depende do webhook da issue 08. Até lá, o polling de 15 minutos é o único caminho.
- Não rodou no Android (issue 06).
