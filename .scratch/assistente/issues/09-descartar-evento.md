Status: done
Blocked by: .scratch/assistente/issues/04-criar-evento.md

# 09 — Descartar um evento que falhou

Pedido de Pedro em 22/12/2026. Regra em spec/12 (REQ-AGD-014b) e comando em spec/06 §8.1.

- "Descartar" ao lado de "Tentar de novo", no aviso da aba Agenda e do Briefing. Aparece também sem permissão de escrita e sem conta conectada, com confirmação antes.
- `event.discard` só tira um evento `failed`. Um evento `pending` ou já no Google não muda.
- Vale offline; os outros aparelhos recebem a remoção.
- Sem migration: usa `deleted_at`, que já existe.

Limite: um evento que falhou e já terminou não aparece no aviso, então não tem o botão. Ele sai sozinho 60 dias depois de terminar.
