# Formato de exportação `ritmo-export-v1`

Este documento explica o arquivo que o Ritmo gera quando você pede **Exportar meus dados** em Ajustes (REQ-CTA-012, Q168, Q352). O arquivo é seu: serve para guardar uma cópia, conferir o que o Ritmo sabe sobre você ou levar seus dados para outro lugar.

O arquivo é gerado no servidor na hora do pedido, baixado pela sua sessão e entregue pela folha de compartilhamento do celular. Nada é enviado por e-mail.

## Como o arquivo é organizado

É um único arquivo JSON, em UTF-8, com esta forma:

```json
{
  "format": "ritmo-export-v1",
  "exportedAt": "2026-12-19T21:00:00.000Z",
  "accountId": "01996300-0000-7000-8000-000000000001",
  "email": "voce@exemplo.com",
  "profile": { "...": "seu perfil" },
  "entities": [
    { "kind": "habit", "value": { "...": "um hábito" } },
    { "kind": "task",  "value": { "...": "uma tarefa" } }
  ]
}
```

| Campo | O que é |
|---|---|
| `format` | Sempre `ritmo-export-v1`. Se um dia o formato mudar de um jeito incompatível, o nome muda junto |
| `exportedAt` | Quando o arquivo foi gerado, em UTC |
| `accountId` | O identificador da sua conta |
| `email` | O e-mail da conta |
| `profile` | Nome, fuso horário, hora em que seu dia começa, plano, quando você concluiu o onboarding, consentimento de telemetria e preferências de ofensiva |
| `entities` | Todo o resto: uma lista de itens, cada um com `kind` (o tipo) e `value` (o conteúdo) |

A lista `entities` vem ordenada por tipo e identificador, então duas exportações da mesma conta sem mudanças entre elas saem na mesma ordem.

## Convenções

- **Identificadores** são UUIDs. Um item aponta para outro pelo identificador; por exemplo, o dia de um hábito traz `habitId`.
- **Instantes** (`createdAt`, `completedAt`, `unlockedAt` e parecidos) estão em UTC, no formato ISO 8601 terminado em `Z`.
- **Dias** (`dayKey`, `dueDate`, `startDayKey`) são datas `AAAA-MM-DD` do seu dia lógico: o fuso e a hora de início do dia do seu perfil decidem a que dia uma ação pertence.
- **Quantidades** de hábitos quantitativos são texto decimal com três casas (`"0.500"`), para não perder precisão.
- **`revision`** é o número da versão do item no servidor. Serve para a sincronização; você pode ignorá-lo.
- Campos com valor nulo aparecem como `null`.

## Tipos de item (`kind`)

| `kind` | O que representa | Campos principais |
|---|---|---|
| `habit` | Um hábito | `habitId`, `title`, `habitType` (`binary`, `quantitative` ou `negative`), `unit`, `scheduleKind`, `startDayKey`, `reminderTimes`, `archivedAt`, `createdAt` |
| `habitRule` | Uma versão da meta ou da frequência de um hábito, valendo a partir de um dia | `habitRuleId`, `habitId`, `effectiveDayKey`, `targetAmount`, `scheduleKind`, `weekdays`, `timesPerWeek`, `intervalDays` |
| `habitDay` | O registro de um hábito em um dia | `habitDayId`, `habitId`, `dayKey`, `done`, `status` |
| `habitContribution` | Um lançamento de um hábito quantitativo | `contributionId`, `habitId`, `dayKey`, `amount`, `occurredAt`, `revertedAt` |
| `habitStreak` | O recorde de sequência de um hábito | `habitId`, `longestStreak` |
| `task` | Uma tarefa ou subtarefa | `taskId`, `title`, `notes`, `status`, `priority`, `dueDate` ou `dueAt`, `parentId`, `seriesId`, `tagIds`, `completedAt`, `createdAt` |
| `taskSeries` | Uma tarefa recorrente: a regra e o modelo das próximas ocorrências | `seriesId`, `rrule`, `anchorDate`, `untilDate`, `count`, `endedAt`, campos `template*` |
| `tag` | Uma etiqueta de tarefas | `tagId`, `name`, `colorToken` |
| `xpGrant` | XP ganho por uma ação (hábito ou tarefa) | `grantId`, `sourceType`, `sourceId`, `amount`, `dayKey`, `module`, `active` |
| `xpDecision` | Se uma ação rendeu XP ou bateu no teto do dia | `sourceType`, `sourceId`, `outcome`, `grantId` |
| `xpTransition` | O histórico de um XP: concedido, revertido ou restaurado | `operationId`, `grantId`, `kind`, `acceptedAt` |
| `xpBudget` | Quanto do teto diário de XP de cada módulo foi usado | `dayKey`, `module`, `consumed`, `limit` |
| `streakProtection` | Um dia em que a sua ofensiva foi protegida | `protectionId`, `dayKey` |
| `achievement` | Uma conquista desbloqueada | `achievementId`, `code`, `dayKey`, `unlockedAt` |
| `calendarAccount` | A conta Google conectada à Agenda | `calendarAccountId`, `provider`, `status`, `email`, `scopes` |
| `calendar` | Um calendário dessa conta Google e se ele aparece no Ritmo | `calendarId`, `name`, `color`, `isPrimary`, `isSelected` |

Só entram itens que existem hoje na sua conta. Um hábito, tarefa ou etiqueta que você excluiu não aparece. O histórico de XP ligado a um item excluído continua no arquivo; quando a exclusão desfez aquele XP, ele aparece com `active: false`.

## O que fica de fora, e por quê

- **Senha.** O Ritmo guarda só uma versão embaralhada (hash), que não serve para nada fora do servidor.
- **Sessões e aparelhos** em que você entrou. São registros de segurança, não dados seus.
- **Eventos da Agenda.** São uma cópia temporária do seu Google Agenda; os originais estão no Google, de onde você pode exportá-los. Do Ritmo entram só a conta conectada e seus calendários.
- **Registros técnicos de sincronização**: o histórico de mudanças enviado aos aparelhos, recibos, lotes e cópias temporárias. Eles repetem o que já está nos itens acima.
- **Marcas de exclusão** (tombstones), que só avisam aos aparelhos que algo foi apagado.
- **Tokens e chaves** de serviços externos, como o acesso ao Google Agenda.

## Limites

Como a exportação lê a conta inteira, cada conta pode pedir até 3 exportações a cada 15 minutos. Acima disso, o app pede para esperar um pouco.

## Exportar antes de excluir

A tela de exclusão de conta oferece exportar antes. Depois que você confirma a exclusão, a conta não pode mais ser exportada: o acesso acaba na hora e os dados são apagados de vez na próxima execução diária do servidor.
