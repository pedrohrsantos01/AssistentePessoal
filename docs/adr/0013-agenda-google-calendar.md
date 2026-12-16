---
status: accepted
date: 2026-11-15
---

# ADR-013 — Agenda na Fase 1, lida do Google Calendar

A decisão de trazer a Agenda para a Fase 1 foi registrada no PRD (ADR-013, seção de decisões). Este arquivo foi criado em 15/11/2026 por Q145 para consolidar essa decisão com as escolhas de integração aprovadas por Pedro em Q138–Q144 (rodada 7 do [inventário de lacunas da Fase 1](../../.scratch/fase1-fatias/lacunas.md)). O spec canônico é [spec/12](../../specs/12-agenda.md).

## Contexto

O Briefing promete responder "o que eu tenho hoje", e nenhum módulo alimentava isso: tarefa com prazo não é compromisso. A Agenda tem a melhor relação valor/esforço do pacote: importa sozinha, exige zero registro manual e alimenta a home desde o primeiro dia. O Google Calendar é a fonte que Pedro usa; Notion foi cortado pelo ADR-012 para não criar três fontes de verdade.

A integração ainda tinha lacunas: quais calendários entram (Q8 do PRD), como publicar o projeto no Google sem verificação, como receber o callback e o push, como guardar o refresh token, onde ficam as tabelas e em que fuso o "hoje" da agenda é calculado.

## Decisão

1. **Agenda entra na Fase 1**, só leitura do Google Calendar, com exibição no Briefing e numa tela própria. Criação de evento pelo assistente fica para a fatia do assistente, com escopo de escrita pedido em consentimento separado.
2. **Calendários (Q138, fecha Q8 do PRD).** Ao conectar, só o calendário primário fica marcado. Aniversários, feriados e assinaturas ficam desmarcados.
3. **Projeto Google Cloud (Q139).** Consentimento External publicado "In production" sem verificação: aviso de app não verificado, até 100 usuários, refresh token sem a expiração de 7 dias do modo Testing. Pedro cria projeto e credenciais com roteiro do agente. Verificação oficial só se o Ritmo virar produto.
4. **Conexão (Q140).** `expo-web-browser` → `/api/v1/agenda/google/connect` → consentimento → callback `https://ritmo.phsdev.com/api/v1/agenda/google/callback` → `ritmo://agenda/connected`. O `state` é assinado e vinculado à sessão.
5. **Push (Q141).** Webhook `POST /api/v1/agenda/google/notifications`, validando `X-Goog-Channel-Token` contra segredo por canal guardado como hash, com rate limit. Até haver HTTPS de produção, polling de 15 minutos.
6. **Cifragem (Q142).** Refresh token em AES-256-GCM, chave `RITMO_CALENDAR_TOKEN_KEY`, prefixo de key id para rotação preguiçosa.
7. **Dados e sync (Q143).** `calendar_accounts`, `calendars` e `calendar_events` no spec/00, com `user_id` e RLS. O app recebe por pull `calendar` e `calendarEvent` na janela −30/+90 dias, como cache somente leitura no SQLite. A única escrita é o comando `calendar.select`. Tokens nunca vão ao app.
8. **Fuso (Q144).** Eventos e o "hoje" da agenda usam o fuso do aparelho; tarefas e hábitos continuam no fuso e no dia lógico do perfil.

## Consequências

- A sincronização com o Google acontece só no backend, uma vez por conta; aparelhos fazem pull do banco do Ritmo. Perder o cache não perde dado.
- O app não verificado limita a Agenda a uso pessoal e de poucos testadores; abrir o produto exige a verificação do Google e revisão desta decisão.
- O callback e o webhook dependem do domínio `ritmo.phsdev.com` com TLS; enquanto não houver HTTPS de produção, a atualização é por polling e pode atrasar até 15 minutos.
- A chave de cifragem entra no cofre e nos segredos do Coolify; perdê-la exige reconectar as contas Google.
- Dois relógios coexistem na tela inicial (aparelho para agenda, perfil para tarefas/hábitos); testes de virada e de troca de fuso precisam cobrir os dois.
- Ficam para a fatia do assistente: gatilho e estados do escopo de escrita e o tipo de sync de criação de evento (marcados como pendentes no spec/12).
- A exclusão de conta revoga o token Google na conta do usuário (spec/01 REQ-CTA-011).

## Atualização de 16/12/2026

Q332–Q338 (rodada 25) completam o uso: desenvolvimento contra um Google simulado e aceite real depois do projeto do Google Cloud; quinta aba "Agenda"; conexão e desconexão em Ajustes, com o cache apagado ao desconectar; folha de detalhe só de leitura; cor do calendário pela paleta do app; dia inteiro numa linha no topo do card. Uma conta Google por conta do Ritmo na Fase 1. Detalhes em spec/12.
