package dev.ritmo.aiorchestrator;

import dev.ritmo.aiorchestrator.AssistantModelPort.Failure;
import dev.ritmo.aiorchestrator.AssistantModelPort.Source;
import dev.ritmo.aiorchestrator.AssistantModelPort.ToolCall;
import dev.ritmo.aiorchestrator.AssistantModelPort.Usage;
import dev.ritmo.shared.Contract;
import dev.ritmo.shared.Json;
import dev.ritmo.shared.LogicalDay;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * The provider-independent part of /ai/interpret (spec/05 §2/§5/§6, spec/13 §24): one call to the port, at most one repair
 * within the same time budget, and the server's own validation of every tool call over the normalized contract. The model
 * never decides what is valid or what needs confirmation:
 * <ul>
 * <li>each proposal must satisfy the contract's AiProposal (strict schemas); an unknown tool is discarded;</li>
 * <li>ids must come from the context the app sent, with the habit's own type;</li>
 * <li>delete_entity removes one named entity: two or more deletions in one answer are all discarded (spec/05 §10 item 4);</li>
 * <li>requiresConfirmation follows REQ-IA-003, computed here.</li>
 * </ul>
 * Discarded calls become rejected rows of the audit trail.
 */
final class Interpreter {
    static final Set<String> TOOLS=Set.of("create_task","complete_task","update_task","log_habit","create_habit","query_data","delete_entity","create_event");
    static final String CLARIFY="clarify";
    /** Placeholder id while a proposal is checked alone, before indices exist. */
    private static final String CHECK_ID="00000000-0000-7000-8000-000000000000";
    /** Below this, a repair would only spend the rest of the budget timing out. */
    private static final long MIN_REPAIR_MS=500;

    private final AssistantModelPort port;private final AssistantPrompt prompt;private final Contract contract;private final Duration budget;
    Interpreter(AssistantModelPort port,AssistantPrompt prompt,Contract contract,Duration budget) {
        this.port=port;this.prompt=prompt;this.contract=contract;this.budget=budget;
    }

    /** One audit row; index 0-14 for what the app receives, 128-255 for what the server discarded. */
    record Row(String id,int index,String tool,JsonNode args,String status,String error) {}
    /** response is null when nothing valid remained (502 ai_invalid_output); the rows are recorded anyway, with the last provider that answered. */
    record Outcome(ObjectNode response,List<Row> rows,Usage usage,Source source) {}

    private record Proposal(String tool,ObjectNode args) {}
    private record Candidate(String label,Proposal proposal) {}
    private record Clarify(String reason,String message,List<Candidate> candidates) {}
    private record Rejected(String tool,JsonNode args,String error) {}
    private static final class Evaluation {
        final List<Proposal> proposals=new ArrayList<>();Clarify clarify;
        final List<Rejected> rejected=new ArrayList<>();final List<String> problems=new ArrayList<>();
        boolean useful() {return !proposals.isEmpty()||clarify!=null;}
        boolean repairable() {return !problems.isEmpty()||!useful()&&rejected.isEmpty();}
    }
    /** What the server checks against: the context's ids, and today's dates in the profile. */
    private record Context(Map<String,String> habits,Set<String> tasks,LocalDate civilToday,LocalDate logicalToday) {}

    Outcome interpret(String requestId,JsonNode body) {
        var context=body.path("context");
        Instant now=Instant.parse(context.path("now").asString());
        var zone=ZoneId.of(context.at("/timeContext/timezone").asString());
        LocalDate logical=LogicalDay.of(now,context.path("timeContext"));
        var habits=new HashMap<String,String>();
        context.path("habits").forEach(h->habits.put(h.path("habitId").asString(),h.path("habitType").asString()));
        var tasks=new HashSet<String>();context.path("tasks").forEach(t->tasks.add(t.path("taskId").asString()));
        var known=new Context(habits,tasks,now.atZone(zone).toLocalDate(),logical);

        long started=System.nanoTime();
        String user=prompt.user(body,now.atZone(zone).toLocalDateTime(),logical);
        var first=port.call(new AssistantModelPort.Request(prompt.system,user,prompt.tools,budget));
        Usage usage=first.usage();Source source=first.source();
        var evaluation=evaluate(first.calls(),known);
        long left=budget.toMillis()-(System.nanoTime()-started)/1_000_000;
        if(evaluation.repairable()&&left>=MIN_REPAIR_MS) {
            var problems=evaluation.problems.isEmpty()?List.of("Nenhuma chamada de ferramenta válida."):evaluation.problems;
            try {
                var second=port.call(new AssistantModelPort.Request(prompt.system,prompt.repair(user,problems),prompt.tools,Duration.ofMillis(left)));
                usage=usage.plus(second.usage());source=second.source();
                var repaired=evaluate(second.calls(),known);
                // Every discarded call of both attempts stays in the audit, whichever answer is used.
                var discarded=new ArrayList<Rejected>(evaluation.rejected);discarded.addAll(repaired.rejected);
                if(repaired.useful()||!evaluation.useful()) evaluation=repaired;
                evaluation.rejected.clear();evaluation.rejected.addAll(discarded);
            } catch(Failure failure) {usage=usage.plus(failure.usage);}
        }
        return assemble(requestId,evaluation,known,usage,source);
    }

