# Ligar o Paper do PC a este servidor

Decisão de Pedro em 29/12/2026: usar o Paper Desktop aberto no PC, por um túnel SSH, em vez do acesso pela nuvem (`https://mcp.paper.design`).

**Situação em 29/12/2026:** adiado por Pedro, porque a cota diária do Paper acabou. Túnel ainda não testado. Quando retomar, levar o protótipo inteiro (67 telas), por área e começando por Hoje.

O agente roda no servidor e o Paper roda no PC. O túnel parte do PC, porque o servidor não alcança o PC sozinho. Ele leva a porta 29979 do servidor até a mesma porta do PC, só no endereço interno (`127.0.0.1`), sem abrir nada para a internet.

## Toda vez que for usar

1. No PC, abrir o Paper Desktop **com um arquivo aberto**. Sem arquivo aberto, o endereço local não responde.
2. No PC, abrir o PowerShell e deixar esta janela aberta:

   ```powershell
   ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -R 127.0.0.1:29979:127.0.0.1:29979 dev@ENDERECO-DO-SERVIDOR
   ```

   É o mesmo endereço, usuário e chave que o Orca usa. Se der certo, nada aparece e a janela fica parada.
3. Avisar o agente, que confere a ligação antes de desenhar.

Para desligar, fechar a janela ou apertar Ctrl+C.

## No servidor

O Paper já está registrado no Claude Code deste projeto, só nesta máquina:

```bash
claude mcp add --transport http --scope local paper http://127.0.0.1:29979/mcp
```

Conferir a ligação:

```bash
claude mcp get paper
```

## Se não funcionar

| O que aparece | O que fazer |
|---|---|
| `remote port forwarding failed` | Já existe um túnel aberto. Fechar a janela antiga e tentar de novo. |
| `Permission denied` | O PowerShell não achou a chave. Acrescentar `-i CAMINHO-DA-CHAVE` ao comando. |
| Túnel aberto, mas o servidor não recebe resposta | Conferir se há um arquivo aberto no Paper e se ele está atualizado. |

## Cuidados

- Enquanto o túnel está aberto, qualquer programa deste servidor alcança o arquivo aberto no Paper. Abrir só durante o uso.
- As telas de exemplo não levam nome nem e-mail reais.
- O primeiro envio é só a tela Hoje, como teste. As outras vão por área depois que ela estiver certa.
- O endereço `127.0.0.1:29979` é o modo antigo do Paper, ainda mantido. Se sair do ar, voltar ao acesso pela nuvem. Fonte: <https://paper.design/docs/mcp> (lida em 29/12/2026).
