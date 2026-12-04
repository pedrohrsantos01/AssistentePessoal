# 10 — Rascunhar Segurança dos dados e classificação de conteúdo

Status: ready-for-human
Blocked by: none

Origem: Q93, Q173.

## Escopo

- `docs/ops/publicacao-android/play-formularios.md` com respostas propostas e justificativa rastreável ao código:
  - **Segurança dos dados**: coleta de e-mail (gerenciamento de conta), nome exibido (funcionalidade), conteúdo do usuário (hábitos/registros, funcionalidade), dados de crash do Android vitals (coletados pelo Google, conferir se declaráveis); sem compartilhamento com terceiros para publicidade; criptografia em trânsito (HTTPS obrigatório); exclusão: URL `https://ritmo.phsdev.com/excluir-conta` com pedido por e-mail na faixa interna; no app (REQ-CTA-011) antes de faixa fechada/aberta (Q220 (15/11/2026)); sem analytics/IA/localização/contatos/áudio.
  - **Classificação de conteúdo (IARC)**: categoria utilidade/produtividade; sem violência, sexo, linguagem, drogas, apostas; sem interação entre usuários nem conteúdo gerado compartilhado; sem compras; sem localização.
  - **Público-alvo**: 18+ (termos); **anúncios**: não; **acesso ao app** para revisão: conta de teste sintética (credencial só no cofre).
- Marcar cada item "a confirmar no Console" quando a pergunta do formulário não puder ser verificada pelo agente.

## Critérios de aceite

- Nenhuma resposta contradiz política (04) ou manifesto (01).
- Pedro revisa e registra aprovação em `## Comments`.

## Arquivos

`docs/ops/publicacao-android/play-formularios.md` (novo).

## Resultado

Concluída: rascunho entregue, aguardando revisão de Pedro (16/11/2026, commit 7dd6ac7)

`docs/ops/publicacao-android/play-formularios.md`: Segurança dos dados (e-mail, nome, conteúdo do usuário, identificador técnico de sessão; IP efêmero; crashes do Android vitals), criptografia em trânsito, URL de exclusão, IARC, público 18+, anúncios, acesso ao app com conta sintética só no cofre. Itens não verificáveis marcados "a confirmar no Console". Coerente com a política (04) e o manifesto (01).

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Continua `ready-for-agent`.