    private Evaluation evaluate(List<ToolCall> calls,Context known) {
        var result=new Evaluation();
        for(var call:calls) {
            String tool=call.name()==null?"":call.name();
            JsonNode args=parse(call.arguments());
            if(!TOOLS.contains(tool)&&!tool.equals(CLARIFY)) {result.rejected.add(new Rejected(tool,stored(args,call.arguments()),"unknown_tool"));continue;}
            if(!(args instanceof ObjectNode object)) {
                result.rejected.add(new Rejected(tool,stored(args,call.arguments()),"invalid_json"));
                result.problems.add(tool+": os argumentos não são um objeto JSON válido: "+clip(call.arguments()));continue;
            }
            if(tool.equals(CLARIFY)) {
                if(result.clarify!=null) {result.rejected.add(new Rejected(tool,object,"duplicate_clarify"));continue;}
                clarify(object,known,result);continue;
            }
            String error=check(tool,object,known);
            if(error==null) result.proposals.add(new Proposal(tool,object));
            else {
                result.rejected.add(new Rejected(tool,object,error));
                if(error.equals("invalid_arguments")) result.problems.add(tool+": argumentos fora do esquema: "+clip(object.toString()));
            }
        }
        // Spec/05 §10 item 4: never a mass deletion, not even as several single deletions in one answer.
        if(result.proposals.stream().filter(p->p.tool.equals("delete_entity")).count()>1) {
            for(var proposal:List.copyOf(result.proposals)) if(proposal.tool.equals("delete_entity")) {
                result.proposals.remove(proposal);result.rejected.add(new Rejected(proposal.tool,proposal.args,"bulk_delete"));
            }
        }
        while(result.proposals.size()>10) {var extra=result.proposals.removeLast();result.rejected.add(new Rejected(extra.tool,extra.args,"too_many"));}
        return result;
    }
    private void clarify(ObjectNode args,Context known,Evaluation result) {
        var candidates=new ArrayList<Candidate>();
        var shape=Json.object().put("reason",args.path("reason").asString("")).put("message",args.path("message").asString(""));
        var labels=Json.array();
        for(var candidate:args.path("candidates")) {
            if(candidates.size()==5) break;
            String label=candidate.path("label").asString("");
            Proposal proposal=null;
            if(candidate.path("tool").isString()) {
                String tool=candidate.path("tool").asString();
                String raw=candidate.path("arguments").asString("");
                JsonNode parsed=parse(raw);
                if(!(parsed instanceof ObjectNode object)) {
                    result.rejected.add(new Rejected(tool,stored(parsed,raw),"invalid_json"));
                    result.problems.add("clarify: argumentos do candidato \""+clip(label)+"\" não são JSON válido.");continue;
                }
                String error=TOOLS.contains(tool)?check(tool,object,known):"unknown_tool";
                if(error!=null) {
                    result.rejected.add(new Rejected(tool,object,error));
                    if(error.equals("invalid_arguments")) result.problems.add("clarify: candidato \""+clip(label)+"\" com argumentos fora do esquema: "+clip(object.toString()));
                    continue;
                }
                proposal=new Proposal(tool,object);
            }
            labels.add(Json.object().put("label",label));
            candidates.add(new Candidate(label,proposal));
        }
        shape.set("candidates",labels);
        // The clarify itself (reason, message and labels) is checked against AiClarify without the proposals, checked above.
        if(!contract.accepts("AiClarify",shape)) {
            result.rejected.add(new Rejected(CLARIFY,args,"invalid_arguments"));
            result.problems.add("clarify: fora do esquema (reason, message até 500 caracteres, até 5 candidatos com label até 120).");
            return;
        }
        result.clarify=new Clarify(shape.path("reason").asString(),shape.path("message").asString(),candidates);
    }
    /** Null when the proposal is acceptable; otherwise the error code recorded with it. */
    private String check(String tool,ObjectNode args,Context known) {
        var probe=Json.object().put("proposalId",CHECK_ID).put("index",0).put("tool",tool).put("requiresConfirmation",alwaysConfirmed(tool));
        probe.set("args",args);
        if(!contract.accepts("AiProposal",probe)) return "invalid_arguments";
        return switch(tool) {
            case "complete_task","update_task" -> known.tasks.contains(args.path("taskId").asString())?null:"unknown_entity";
            case "log_habit" -> {
                String type=known.habits.get(args.path("habitId").asString());
                yield type==null?"unknown_entity":type.equals(args.path("habitType").asString())?null:"habit_type_mismatch";
            }
            case "delete_entity" -> (args.path("entityType").asString().equals("task")?known.tasks.contains(args.path("entityId").asString())
                :known.habits.containsKey(args.path("entityId").asString()))?null:"unknown_entity";
            default -> null;
        };
    }
    private static boolean alwaysConfirmed(String tool) {return tool.equals("create_habit")||tool.equals("delete_entity")||tool.equals("create_event");}
    /** REQ-IA-003, never the model's call: deletion, recurring creation, an event (written to Google), a batch above 3 items, a date more than 7 days away. */
    private static boolean confirmation(Proposal proposal,boolean batch,Context known) {
        if(batch||alwaysConfirmed(proposal.tool)) return true;
        return switch(proposal.tool) {
            case "create_task" -> far(proposal.args.path("dueDate"),known.civilToday);
            case "update_task" -> far(proposal.args.at("/patch/dueDate"),known.civilToday);
            case "log_habit" -> far(proposal.args.path("dayKey"),known.logicalToday);
            default -> false;
        };
    }
    private static boolean far(JsonNode day,LocalDate today) {
        return day.isString()&&Math.abs(ChronoUnit.DAYS.between(today,LocalDate.parse(day.asString())))>7;
    }

