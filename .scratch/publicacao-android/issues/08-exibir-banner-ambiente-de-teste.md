# 08 — Exibir banner "ambiente de teste"

Status: ready-for-agent
Blocked by: 01-configurar-perfis-eas-e-build-de-producao.md

Origem: Q175; [spec/07 §2.3](../../../specs/07-nao-funcionais-e-lgpd.md).

## Escopo (Q213 (15/11/2026))

- Flag `EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT=1` no perfil `production` do `eas.json` enquanto a exceção vigorar.
- Faixa persistente em todas as superfícies (entrada, onboarding, Briefing, Gestão, Ajustes, recuperação), sem bloquear toque, com tokens de aviso (âmbar) + ícone/texto (não só cor).
- Faixa fixa, não dispensável, com o texto "Ambiente de teste — os dados podem ser apagados" em `pt-BR.ts`; `accessibilityRole` e rótulo; legível a 200%.
- Sem flag → nada renderizado.

## Critérios de aceite

- Teste de componente: com flag, banner presente e acessível em cada superfície; sem flag, ausente.
- Jornada Android visível verde; screenshot com banner na evidência.
- `pnpm typecheck && pnpm lint && pnpm test` verdes.

## Arquivos

`app/src/ui/TestEnvironmentBanner.tsx` (novo), ponto de composição da jornada, `app/src/i18n/pt-BR.ts`, `app/eas.json`, teste de componente.

## Resultado

Concluída: parcial (16/11/2026, commit b037959)

- `app/src/ui/TestEnvironmentBanner.tsx`: com `EXPO_PUBLIC_RITMO_TEST_ENVIRONMENT=1`, faixa fixa, não dispensável, `pointerEvents="none"`, `accessibilityRole="text"` e rótulo, ícone ⚠ + texto "Ambiente de teste — os dados podem ser apagados" (`pt.testEnvironment`), tokens de aviso (`bg.warning`, `status.warning`), sem altura fixa. Sem flag, nada.
- Composta no topo de `Page` (entrada, formulários, recuperação, onboarding, Briefing, Ajustes, carregamento) e da gestão de hábitos.
- Flag nos perfis `production` e `preview` do `eas.json` (o preview usa o mesmo servidor de teste).
- `test/components/test-environment-banner.test.tsx`: 6 testes (presença e acessibilidade em cada superfície, ausência sem flag, tokens, quebra de linha). Checks do app verdes.

Pendente: jornada Android visível com screenshot do banner (emulador/gradle suspensos pela carga da máquina).

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Flag de build, texto e forma definidos por Q213. Passa a `ready-for-agent`.
