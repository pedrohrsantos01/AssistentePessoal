# 06 · Jornada Android com Google simulado

Status: done
Blocked by: 04-card-no-briefing.md; 05-revogacao-e-reconexao.md

Origem: REQ-AGD-005b, Q332.

## Escopo

Jornada visível no emulador contra a API descartável e o Google simulado: conectar pelo navegador, escolher calendários, ver a aba e o card, detalhe, offline com cache, troca de fuso do aparelho, revogação e reconexão, desconectar. Capturas em `docs/design/evidencias`.

## Andamento (16/12/2026)

O código da jornada está pronto. A execução no emulador acontece depois das issues seguintes, a pedido de Pedro.

- **API:** o Google simulado saiu do `AgendaConnectionTests` para `SimulatedGoogle`. Ele ganhou:
  - a página de consentimento no navegador, que concede como a conta Google configurada (`Permitir` e `Negar`);
  - os endpoints `/__control`, para o driver trocar a conta, acrescentar calendário e evento, revogar o acesso e simular indisponibilidade.

  `AgendaAndroidJourneyTests` sobe a API descartável com o Google simulado e polling de 3 s, e só roda com `RITMO_ANDROID_JOURNEY_SERIAL`. Um teste automático percorre a página de consentimento por HTTP até a conta conectada.
- **Driver:** `app/test/integration/android-agenda.test.ts` cobre o escopo desta issue em 11 etapas, com 12 capturas:
  - aba vazia, conexão pelo navegador e escolha de calendário;
  - card, aba e detalhe;
  - offline, fuso do aparelho (Tóquio e volta) e Google indisponível;
  - revogação, reconexão com a seleção preservada e desconexão.
- **APK:** é o de jornada do Expo SDK 58, com o R8 ligado. A execução também valida a migração no aparelho.

## Resultado (16/12/2026)

A jornada passou no emulador de Pedro (`emulator-5554`, via túnel SSH), com o APK de jornada do Expo SDK 58: `BUILD SUCCESSFUL` em 4 min 31 s, todas as etapas. Foram quatro execuções:

1. e 2. Falharam com `native_text_not_typed_E-mail`. O `find` do driver tocava o `TextView` da legenda "E-mail" em vez do campo. Agora ele prefere o nó cuja descrição de acessibilidade é o próprio rótulo (`findWhere` ganhou o parâmetro `prefer`).
3. Falhou com `google_consent_page_missing`: a primeira tela do Chrome cobria a página. Ela foi dispensada uma vez no emulador; não é defeito do app.
4. Passou.

As 13 capturas estão em `docs/design/evidencias/2026-12-16/agenda-android/`. Elas também entraram no [manual do usuário](../../../docs/manual/README.md).
