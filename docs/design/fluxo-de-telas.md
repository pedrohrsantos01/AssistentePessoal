# Fluxo de telas: primeiro o desenho, depois o código

Pedido de Pedro em 29/12/2026: toda tela é desenhada no Paper antes de ser implementada.

1. **Requisito.** Ler o spec do módulo. Só entram telas da fase atual.
2. **Desenho no Paper.** Ligar o Paper pelo [túnel](conexao-paper.md). Criar ou ajustar a tela, com os estados de vazio, carregando, erro e sem internet.
3. **Aprovação.** Pedro aprova a tela no Paper. Sem aprovação, não há código.
4. **Implementação.** Levar a tela ao app pelos tokens, com testes, uma tela por vez.
5. **Conferência.** Comparar o app com o desenho. Se algo mudou no código, o Paper é atualizado junto.

O ponto de partida é a pasta `Protótipos de assistente pessoal/cidade-neon-2026-12/`. Depois que as telas estiverem no Paper e aprovadas, o desenho de lá passa a valer. Movimento e toque continuam no protótipo navegável.

As diferenças entre o desenho e os requisitos foram aprovadas por Pedro em 29/12/2026 (Q365 a Q373, em `.scratch/fase1-fatias/lacunas.md` e nos specs 03, 04, 08 e 12).

Pendente, depois das telas aprovadas: atualizar `specs/11-design-system.md` e `PRODUCT.md`, que ainda apontam para o Ritmo-App antigo.
