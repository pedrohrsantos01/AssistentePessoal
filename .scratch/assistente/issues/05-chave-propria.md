Status: done
Blocked by: .scratch/assistente/issues/02-servidor.md, .scratch/assistente/issues/03-app.md, .scratch/assistente/issues/08-provedor-reserva.md

# 05 — Chave própria (BYOK) e uso do dia em Ajustes

Specs: spec/05 REQ-IA-019, 020, 021 e 015, §6 e §10 (itens 10 e 11), spec/00 §13.5 (`ai_provider_credentials`, Q183), spec/01 §3 (Ajustes → Assistente), spec/07 (REQ-NFR-001), ADR-023.

## Regras fechadas

- Endpoints online próprios, nunca pela fila de sync: ler o estado (provedor, modelo, últimos 4), listar modelos, salvar e remover. A chave entra uma vez e nunca volta, nem em log, erro, exportação, feed ou snapshot.
- Cifra AES-256-GCM no formato do `TokenCipher` da Agenda, com `RITMO_AI_CREDENTIAL_KEY` (não reusar a da Agenda). Extraia a cifra para `shared` em vez de copiar; o comportamento da Agenda não muda. Sem essa variável, a chave própria fica indisponível com aviso claro, e o resto funciona.
- Provedores: os presets de `ProviderPreset`, OpenRouter como padrão. O endereço é sempre o do preset: a pessoa não escolhe URL (evita SSRF).
- Modelos por `GET /models` do provedor, só os que declaram suporte a tools quando o provedor informa isso. Ao salvar, um teste real de tool; falhou, nada é gravado e a mensagem diz se foi a chave ou o modelo.
- Com chave própria: sem cota de 50 (o limite de abuso continua, também para listar e testar), `quota` nula no status, **sem provedor reserva** e sem cair para o provedor do servidor. Chave recusada, sem saldo ou modelo sem tools: erro próprio que aponta Ajustes → Assistente.
- O consentimento segue a regra do conjunto (REQ-IA-023): salvar ou remover a chave muda os provedores efetivos, e uma empresa nova pede consentimento.
- `assistant_actions` registra o provedor e o modelo da pessoa.
- Excluir a conta apaga a chave na hora, não só no expurgo.
- Tela em Ajustes → Assistente: provedor, chave (campo oculto), modelo, últimos 4, "Remover chave", aviso de que o treino segue a conta da pessoa no provedor, aviso da China no DeepSeek, e o uso de IA do dia.

Migration reservada: V36.

Atualize: contrato e exemplos, specs 00/05/13, `api/ops/assistente-provedor.md` e `api/deploy/.env.example`.

## Resultado

Concluída em 21/12/2026, no contrato, no servidor e no app. Checks: 126 testes da API nas classes afetadas (mais 1 pulado, o que chama provedor real); no app, typecheck, lint, 604 testes de domínio (mais 1 já pulado) e 164 de componente. O `./gradlew check` completo fica para depois do merge.

- **Contrato:** `GET`, `PUT` e `DELETE /ai/credential`, `POST /ai/credential/models` e cinco códigos de erro novos (spec/13 §24).
- **Servidor:** V36 com `ai_provider_credentials`; cifra extraída para `shared/SecretCipher`, com a Agenda igual; provedor da pessoa sem cota, sem reserva e sem a chave do servidor; chave apagada na exclusão da conta.
- **App:** Ajustes → Assistente mostra o uso do dia e abre a tela "Chave própria". A chave digitada só existe no campo da tela e some depois de salvar ou ao sair.

Escolhas feitas aqui, sem decisão anterior:
- Com a chave já salva, dá para trocar só o modelo sem colar a chave de novo.
- A chave digitada vai no pedido da lista de modelos e de novo ao salvar; o servidor só a guarda depois do teste.
- Conta sem saldo e limite do provedor são o mesmo erro (`ai_key_quota`), porque os provedores nem sempre distinguem.
- O teste ao salvar usa uma tool de mentira, sem dado da pessoa, e não exige consentimento.
- Se o modelo recusa o esforço ou o esquema estrito do preset, o servidor repete uma vez sem essas opções, com o mesmo modelo e no mesmo tempo total.
- Chave gravada que o servidor não consegue abrir deixa o assistente indisponível para a conta, até a pessoa remover ou trocar a chave.
- Com chave própria, a tela não mostra contagem de uso, porque não há limite diário.
- Falta de crédito (HTTP 402, ou o 400 de saldo da Anthropic) também passou a contar como falta de crédito no provedor do servidor, que então cede ao reserva.
- A lista mostra até 30 modelos por vez, com busca por nome.

Pendente:
- Chamada a provedor real, com chave de verdade, nos quatro provedores.
- Prova visual no Android (emulador não aberto nesta tarefa).
- `RITMO_AI_CREDENTIAL_KEY` no Coolify, por Pedro (roteiro em `api/ops/assistente-provedor.md`).
- `validation-result.json` do contrato sem regeneração, como nas issues anteriores.
