# 04 — Redigir política de privacidade e termos do M1

Status: ready-for-agent
Blocked by: none (redação); publicação depende da caixa `privacidade@phsdev.com` (issue 20)

Origem: Q92, Q93, Q175; [spec/07 §5](../../../specs/07-nao-funcionais-e-lgpd.md).

## Escopo

- Política pt-BR em linguagem simples cobrindo **apenas o publicado**: conta (e-mail, senha com hash, nome exibido), perfil de tempo, hábitos/XP, armazenamento local + servidor, sessão em cofre do aparelho; sem analytics, IA, voz, agenda ou Sentry/PostHog (Q93); crashes pelo Android vitals (Google).
- Subprocessadores efetivos com país: Hostinger (VPS), Cloudflare (DNS/proxy/R2), Resend (e-mail), Google (Play/Android vitals). Transferência internacional declarada.
- Ambiente de teste (Q175): dados sintéticos, podem ser apagados; não usar dados reais.
- Direitos do titular, canal de contato, retenção (backups do ambiente de teste por 7 dias, Q221 (15/11/2026)), exclusão (no teste interno, pedido por e-mail pela página `/excluir-conta`, atendido manualmente; exclusão no app, REQ-CTA-011, antes de faixa fechada/aberta, Q220 (15/11/2026)), menores de 18 anos.
- Texto da página `/excluir-conta` (Q220 (15/11/2026)): como pedir por e-mail, o que é apagado e prazo.
- Termos: uso pessoal, maioridade, versão de teste sem garantia, foro/legislação brasileira.
- Atualizar o sheet de privacidade do app com botão que abre a política via `expo-web-browser` (Q218 (15/11/2026); strings em `pt-BR.ts`).
- Controlador: Pedro, pessoa física; contato do titular `privacidade@phsdev.com` (Q219 (15/11/2026)).

## Critérios de aceite

- Cada afirmação aponta para comportamento existente (lista de rastreio no fim do rascunho).
- Pedro aprova o texto em `## Comments`.
- Nenhum subprocessador futuro citado como ativo.
- `pnpm typecheck && pnpm lint && pnpm test` verdes se o app mudar.

## Arquivos

`site/privacidade/index.html`, `site/termos/index.html`, `site/excluir-conta/index.html`, `app/src/i18n/pt-BR.ts`, `app/package.json` (`expo-web-browser`), sheet de privacidade.

## Resultado

Concluída: não

## Comments

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Controlador/contato (Q219), exclusão (Q220), política via `expo-web-browser` (Q218) e retenção do backup (Q221) definidos. Continua `ready-for-agent`; a publicação aguarda a caixa da issue 20.
