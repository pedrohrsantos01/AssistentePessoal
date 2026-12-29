# Cidade neon: telas da Fase 1

Versão nova das telas, adotada por Pedro em 29/12/2026. Atualiza o protótipo do Claude Design (arquivos `Ritmo-*.dc.html` na pasta acima, que ficam guardados para comparação).

- `App-Completo.html`: o app navegável. É a referência para toques, movimento e situações.
- `paper/`: 67 telas paradas, uma por arquivo, no formato que o Paper importa. O número indica a área: 1 Entrada, 2 Hoje, 3 Tarefas, 4 Hábitos, 5 Agenda, 6 Assistente, 7 Você.
- `telas.cjs`: a lista das telas e como chegar a cada uma.
- `para-paper.cjs`: gera a pasta `paper/`. Uso: `node para-paper.cjs` (tudo) ou `node para-paper.cjs 2,3` (só Hoje e Tarefas).

Nomes, textos e compromissos são de exemplo. "Outro Nível" é nome provisório.

A Fase 2A (notícias e futebol) existe só no protótipo antigo e não foi redesenhada: é escopo futuro.

Os fontes que montam o `App-Completo.html` estão em `docs/marketing/marca/prototipo-app-completo-2026-12-29/`, pasta fora do Git.

O fluxo de trabalho está em [docs/design/fluxo-de-telas.md](../../docs/design/fluxo-de-telas.md).
