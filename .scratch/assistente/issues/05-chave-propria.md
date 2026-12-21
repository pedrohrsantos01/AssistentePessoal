Status: ready-for-agent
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