    private Outcome assemble(String requestId,Evaluation evaluation,Context known,Usage usage,Source source) {
        var rows=new ArrayList<Row>();
        var response=Json.object().put("requestId",requestId);
        var proposals=Json.array();
        int index=0;
        boolean batch=evaluation.proposals.size()>3;
        for(var proposal:evaluation.proposals) proposals.add(proposal(requestId,index++,proposal,confirmation(proposal,batch,known),rows));
        response.set("proposals",proposals);
        if(evaluation.clarify==null) response.putNull("clarify");
        else {
            var clarify=Json.object().put("reason",evaluation.clarify.reason).put("message",evaluation.clarify.message);
            var candidates=Json.array();
            for(var candidate:evaluation.clarify.candidates) {
                var item=Json.object().put("label",candidate.label);
                // A candidate is executed alone: the batch rule does not apply to it.
                if(candidate.proposal!=null) item.set("proposal",proposal(requestId,index++,candidate.proposal,confirmation(candidate.proposal,false,known),rows));
                candidates.add(item);
            }
            clarify.set("candidates",candidates);response.set("clarify",clarify);
        }
        response.set("usage",Json.object().put("tokensIn",Math.min(usage.tokensIn(),10_000_000)).put("tokensOut",Math.min(usage.tokensOut(),10_000_000))
            .put("latencyMs",Math.min(usage.latencyMs(),600_000)));
        int discarded=0x80;
        for(var rejected:evaluation.rejected) {
            if(discarded>0xff) break;
            rows.add(new Row(id(requestId,discarded),discarded++,toolName(rejected.tool),rejected.args,"rejected",rejected.error));
        }
        boolean valid=evaluation.useful()&&contract.accepts("AiInterpretResponse",response);
        if(evaluation.useful()&&!valid) org.slf4j.LoggerFactory.getLogger(Interpreter.class).error("assistant_response_outside_contract");
        return new Outcome(valid?response:null,rows,usage,source);
    }
    private ObjectNode proposal(String requestId,int index,Proposal proposal,boolean confirmation,List<Row> rows) {
        String id=id(requestId,index);
        var node=Json.object().put("proposalId",id).put("index",index).put("tool",proposal.tool);
        node.set("args",proposal.args);node.put("requiresConfirmation",confirmation);
        rows.add(new Row(id,index,proposal.tool,proposal.args,"proposed",null));
        return node;
    }
    /** Rodada 28: the request id with its last two hex digits replaced by the index; still a valid UUID v7. */
    static String id(String requestId,int index) {return requestId.substring(0,34)+String.format("%02x",index);}

    private static JsonNode parse(String raw) {
        if(raw==null||raw.isBlank()) return null;
        try {return Json.read(raw);} catch(RuntimeException invalid) {return null;}
    }
    /** What the audit keeps of a call's arguments: the JSON, or the unreadable text as a string. */
    private static JsonNode stored(JsonNode parsed,String raw) {
        if(parsed!=null) return parsed;
        return raw==null?null:Json.MAPPER.getNodeFactory().stringNode(raw.length()>4000?raw.substring(0,4000):raw);
    }
    private static String toolName(String tool) {
        String clean=tool.replaceAll("[^A-Za-z0-9_.-]","_");
        if(clean.isEmpty()) return "unknown";
        return clean.length()>64?clean.substring(0,64):clean;
    }
    private static String clip(String text) {return text==null?"":text.length()>1000?text.substring(0,1000):text;}
}
