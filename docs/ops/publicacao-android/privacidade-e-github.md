# Caixa privacidade@phsdev.com e remoto GitHub (issue 20)

Quem executa: **Pedro**. Desbloqueia: publicação das páginas legais (issues 04/05) e o check semanal das faixas Cloudflare (issue 07).

## Caixa de privacidade (Q219)

Pré-requisito: plano de e-mail da Hostinger para `phsdev.com` (o inventário de 23/10 mostra Starter Business Email em teste; conferir se segue ativo).

1. hPanel → E-mails → `phsdev.com` → criar a caixa `privacidade@phsdev.com` com senha forte guardada no cofre do Termbaker.
2. Conferir que o MX de `phsdev.com` na Cloudflare aponta para a Hostinger e é **DNS only**; SPF/DKIM/DMARC da Hostinger publicados, sem conflitar com `mail.ritmo.phsdev.com` (Resend).
3. Enviar um e-mail de teste de outra conta e responder a partir da caixa.

Devolver ao agente: confirmação de que a caixa recebe e responde. Desfazer: excluir a caixa no hPanel (as páginas legais então não podem ser publicadas).

## Remoto GitHub (Q212)

1. Criar repositório **privado** na conta de Pedro.
2. Adicionar o remoto e enviar a `main`: `git remote add origin <url>` e `git push -u origin main`.
3. Settings → Actions → General: permitir Actions e workflows agendados; manter notificações de falha de workflow ativas para Pedro.
4. Não criar segredos no GitHub para esta trilha: o check semanal só lê `cloudflare.com/ips-v4|v6`.

Devolver ao agente: nome do repositório (owner/nome). Desfazer: remover o remoto local e arquivar/apagar o repositório.
