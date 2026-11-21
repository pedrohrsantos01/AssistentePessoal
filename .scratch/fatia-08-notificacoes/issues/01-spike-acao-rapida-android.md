# 01 — Spike REQ-HAB-008b: ação "marcar como feito" sem abrir o app (Android, release)

Status: needs-info [L1] [L2]
Blocked by: none

## Problema e resultado

REQ-HAB-008b (spec/02:149, Q109/G29) proíbe prometer na UI a ação rápida sem prova em build release no aparelho físico. Esta issue entrega o build de prova, o protocolo e a execução no emulador; a execução no aparelho físico é a issue 02. Resultado: evidência para escolher a rota da issue 06 (registro em segundo plano ou fallback "abre o app e registra na abertura").

## Escopo

- Fixar `expo-notifications` (e `expo-task-manager` só se necessário) na versão do SDK 57; config plugin no `app.config.ts` sem `SCHEDULE_EXACT_ALARM` (Q114).
- Variante de harness isolada por flag (padrão dos harnesses existentes, nunca no build de produto): agenda uma notificação com ação "marcar como feito" para um hábito binário existente da conta de teste, alguns minutos à frente.
- Handler da resposta com o app fechado: abre a base local da conta ativa e grava `habit.mark` + projeção na mesma transação pela API do `account-store` (CLAUDE §1 regra 5), sem rede; remove a notificação. Mesma resposta repetida = um cumprimento.
- Protocolo de medição conforme L1 (cenários e limiar) e L2 (atraso do alarme: instante previsto × entregue).
- Execução no emulador visível (CLAUDE §6) para validar o protocolo; roteiro para Pedro executar no aparelho (issue 02).
- Relatório `docs/analises/AAAA-MM-DD-spike-acao-rapida-android.md`.

## Aceite

- TDD: teste de integração do handler (store real em SQLite de teste) escrito antes — ação grava intenção + projeção numa transação; repetir não duplica; após sync contra a API real, um cumprimento e uma concessão de XP.
- Build release (`assembleRelease`) instalável com a variante; protocolo L1 executado no emulador com resultados por cenário; atraso medido conforme L2.
- Relatório com versões, cenários, contagens, atrasos, limitações ("forçar parada") e recomendação de rota.
- `pnpm typecheck && pnpm lint && pnpm test` verdes; nenhum warning novo; nada da variante entra no build de produto.

## Arquivos prováveis

`app/package.json`, `app/app.config.ts`, `app/harness/*` (variante nova), `app/src/core/notifications/response.ts` (protótipo do handler), `app/test/integration/notification-action.test.ts`, `scripts/verify-notification-spike.ps1`, `docs/analises/*-spike-acao-rapida-android.md`.

## Verificação

```bash
cd app && pnpm typecheck && pnpm lint && pnpm test
pwsh scripts/verify-notification-spike.ps1   # emulador visível
```

## Comments

Primeira issue por G1 ("spike primeiro"). Bloqueada até Pedro fixar L1 (critério de "confiável") e L2 (tolerância/medição do atraso).
