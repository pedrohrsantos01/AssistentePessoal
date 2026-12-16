package dev.ritmo.shared;
import tools.jackson.databind.JsonNode;
public record Entity(String kind, JsonNode value) {
    public String key() {
        return kind+":"+switch(kind) {
            case "profile" -> value.path("accountId").asString();
            case "habit" -> value.path("habitId").asString();
            case "habitDay" -> value.path("habitDayId").asString();
            case "habitRule" -> value.path("habitRuleId").asString();
            case "habitContribution" -> value.path("contributionId").asString();
            case "streakProtection" -> value.path("protectionId").asString();
            case "achievement" -> value.path("achievementId").asString();
            // One derived record per habit (Q135); the kind prefix keeps it apart from the habit itself.
            case "habitStreak" -> value.path("habitId").asString();
            // Habit decisions keep their M1 key; task decisions are keyed by their source (spec/06 §8).
            case "xpDecision" -> value.has("habitDayId")?value.path("habitDayId").asString():value.path("sourceId").asString();
            case "xpGrant" -> value.path("grantId").asString();
            case "xpBudget" -> value.path("dayKey").asString()+":"+value.path("module").asString();
            case "xpTransition" -> value.path("operationId").asString()+":"+value.path("grantId").asString();
            case "task" -> value.path("taskId").asString();
            case "taskSeries" -> value.path("seriesId").asString();
            case "tag" -> value.path("tagId").asString();
            case "calendarAccount" -> value.path("calendarAccountId").asString();
            case "calendar" -> value.path("calendarId").asString();
            case "calendarEvent" -> value.path("calendarEventId").asString();
            case "tombstone" -> value.path("entityId").asString();
            default -> throw new IllegalArgumentException("unknown_entity");
        };
    }
}
