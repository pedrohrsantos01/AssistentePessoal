# 07 — Aceite Android visível, screenshots e Definition of Done

Status: ready-for-agent
Blocked by: .scratch/fatia-08-notificacoes/issues/04-lembretes-de-tarefa-ponta-a-ponta.md, .scratch/fatia-08-notificacoes/issues/05-lembretes-de-habito-ponta-a-ponta.md, .scratch/fatia-08-notificacoes/issues/06-acao-rapida-pela-notificacao.md

Em 26/11/2026 Pedro autorizou validar os lembretes das issues 04 e 05 no emulador e adiou a ação rápida. O roteiro de lembretes pode ser executado antes da issue 06. O aceite integral da Fatia 8 conserva a dependência listada acima.

## Problema e resultado

Fechar a fatia 8 com a jornada real no emulador visível, revisão independente e DoD completo (CLAUDE §7, G4).

## Escopo

- Ampliar `scripts/verify-android-journey.ps1` com: tarefa com prazo → sheet → permissão → lembrete recebido; toggle desliga; hábito com horário → lembrete; marcar cancela o do dia; ação rápida na rota escolhida; negação da permissão em instalação limpa (aviso uma vez, item em Ajustes); offline → sync com cliente independente sem XP duplicado.
- Emulador e acompanhamento visíveis, abertos só durante o teste e encerrados ao fim, inclusive em falha; preservar processos preexistentes (CLAUDE §6).
- Screenshots: sheet explicativo, aviso de negação, item de Ajustes, toggle, horários do hábito, notificações na bandeja (individual e agrupada).
- Revisão independente contra spec/02, spec/03 e este plano.
- Relatório `docs/analises/AAAA-MM-DD-fatia-08-notificacoes.md`; `## Resultado` nas issues.

## Aceite

- Todos os itens de [spec.md §9](../spec.md) com evidência.
- TalkBack lê os controles novos; alvo ≥ 44 pt.
- `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check` verdes, sem warning novo; `ModularityTests` verde.
- Nenhuma lacuna nova resolvida silenciosamente; Pedro valida no aparelho ao fim (G4).

## Arquivos prováveis

`scripts/verify-android-journey.ps1`, `app/test/integration/android-notifications.test.ts`, `docs/analises/*-fatia-08-notificacoes.md`, `.scratch/fatia-08-notificacoes/issues/*.md`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test
cd api && ./gradlew check
pwsh scripts/verify-android-journey.ps1 -Suite notifications -FreshTestInstall
```

## Resultado

Concluída: não. O roteiro de lembretes usa um pacote descartável próprio e cobre permissão, Ajustes, horários, bandeja Android, toque e cumprimento offline com sincronização. O ADB do Windows ficou inacessível pela sessão WSL e a jornada aguarda um ambiente com acesso ao emulador visível. A ação rápida aguarda Q109. [Relatório da fatia](../../../docs/analises/2026-11-26-fatia-08-notificacoes.md).

Atualização em 17/12/2026: o roteiro de lembretes rodou e passou no emulador visível de Pedro (`emulator-5560`, Android 15, túnel SSH para a VPS), com instalação limpa de `dev.ritmo.notificationsjourney` no Expo SDK 58. As três etapas passaram: permissão e toggle; lembrete de tarefa na bandeja e toque; lembrete de hábito, Briefing e cumprimento offline convergindo. Antes, a busca de campo do roteiro passou a preferir o nó cuja descrição de acessibilidade é o próprio rótulo, a mesma correção da jornada da Agenda. Evidências: [`docs/design/evidencias/2026-12-17/notificacoes-android`](../../../docs/design/evidencias/2026-12-17/notificacoes-android/). Continuam pendentes a ação rápida (Q109), a leitura pelo TalkBack e a validação de Pedro no aparelho físico.
