Status: done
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

## Resultado

Concluída no código em 21/12/2026. Falta a prova em aparelho físico (lista no fim).

**Origem do registro**
- `habit.mark` aceita `assistant_text` e `assistant_voice` no contrato, no servidor (V38) e no app. `inputMode: "voice"` gera `assistant_voice`.
- A sessão web passou a recusar as duas origens. O push dela é validado pelo contrato nativo, então elas teriam passado; o teste mostrou isso. A origem `notification` já passava pela sessão web antes desta issue e continua passando, embora o contrato web não tenha `source`.

**Voz**
- `expo-speech-recognition` 58.2.0, versão exata. A 58.0.0 alinhou o pacote ao SDK 58, e o app de exemplo dele usa RN 0.88.1 e React 19.3.0. É um módulo da Expo Modules API, que funciona na nova arquitetura. O autolinking o encontra, e a configuração resolve em produto, prévia e desenvolvimento com `RECORD_AUDIO` e só os dois serviços do Google. A compilação nativa não foi feita aqui.
- O comportamento completo está em spec/05 §3.

**Checks**
- App: typecheck e lint verdes; 635 testes de domínio (634 passam, 1 já era pulado) e 26 suítes/166 testes de componente.
- API, só as classes afetadas: `ModularityTests`, `TasksMigrationTests`, `RuntimeTests` e `WebSessionTests` verdes; 23 dos 120 testes pulados, porque dependem de emulador ou navegador visível. O `./gradlew check` completo fica para depois do merge.
- `contracts/primeiro-marco/validate.py` não rodou: faltam `openapi_spec_validator` e `pglast` nesta máquina. Os exemplos foram conferidos contra os esquemas com `jsonschema`.

**Escolhas feitas aqui, sem decisão anterior**
- Escuta contínua enquanto o botão está pressionado, para uma pausa não encerrar a fala. Se o resultado final não vier em 3 s, vale o último parcial.
- O toque que pede a permissão ou mostra o aviso do Google não grava; a pessoa segura de novo.
- O aviso da voz online vale por conta e aparelho, em tabela local nova (`0014_voice_online_notice.sql`). Se outra branch também criar uma 0014, renumerar no merge.
- Online, só os serviços de voz do Google declarados no manifesto. Sem eles, a voz fica indisponível.
- Sair do app mantém o que já foi ouvido. Fechar a folha ou trocar de conta descarta.
- Apagar todo o texto e digitar de novo faz do pedido um pedido escrito.
- "Enviar" e "Criar como tarefa" ficam desligados enquanto o app ouve.
- Sem consentimento de IA, não há voz.
- A biblioteca cria um arquivo vazio no cache a cada uso, mesmo sem gravar; o app apaga.

**Pendente**
- Gerar de novo o app de desenvolvimento, porque há módulo nativo novo. Um app antigo continua funcionando, sem o botão de voz.
- No deploy, publicar o servidor antes do app e subir `min_supported_version` (Q262).
- Rever os formulários da Play antes do build com `RECORD_AUDIO`.
- iOS: sem voz, e os textos de permissão são os padrões da biblioteca.
- Só um aparelho físico prova: qualidade em pt-BR e números falados; modelo no aparelho e online em versões diferentes do Android; nível de áudio e escuta contínua com cada serviço do Google; segurar o botão dentro da folha que rola; TalkBack; o diálogo de permissão; e a meta de 6 s.
