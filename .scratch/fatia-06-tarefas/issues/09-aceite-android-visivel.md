# 09 — Aceite Android visível, screenshots Q99 e Definition of Done

Status: ready-for-agent
Blocked by: .scratch/fatia-06-tarefas/issues/03-criar-listar-concluir-ponta-a-ponta.md, .scratch/fatia-06-tarefas/issues/04-edicao-subtarefas-etiquetas-exclusao.md, .scratch/fatia-06-tarefas/issues/05-busca-expressao-reordenacao-lote.md, .scratch/fatia-06-tarefas/issues/07-series-recorrentes-ponta-a-ponta.md, .scratch/fatia-06-tarefas/issues/08-desfazer-com-sucessora-e-concorrencia.md

## Problema e resultado

Fechar as fatias 6 e 7 com a jornada real no emulador Android visível, screenshots para aprovação de Pedro (Q99/G19), revisão independente e todos os itens do DoD (CLAUDE §7).

## Escopo

- Ampliar `scripts/verify-android-journey.ps1` e `app/test/integration/android-journey.test.ts` (ou teste irmão `android-tasks.test.ts`) com a jornada: criar pelo Briefing em 2 toques offline, reiniciar, concluir (XP), editar, subtarefa, etiqueta, excluir e desfazer em 5 s, busca com acento, recorrente diária concluída gerando a sucessora, pular, desfazer com sucessora intocada, voltar a rede e convergir com cliente independente.
- Emulador e acompanhamento visíveis, abertos só durante o teste e encerrados ao fim, inclusive em falha; preservar processos preexistentes (CLAUDE §6).
- Screenshots: lista (com Atrasadas), vazio, tudo concluído hoje, > 20 atrasadas, edição, Concluídas, etiquetas, diálogo de série, card do Briefing, nos estilos/modos de spec/11.
- Revisão independente (agente sem o contexto do implementador) contra spec/03 e este spec.
- Relatório em `docs/analises/AAAA-MM-DD-fatia-06-tarefas.md` com evidências e limites; `## Resultado` nas issues.

## Aceite

- Todos os itens do DoD de [spec.md §7](../spec.md#7-definition-of-done-claude-7) marcados com evidência.
- Jornada Android aprovada; TalkBack lê os controles novos (`accessibilityLabel`, alvo ≥ 44 pt).
- Pedro aprova os screenshots antes do merge (Q99).
- `pnpm typecheck && pnpm lint && pnpm test` e `./gradlew check` verdes, sem warning novo; `ModularityTests` verde.
- O comportamento entregue segue as decisões Q193–Q209 (15/11/2026); nenhuma lacuna nova resolvida silenciosamente.

## Arquivos prováveis

`scripts/verify-android-journey.ps1`, `app/test/integration/android-tasks.test.ts`, `app/harness/*` (se a jornada exigir controle novo), `docs/analises/*-fatia-06-tarefas.md`, `.scratch/fatia-06-tarefas/issues/*.md`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test
cd api && ./gradlew check
pwsh scripts/verify-android-journey.ps1
```

## Comments

Merge em `main` pelo agente com relatório após aprovação dos screenshots; Pedro valida no aparelho ao fim da fatia (G4).

15/11/2026: lacunas resolvidas por Pedro (rodada 13 de `lacunas.md`, G113–G129 = Q193–Q209). Marcadores `[Lx]` substituídos pelas decisões. Continua `ready-for-agent`.
