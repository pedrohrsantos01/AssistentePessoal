# 15 · Banner de troca de fuso no Briefing

Status: done
Blocked by: none

Origem: [REQ-HAB-011](../../../specs/02-habitos.md#req-hab-011--mudança-de-fuso-horário), Q137, Q179, Q307 (fatia de acabamento) e Q327–Q330 ([rodada 23](../../fase1-fatias/lacunas.md)).

## Escopo

Mostrar no Briefing, depois do onboarding, um banner quando o fuso do aparelho difere do fuso do perfil, com "Atualizar" e "Manter". Sem mudança na API nem no schema do servidor; a troca usa o mesmo comando de Ajustes (`profile.setOnboarding`).

## Critérios de aceite

- O fuso do aparelho é lido ao abrir o app e ao voltar do segundo plano, não continuamente (Q329, spec/02 caso 14).
- O banner só aparece depois do onboarding, com a conta gravável, e compara o identificador IANA do fuso (Q330).
- "Atualizar" troca só o fuso, mantém a hora de início do dia, funciona offline e mostra o aviso do registro retroativo (Q327, Q330). Dias já registrados não mudam.
- "Manter" guarda o fuso recusado só nesta instalação, sem sincronizar; outro fuso volta a perguntar (Q179). Quando o aparelho volta ao fuso do perfil, a marca é apagada (Q328).
- Migration local da instalação e `specs/00` no mesmo commit.

## Resultado

Implementação e jornada Android concluídas em 16/12/2026.

- Migration da instalação `0003_timezone_prompt.sql`: `timezone_prompt.kept_timezone`, só no aparelho. Sem mudança na API, no contrato ou no schema do servidor.
- App: o fuso do aparelho é lido ao abrir o app e ao voltar do segundo plano; o card do Briefing fica acima dos outros; "Atualizar" envia o mesmo `profile.setOnboarding` de Ajustes, com a hora de início do dia mantida.
- Testes novos: regra pura (`timezone-change.test.ts`), persistência da marca (`timezone-preferences.test.ts`) e tela (`timezone-banner.test.tsx`).
- Jornada Android: `app/test/integration/android-timezone-banner.test.ts`, por `RuntimeTests.androidTimezoneBannerJourneyAsksKeepsAndUpdatesTheProfileZone`, no Pixel_9 (API 35) com a API descartável na VPS. O fuso do emulador muda por `service call alarm 3` e volta ao original no fim. As sete fases passaram: mesmo fuso sem banner, viagem detectada na volta ao primeiro plano, "Manter" offline mantido após voltar e reiniciar, outro fuso volta a perguntar, volta para casa apaga a marca e a abertura do zero pergunta de novo, "Atualizar" offline e sincronização. Botões com 44 dp ou mais. [Capturas](../../../docs/design/evidencias/2026-12-16/fuso-android).
- Checks: `pnpm typecheck`, `pnpm lint` e `pnpm test` (487 testes de domínio, 486 aprovados e 1 ignorado; 118 de componente). `./gradlew check`: 245 testes Java, nenhuma falha, 23 condicionados a emulador ou navegador e não executados nessa rodada.

Limites:

- O fuso aparece como identificador IANA (`Asia/Tokyo`), como em Ajustes, e não traduzido como no exemplo de Q330.
- A comparação é pelo identificador. Nos testes em Node, nomes sinônimos (`Brazil/East` e `America/Sao_Paulo`) contam como o mesmo fuso; no Android isso não foi verificado, e um sinônimo pode mostrar o banner sem necessidade.
- Não houve teste em aparelho físico nem com troca de fuso real por rede de celular.
