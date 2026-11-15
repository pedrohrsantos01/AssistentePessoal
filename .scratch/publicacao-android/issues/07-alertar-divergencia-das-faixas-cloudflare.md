# 07 — Alertar divergência semanal das faixas Cloudflare

Status: ready-for-agent
Blocked by: 06-confiar-cf-connecting-ip-das-faixas-cloudflare.md; remoto GitHub (Pedro) — só para ativação do agendamento (issue 20)

Origem: Q186, Q212 (15/11/2026).

## Escopo (Q212 (15/11/2026))

- Lista canônica versionada `api/deploy/cloudflare-ranges.txt`, fonte canônica das faixas (fonte para `RITMO_CLOUDFLARE_RANGES` e conferência do `cf-origin-lock`).
- Script `api/ops/check-cloudflare-ranges.mjs|py`: baixa `https://www.cloudflare.com/ips-v4` e `ips-v6`, compara como conjunto, sai ≠ 0 com diff legível; nunca altera env/firewall.
- Workflow agendado semanal do GitHub Actions (`.github/workflows/cloudflare-ranges.yml`) que roda o script e falha na divergência; alerta = notificação de falha do GitHub; sem segredo. Ativação só depois do remoto GitHub criado por Pedro (issue 20).

## Critérios de aceite

- Teste unitário com listas fixas: igual → 0; faixa nova/removida → ≠ 0 com diff; resposta inválida/vazia → erro distinto (não "igual").
- Execução manual contra a fonte real registrada no `## Resultado`.
- Roteiro do que Pedro faz ao receber o alerta (atualizar env no Coolify e regras do firewall) em `api/ops/proxy-tls.md`.

## Arquivos

`api/deploy/cloudflare-ranges.txt`, `api/ops/check-cloudflare-ranges.*`, teste, `.github/workflows/cloudflare-ranges.yml`, `api/ops/proxy-tls.md`.

## Resultado

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Canal definido por Q212 (GitHub Actions + lista versionada). `ready-for-agent` para escrever o workflow, o script e o teste; o check só fica ativo quando existir o remoto GitHub (Blocked by: remoto GitHub (Pedro)).
