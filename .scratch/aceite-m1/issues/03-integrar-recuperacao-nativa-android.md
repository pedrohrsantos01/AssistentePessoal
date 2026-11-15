# 03 — Entregar recuperação de senha pelo link no Android

Status: needs-info
Blocked by: 02-preparar-dominio-e-resend.md; ../../primeiro-marco/issues/03-integrar-prototipo.md

Origem: [spec/01](../../../specs/01-conta-e-onboarding.md), [contrato de e-mail](../../../api/ops/email-recovery.md) e [plano](../spec.md). Q65 revisou o cliente iPhone para PWA; a rota nativa iOS continua adiada e fica em entrega posterior. Esta tarefa mantém a recuperação nativa Android necessária ao aceite conjunto.

## Definições antes de implementar

Confirmar origem HTTPS, domínio de envio/remetente, application ID final e identidade de assinatura Android. Documentar entendimento e fronteiras de teste com Pedro. Package do harness e certificado de debug local não são identidades finais do produto.

## Critérios de aceite

- Configurar Android App Links para origem confirmada e comprovar associação do pacote/certificado instalado.
- Receber link com app encerrado e já aberto; respeitar parser de origem/caminho/fragmento existente, sem consumir token ao abrir ou expô-lo em logs.
- Pelo fluxo aprovado no protótipo, confirmar reset por HTTP; tratar link inválido/expirado/usado, indisponibilidade e quotas, sem criar sessão automaticamente.
- Provar revogação remota, nova autenticação e pendências locais preservadas/isoladas conforme contratos atuais.
- SMTP real, recebimento e abertura por mensagem exigem ambiente isolado preparado e autorização explícita para envio externo. Preparação/testes locais podem anteceder essa etapa.
- Checks integrais, evidência do build/aparelho e limites. Não publicar fallback web ou aprovar iPhone por inferência.

## Resultado

Concluída: não — parâmetros públicos e protótipo faltam; contratos HTTP/parser existem, integração OS/associação/fluxo real ainda não.

## Comments

08/10/2026 — Lacuna decomposta em recorte verificável; não autoriza implementar decisões abertas.

21/10/2026 — Q65 não dispensa a prova Android desta tarefa. No iPhone, recuperação por página HTTPS será validada na trilha PWA; Universal Links iOS ficam posteriores. A restrição antiga contra aprovar iPhone por inferência permanece: é necessária prova real Safari/Tela de Início, não apenas publicar uma página.

04/11/2026 — Q76=A e Q78=A: Pedro confirmou a origem `https://ritmo.phsdev.cloud`, o subdomínio de envio `mail.ritmo.phsdev.cloud`, o remetente `Ritmo <nao-responda@mail.ritmo.phsdev.cloud>` e o `applicationId` final `dev.ritmo.app` com keystore dedicado de release (e informou já possuir conta de desenvolvedor Android/Google Play). O preparo local dos intent filters de Android App Links e do gerador/validador de `/.well-known/assetlinks.json` pode avançar com essas identidades; o aceite ponta a ponta continua dependente do DNS/TLS público, do Resend verificado (`02-preparar-dominio-e-resend.md`) e do fingerprint SHA-256 do keystore de release instalado no aparelho/emulador.

14/11/2026 — Alinhamento documental: desde 05/11/2026 o domínio do Ritmo é phsdev.com (zona Cloudflare), não phsdev.cloud. Valores vigentes: origem `https://ritmo.phsdev.com`, envio `mail.ritmo.phsdev.com`, remetente `Ritmo <nao-responda@mail.ritmo.phsdev.com>`. Menções anteriores a phsdev.cloud nesta tarefa são histórico. [Registro](../../../docs/analises/2026-11-05-dominio-phsdev-com.md).

15/11/2026 — Q217 (15/11/2026) (G137): `https://ritmo.phsdev.com/password-reset` aberto fora do app (sem o Ritmo instalado ou no desktop) mostra uma página estática sem JavaScript, "abra este link no Android com o Ritmo instalado". A página não lê nem consome o fragmento com o token, não chama a API e não conclui a recuperação; por isso não é o "fallback web" vetado acima, que continua proibido (a recuperação só se completa no app, por App Link verificado). A página é servida pelo site estático da [publicação Android](../../publicacao-android/issues/05-servir-paginas-legais-e-assetlinks.md); o intent filter com `autoVerify` sobre o mesmo caminho continua levando ao app quando instalado.
