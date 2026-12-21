package dev.ritmo.aiorchestrator;

import java.time.Duration;
import java.util.List;
import tools.jackson.databind.JsonNode;

/**
 * REQ-IA-001a/001c (ADR-023, Q158, Q163): the only thing the assistant knows about a model. One adapter per protocol
 * (anthropic-messages, openai-compatible) translates this normalized contract to its provider; nothing specific to a
 * provider crosses it. The model only proposes tool calls; the assistant validates every one of them.
 */
interface AssistantModelPort extends AutoCloseable {
    Result call(Request request);
    /** Releases the connections of an adapter made for one request (the person's own key); the server's adapters stay open. */
    @Override default void close() {}

    /** A versioned system prompt, the user message with the person's data already delimited, and the tools offered. */
    record Request(String system,String user,List<ToolSpec> tools,Duration timeout) {
        public Request {tools=List.copyOf(tools);}
    }
    /** A tool offered to the model: name, description and a JSON Schema the provider accepts (strict-compatible). */
    record ToolSpec(String name,String description,JsonNode schema) {}
    /** One proposed call: the tool name as the model wrote it and its arguments as raw JSON text (possibly invalid). */
    record ToolCall(String name,String arguments) {}
    /** Usage of one call (REQ-IA-016). */
    record Usage(long tokensIn,long tokensOut,long latencyMs) {
        static final Usage NONE=new Usage(0,0,0);
        Usage plus(Usage other) {return new Usage(tokensIn+other.tokensIn,tokensOut+other.tokensOut,latencyMs+other.latencyMs);}
    }
    /** Who answered: the provider id and the model, recorded in the audit (REQ-IA-018). */
    record Source(String provider,String model) {}
    /** The adapters leave the source null; the router fills it with the provider that answered. */
    record Result(List<ToolCall> calls,Usage usage,Source source) {
        public Result {calls=List.copyOf(calls);}
        Result(List<ToolCall> calls,Usage usage) {this(calls,usage,null);}
    }

    /** Typed errors of the normalized contract. The message is the kind only: never provider text, never the key. */
    enum FailureKind {
        /** Provider down, unreachable or answering 5xx. */ UNAVAILABLE,
        /** Past the time budget (8 s, Q163). */ TIMEOUT,
        /** The provider's own rate limit or credit (429/402). */ PROVIDER_QUOTA,
        /** Key rejected (401/403). */ INVALID_KEY,
        /** Model unknown, or the request it cannot serve (tools, parameters): 400/404. */ MODEL_UNSUPPORTED,
        /** Unreadable or truncated answer (max tokens). */ INVALID_OUTPUT,
        /** The model or its safety layer declined the request (stop reason refusal / content filter). */ REFUSED
    }
    final class Failure extends RuntimeException {
        final FailureKind kind;final Usage usage;
        Failure(FailureKind kind) {this(kind,Usage.NONE);}
        Failure(FailureKind kind,Usage usage) {super(kind.name(),null,false,false);this.kind=kind;this.usage=usage;}
    }
}
