# 04 — Redigir política de privacidade e termos do primeiro teste interno

Status: ready-for-human
Blocked by: none (redação); publicação depende da caixa `privacidade@phsdev.com` (issue 20)

Origem: Q92, Q93, Q175, Q283. [Spec/07 §5](../../../specs/07-nao-funcionais-e-lgpd.md).

## Escopo

- Política em pt-BR cobrindo a conta, hábitos, tarefas e progresso, armazenamento local e no servidor, preferências de lembrete e sessão. Descrever a entrega local das notificações e o Android vitals (Q93) de acordo com o primeiro AAB da `main` (Q283).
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

Concluída: rascunho entregue, aguardando aprovação de Pedro (16/11/2026, commit d614d7c)

- `site/privacidade/index.html`, `site/termos/index.html`, `site/excluir-conta/index.html`: só o M1 publicado; fornecedores com país (Hostinger em Campinas/BR, conferido por leitura da API Hostinger; Cloudflare, Resend e Google nos EUA/rede global), transferência internacional, ambiente de teste Q175, backups de 7 dias (Q221), exclusão por e-mail (Q220), 18+, contato `privacidade@phsdev.com` (Q219).
- Rastreio de cada afirmação: `docs/ops/publicacao-android/rastreio-politica.md`.
- App: o sheet de privacidade tem novo texto e botões que abrem `/privacidade` e `/termos` via `expo-web-browser` 57.0.3 (Q218), só com origem HTTPS exata; falha ao abrir mostra aviso. Testes: `test/legal-pages.test.ts` e `test/components/legal-links.test.tsx`. Checks do app verdes.

16/11/2026: marcadores de preenchimento substituídos conforme a rodada 15 de `lacunas.md` (Q226–Q229): controlador Pedro Henrique Rodrigues dos Santos, pessoa física, contato `privacidade@phsdev.com` (Q226); exclusão atendida em até 15 dias (Q227); foro no domicílio do usuário (Q228); bases legais consentimento, execução de contrato (art. 7º, V) para conta/sync e legítimo interesse (art. 7º, IX) para Sentry, citado só como futuro porque não está ativo no M1 (Q229, Q93). spec/07 §5 e o rastreio atualizados.

Ainda para Pedro: aprovar os textos finais em `## Comments` e conferir a descrição do Android vitals. Publicação também depende da caixa da issue 20.

## Comments

06/12/2026: Q283 amplia o rascunho para o primeiro build da `main` integrada. As três páginas legais e o [rastreio](../../../docs/ops/publicacao-android/rastreio-politica.md) cobrem Tarefas, lembretes, Gamificação e Hábitos ampliados. Q239 já define a base para limitação de tentativas.

15/11/2026: lacunas resolvidas por Pedro (rodada 14 de `lacunas.md`, G130–G141 = Q210–Q221). Referências a `Lx` substituídas pelas decisões. Controlador/contato (Q219), exclusão (Q220), política via `expo-web-browser` (Q218) e retenção do backup (Q221) definidos. Continua `ready-for-agent`; a publicação aguarda a caixa da issue 20.
