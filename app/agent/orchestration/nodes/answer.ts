import { type LLM, LLMError } from "../../llm/client.js";
import { loadPrompt } from "../../prompts/index.js";
import { type AgentState, needsRag, ragFound } from "../state.js";
import { formatRagContext } from "./ragNode.js";

export const NOT_FOUND =
  "Je ne trouve pas cette information dans les documents de l'exploitation. " +
  "Je préfère ne pas répondre plutôt que de donner une information non vérifiée.";
export const RAG_UNAVAILABLE =
  "La recherche dans les documents est momentanément indisponible. Je ne peux donc pas répondre à cette question.";
export const LLM_UNAVAILABLE =
  "Le modèle de langage est momentanément indisponible (quota ou panne du fournisseur). " +
  "Merci de réessayer dans quelques instants.";
  export const OUT_OF_SCOPE =
  "Je suis Vokatrao-copilot, l'assistant de l'application : je réponds sur les fiches techniques, les protocoles " +
  "sanitaires et les procédures de l'exploitation, sur les données des lots (alimentation, mortalité, stocks, " +
    "dépenses, ventes), et je peux consulter la météo, les taux de change ou faire des calculs. Votre question sort de ce périmètre.";

function formatToolContext(state: AgentState): string {
  if (!state.toolCalls.length) return "";
  const blocks = state.toolCalls.map(
    (call) =>
      `<resultat_outil nom="${call.name}" domaine="${call.domain}" statut="${call.ok ? "succès" : "ÉCHEC"}">\n` +
      `arguments : ${JSON.stringify(call.arguments)}\n${call.result}\n</resultat_outil>`,
  );
  return `### Résultats des outils MCP\n${blocks.join("\n\n")}`;
}

export async function answerNode(state: AgentState, llm: LLM): Promise<void> {
  if (state.route === "NONE") {
    state.answer = OUT_OF_SCOPE;
    return;
  }
  if (state.route === "CLARIFY") {
    state.answer = state.clarification;
    return;
  }

  if (needsRag(state.route) && !state.retrieval && state.toolCalls.length === 0) {
    state.answer = RAG_UNAVAILABLE;
    return;
  }
  
  if (state.route === "RAG" && !ragFound(state)) {
    state.answer = NOT_FOUND;
    return;
  }
  if (!ragFound(state) && state.toolCalls.length === 0) {
    state.answer = needsRag(state.route)
      ? NOT_FOUND
      : "Je n'ai pas pu obtenir les données nécessaires pour répondre. Le détail est indiqué dans la trace.";
    return;
  }

  const parts = [formatRagContext(state), formatToolContext(state)];
  if (needsRag(state.route) && !ragFound(state)) {
    parts.push("### Note\nAucun extrait documentaire pertinent n'a été trouvé pour cette question.");
  }
  if (state.mcpSummary) parts.push(`### Synthèse de l'exécution des outils\n${state.mcpSummary}`);
  if (state.warnings.length) parts.push(`### Incidents\n${state.warnings.map((w) => `- ${w}`).join("\n")}`);
  const context = parts.filter(Boolean).join("\n\n");

  try {
    const message = await llm.chat([
      { role: "system", content: loadPrompt("answer", { context }) },
      { role: "user", content: state.question },
    ]);
    state.answer = message.content?.trim() || NOT_FOUND;
  } catch (error) {
    if (!(error instanceof LLMError)) throw error;
    state.warnings.push(error.message);
    state.answer = LLM_UNAVAILABLE;
  }
}
