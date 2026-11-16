# Publicação Android — roteiros para Pedro

Trilha: [spec da publicação](../../../.scratch/publicacao-android/spec.md). Pedro executa toda configuração externa (CLAUDE.md §Infra, 24/10/2026); o agente prepara código, documentos e verificações somente leitura. Nenhum roteiro contém segredo, IP ou identificador privado: devolva ao agente apenas os valores públicos indicados em cada um.

| Ordem | Roteiro | Issue que executa | Desbloqueia |
|---|---|---|---|
| 1 | [EAS](eas.md) | 12 | 17 (build), `projectId` no config |
| 2 | [Play Console](play-console.md) | 13 | 16 (assetlinks), 17 |
| 3 | [Cloudflare](cloudflare.md) | 14 | 15, 18 |
| 4 | [Coolify](coolify.md) | 15 | 18, 19 |
| 5 | [assetlinks](assetlinks.md) | 13 → 16 | 18, 19 (App Links verificados) |
| 6 | [Caixa de privacidade e GitHub](privacidade-e-github.md) | 20 | publicação das páginas legais (04/05); check semanal (07) |
| — | Resend: [domínio e e-mail](../../../api/ops/domain-and-email-setup.md) | [aceite-m1/02](../../../.scratch/aceite-m1/issues/02-preparar-dominio-e-resend.md) | recuperação de senha real (19) |

Depois disso: issue 17 (`eas build --profile production` + `eas submit`), issue 18 (verificação externa pelo agente) e issue 19 (aparelho e formulários, com o [rascunho dos formulários](play-formularios.md)).

Ambiente de teste interno, exceção Q175 e backup R2: roteiro da issue 09 em `api/ops/ambiente-teste-interno.md` (outra frente da trilha).
