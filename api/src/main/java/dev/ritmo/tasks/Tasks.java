package dev.ritmo.tasks;
import dev.ritmo.shared.BusinessFailure;
import dev.ritmo.shared.Entity;
import java.util.List;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/**
 * Public API of the tasks module (spec/03). The foundation only routes the commands accepted by the
 * contract; every one is rejected until its slice issue implements it (issue 03 onwards).
 */
@Service
public class Tasks {
    public void execute(String user,JsonNode operation,String revision,JsonNode profileTimeContext) {
        throw new BusinessFailure("validation_failed");
    }
    public static boolean handles(String commandType) {
        return commandType.startsWith("task.")||commandType.startsWith("tag.");
    }
    public List<Entity> projections(String user) {return List.of();}
}
