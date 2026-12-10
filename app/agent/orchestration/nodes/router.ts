import { type LLM, LLMError } from "../../llm/client.js";
import { loadPrompt } from "../../prompts/index.js";
import { type AgentState, ROUTES, type Route } from "../state.js";

export async function routeNode(state: AgentState, llm: LLM, corpusSummary: string, toolsSummary: string): Promise<void> {
  const system = loadPrompt("router", {
    corpus_summary: corpusSummary,
    tools_summary: toolsSummary || "(aucun outil disponible : serveur MCP indisponible)",
  });
  try {
    const decision = await llm.chatJson([
      { role: "system", content: system },
      { role: "user", content: state.question },
    ]);
    const route = String(decision.route ?? "").toUpperCase();
    if (!ROUTES.includes(route as Route)) throw new Error(`Route inconnue : ${route}`);
    state.route = route as Route;
    state.routeReason = String(decision.reason ?? "");
    state.ragQuery = String(decision.rag_query ?? "") || state.question;
    state.clarification = String(decision.clarification ?? "");
  } catch (error) {
    if (error instanceof LLMError) throw error; // LLM unreachable: the graph handles it
    state.route = "HYBRID";
    state.routeReason = "Repli : décision du routeur illisible.";
    state.ragQuery = state.question;
    state.warnings.push(`Routeur en échec (${(error as Error).message}), repli sur HYBRID.`);
  }
  if (state.route === "CLARIFY" && !state.clarification) {
    state.clarification = "Pouvez-vous préciser votre question ?";
  }
}
