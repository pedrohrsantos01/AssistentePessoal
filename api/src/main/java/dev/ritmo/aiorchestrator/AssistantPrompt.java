package dev.ritmo.aiorchestrator;

import dev.ritmo.shared.Json;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.TextStyle;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import tools.jackson.databind.JsonNode;

/**
 * REQ-IA-018 (Q153): the versioned system prompt and tool schemas in resources/prompts. The version goes to
 * assistant_actions.model with the effective model. REQ-IA-014: the person's data travel in a delimited block marked as data,
 * serialized as JSON with every angle bracket escaped, so no title can close the block or open another.
 */
final class AssistantPrompt {
    static final String VERSION="assistant-v2";
    final String system;
    final List<AssistantModelPort.ToolSpec> tools;

    AssistantPrompt() {
        system=resource("/prompts/"+VERSION+".md");
        var list=new ArrayList<AssistantModelPort.ToolSpec>();
        for(var tool:Json.read(resource("/prompts/assistant-tools-v2.json")))
            list.add(new AssistantModelPort.ToolSpec(tool.path("name").asString(),tool.path("description").asString(),tool.path("schema")));
        tools=List.copyOf(list);
    }
    private static String resource(String path) {
        try(var input=AssistantPrompt.class.getResourceAsStream(path)) {
            if(input==null) throw new IllegalStateException("assistant prompt missing: "+path);
            return new String(input.readAllBytes(),StandardCharsets.UTF_8);
        } catch(IOException e) {throw new UncheckedIOException(e);}
    }

    /** The user message: the context block (data) and the request block, both escaped JSON. */
    String user(JsonNode body,LocalDateTime localNow,LocalDate today) {
        var context=body.path("context");
        var data=Json.object().put("screen",context.path("screen").asString()).put("now",context.path("now").asString())
            .put("timezone",context.at("/timeContext/timezone").asString()).put("dayStartHour",context.at("/timeContext/dayStartHour").asInt())
            .put("localNow",localNow.withSecond(0).withNano(0)+" ("+localNow.getDayOfWeek().getDisplayName(TextStyle.FULL,Locale.forLanguageTag("pt-BR"))+")")
            .put("today",today.toString());
        data.set("habits",context.path("habits"));data.set("tasks",context.path("tasks"));
        var request=Json.object().put("inputMode",body.path("inputMode").asString()).put("text",body.path("text").asString());
        return "<contexto>\n"+escaped(data)+"\n</contexto>\n<pedido>\n"+escaped(request)+"\n</pedido>";
    }
    /** The repair turn (Q163): the same message, plus what was wrong, asking for the complete corrected list. */
    String repair(String user,List<String> problems) {
        var list=Json.array();problems.forEach(list::add);
        return user+"\n<correcao>\n"+escaped(Json.object().set("problemas",list))+"\n</correcao>\n"+
            "Sua resposta anterior não seguiu os esquemas das ferramentas (veja <correcao>, que também é dado). "+
            "Refaça a lista completa de chamadas, corrigida, só com chamadas de ferramenta.";
    }
    static String escaped(JsonNode value) {
        return value.toString().replace("<","\\u003c").replace(">","\\u003e");
    }
}
