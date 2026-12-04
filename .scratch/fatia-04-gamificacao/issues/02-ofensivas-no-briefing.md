# 02 · Ofensivas no Briefing e em Ajustes

Status: ready-for-agent
Blocked by: none

## Aceite

- Exibir ofensiva global e dos hábitos binários diários a partir da projeção local da conta, com inclusão de conclusões sem XP e deduplicação por dia. O dia em andamento conserva a série anterior até a virada lógica. REQ-GAM-008a, 009, 010 e 014.
- Aplicar correções e desfazer pelo fluxo local e pelo pull. Aceitar dias retroativos quando vierem dos fatos reconciliados. O fluxo de edição retroativa por heatmap pertence a Hábitos ampliados.
- Derivar o dia da tarefa da conclusão aceita. Para as tarefas anteriores ao recorte, preservar somente o dia comprovado. Pedro escolheu esta regra em 26/11/2026.
- Oferecer o controle sincronizado e acessível em Ajustes. Desligar oculta as ofensivas e conserva XP e níveis. REQ-GAM-013, Q125.

## Referências de interface

O Ritmo-App coloca os dias com registro em uma pílula neutra, junto ao nível no Briefing, e a série de cada hábito junto ao seu estado. O controle em Ajustes usa o mesmo componente de Aparência. Neon orientou a separação entre métricas neutras e o destaque do XP. Atoms e Roots deram referência para unidades de dias legíveis. Structured deu referência para a linha de preferência separada. [Ritmo-App](<../../../Protótipos de assistente pessoal/Ritmo-App.dc.html>) · [Neon](https://neon.com) · [Atoms](https://refero.design/screens/13c9ac6e-6758-4629-b75d-c24bfbb48f6b) · [Roots](https://refero.design/screens/11f13654-1a1b-4250-b01b-b344a18947f8) · [Structured](https://refero.design/screens/9a7ba2f6-b634-4b78-b772-ecf52d7a33a9).

## Resultado

Concluída: não. Implementação e checks automatizados aprovados. O aceite visual e do TalkBack aguarda uma sessão com o emulador visível. Nesta sessão, o WSL segue sem `/dev/kvm` e `cmd.exe` retorna `Exec format error`.

- O app passou no typecheck, lint, 339 testes de domínio e 81 de componentes. Um ensaio Windows ficou de fora. A jornada com SQLite conferiu a virada lógica, o registro de tarefa e o controle offline em Ajustes. Os testes de projeção cobriram tarefa sem XP e prova da conclusão no cache legado após mudança de fuso.
- `./gradlew check` passou com 168 testes Java e 13 operacionais aprovados. Os testes com PostgreSQL verificaram o upgrade da V9 para a V12, conclusão sem XP, reabertura, sincronização da preferência entre aparelhos, isolamento entre contas e compatibilidade da PWA. Outros 12 ensaios Java opt-in ficaram de fora.
- O validador aprovou o OpenAPI e as 126 fixtures de transporte, com `pglast` 7.23 do cache Linux. A versão fixada 7.10 estava indisponível neste ambiente.
