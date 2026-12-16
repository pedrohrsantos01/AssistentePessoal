# 05 · Revogação e reconexão

Status: ready-for-agent
Blocked by: 03-eventos-e-aba-agenda.md

Origem: REQ-AGD-005; spec/12 §8 casos 5 e 7.

## Escopo

Renovação automática do access token. Revogação na conta Google (`invalid_grant`) leva a `disconnected`: o card some do Briefing e aparece aviso não bloqueante com "Reconectar". Erro transitório do Google não desconecta; vira `error` com nova tentativa. Nunca falha silenciosa.

## Critérios de aceite

- O Google simulado cobre renovação, revogação e indisponibilidade.
- Reconectar preserva a seleção anterior quando a conta Google é a mesma.
- Checks completos.
