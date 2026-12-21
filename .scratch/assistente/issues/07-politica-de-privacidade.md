Status: ready-for-human
Blocked by: .scratch/assistente/issues/02-servidor.md

# 07 — Política de privacidade: IA, voz e Agenda

Rascunho do agente; Pedro aprova antes de publicar (Q92). Specs: spec/07 §5, REQ-IA-021, Q171, Q187.

## Resultado

Rascunho em `site/privacidade/index.html` (versão de 21/12/2026) e fontes em `docs/ops/publicacao-android/rastreio-politica.md`. Cobre assistente, voz, chave própria e também a Agenda do Google, que já estava na `main` e ainda não aparecia na política.

- Publicar só junto da versão do app que traz esses recursos, com as issues 04, 05 e 06 mescladas.
- Os termos dos provedores foram conferidos por busca, não lidos por inteiro. Ler os textos atuais antes de aprovar.
- **DeepSeek:** os termos da API não garantem que o conteúdo fique fora do treinamento, o que contraria o REQ-NFR-001 como provedor do servidor. Registrado em `api/ops/assistente-provedor.md`.
- O formulário de segurança de dados da Play tem um rascunho com as mudanças em `docs/ops/publicacao-android/play-formularios.md` §1.2; os itens "a confirmar" dependem do Console.
