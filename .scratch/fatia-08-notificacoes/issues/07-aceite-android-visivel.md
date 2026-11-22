# 07 — Aceite Android visível, screenshots e Definition of Done

Status: ready-for-agent
Blocked by: .scratch/fatia-08-notificacoes/issues/04-lembretes-de-tarefa-ponta-a-ponta.md, .scratch/fatia-08-notificacoes/issues/05-lembretes-de-habito-ponta-a-ponta.md, .scratch/fatia-08-notificacoes/issues/06-acao-rapida-pela-notificacao.md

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
pwsh scripts/verify-android-journey.ps1
```
