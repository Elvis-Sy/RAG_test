import { settings } from "../../config.js";
import { type ChatMessage, type LLM, LLMError } from "../../llm/client.js";
import type { MCPClient } from "../../mcp/client.js";
import { loadPrompt } from "../../prompts/index.js";
import type { AgentState } from "../state.js";
import { formatRagContext } from "./ragNode.js";

const MAX_RESULT_CHARS = 4000;

export type ToolRunner = Pick<MCPClient, "connected" | "domains" | "openaiTools" | "describeTools" | "callTool">;

const stableStringify = (value: unknown): string =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v,
  );

export async function mcpNode(
  state: AgentState,
  llm: LLM,
  mcp: ToolRunner | null,
  maxIterations = settings.maxToolIterations,
): Promise<void> {
  if (!mcp?.connected) {
    state.warnings.push("Serveur MCP indisponible : réponse sans outils dynamiques.");
    return;
  }

  let ragContext = formatRagContext(state);
  if (ragContext) ragContext = `## Contexte documentaire déjà récupéré (à utiliser si utile)\n${ragContext}`;
  const messages: ChatMessage[] = [
    { role: "system", content: loadPrompt("mcp_agent", { rag_context: ragContext }) },
    { role: "user", content: state.question },
  ];
  const tools = mcp.openaiTools();
  const seenCalls = new Set<string>();
  let repeated = 0;

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    let message;
    try {
      message = await llm.chat(messages, { tools });
    } catch (error) {
      if (!(error instanceof LLMError)) throw error;
      state.warnings.push(`Boucle d'outils interrompue (erreur LLM) : ${error.message}`);
      return;
    }
    if (!message.tool_calls?.length) {
      state.mcpSummary = message.content ?? "";
      return;
    }

    messages.push({ ...message, content: message.content ?? "" });
    for (const toolCall of message.tool_calls) {
      const { name, arguments: rawArgs } = toolCall.function;
      let args: Record<string, unknown> | null;
      try {
        args = JSON.parse(rawArgs || "{}") ?? {};
      } catch {
        args = null;
      }

      let content: string;
      const signature = `${name}:${stableStringify(args)}`;
      if (args === null) {
        content = `Erreur : arguments JSON invalides pour ${name} : ${rawArgs.slice(0, 200)}`;
      } else if (seenCalls.has(signature)) {
        repeated++;
        content = "Appel identique déjà effectué : utilise le résultat précédent au lieu de rappeler l'outil.";
      } else {
        seenCalls.add(signature);
        const result = await mcp.callTool(name, args);
        content = result.ok ? result.content : `ERREUR : ${result.content}`;
        state.toolCalls.push({
          name,
          domain: mcp.domains.get(name) ?? "MCP",
          arguments: args,
          ok: result.ok,
          result: result.content.slice(0, MAX_RESULT_CHARS),
          durationMs: result.durationMs,
        });
      }
      messages.push({ role: "tool", tool_call_id: toolCall.id, content: content.slice(0, MAX_RESULT_CHARS) });
    }

    if (repeated >= 2) {
      state.warnings.push("Boucle d'appels d'outils détectée : arrêt anticipé.");
      return;
    }
  }
  state.warnings.push(`Limite de ${maxIterations} itérations d'outils atteinte : réponse avec les données obtenues.`);
}
