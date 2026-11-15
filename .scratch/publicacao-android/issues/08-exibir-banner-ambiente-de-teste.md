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

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Flag de build, texto e forma definidos por Q213. Passa a `ready-for-agent`.
