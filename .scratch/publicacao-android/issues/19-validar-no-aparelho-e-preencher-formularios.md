# 19 — Validar no aparelho e preencher formulários da Play

Status: ready-for-human
Blocked by: 10-rascunhar-seguranca-dos-dados-e-classificacao.md; 17-gerar-e-enviar-primeiro-build-interno.md; 18-verificar-publicacao-externa.md

Origem: Q82, Q89, Q93, Q173, Q175; aceite ponta a ponta de [aceite-m1/03](../../aceite-m1/issues/03-integrar-recuperacao-nativa-android.md).

## Critérios de aceite

- Pedro instala `dev.ritmo.app` pela faixa interna no aparelho físico; banner "ambiente de teste" visível.
- `adb shell pm get-app-links dev.ritmo.app` mostra `ritmo.phsdev.com: verified`.
- Conta sintética: cadastro, primeiro hábito, marcar offline, sincronizar ao voltar; recuperação de senha por e-mail real abre o app com app encerrado e aberto.
- Pedro preenche Segurança dos dados, classificação, público-alvo e política (URL `/privacidade`) no Console com base em 10.
- Agente registra evidências (sem dados pessoais) e atualiza aceite-m1/03.

## Resultado

Concluída: não

## Comments
