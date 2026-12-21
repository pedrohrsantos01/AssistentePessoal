Status: ready-for-agent
Blocked by: .scratch/assistente/issues/03-app.md

# 06 — Entrada por voz

Specs: spec/05 §3 (REQ-IA-007 a 011) e §10 (itens 6, 7 e 8), Q187/G107 (no aparelho), Q190/G110 (microfone no primeiro uso), spec/00 §3 e §13.1/13.2 (`source`), PRD §4 (métrica de voz).

## Regras fechadas

- `expo-speech-recognition` na versão compatível com o Expo SDK 58. Sem áudio para o servidor do Ritmo e sem gravar arquivo.
- Segurar para falar, com nível de áudio visível e limite de 30 s. Com leitor de tela, o mesmo botão alterna entre começar e parar.
- `pt-BR`. Usa `requiresOnDeviceRecognition` quando o modelo pt-BR está instalado; senão, o reconhecimento online do Google. Antes do primeiro uso online, o app diz que a voz vai para o Google.
- O texto reconhecido aparece no campo, editável, e só segue quando a pessoa toca em "Enviar" (REQ-IA-008). Texto que já estava no campo não se perde.
- Permissão de microfone só no primeiro toque em falar. Negada, silêncio, ruído ou reconhecimento indisponível: mensagem curta e o campo de texto pronto.
- Sair do app ou fechar a folha para a gravação.
- Sem internet e sem modelo no aparelho, a voz fica indisponível com aviso; o texto offline segue como está.
- O pedido leva `inputMode: "voice"` quando o texto veio da voz, mesmo editado.
- O tempo da issue 03 (`tapToSavedMs`) já conta do toque no assistente até salvar.
- **Origem do registro**: `habit.mark` passa a aceitar `source` `assistant_text` e `assistant_voice` (contrato, servidor, app), para medir a meta do PRD. Os demais registros já ficam ligados ao pedido por `assistant_actions` (`input_mode` + entidade).

Migration reservada: V38.

O reconhecimento fica atrás de uma interface em `app/src/core/`, para os testes usarem um falso. Módulo nativo novo: precisa gerar o app de desenvolvimento de novo.

Atualize: contrato e exemplos, specs 00/05/13 se mudar algo.
