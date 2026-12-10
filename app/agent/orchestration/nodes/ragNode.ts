import { type Retrieval, citation } from "../../rag/retriever.js";
import { type AgentState, ragFound } from "../state.js";

export async function ragNode(state: AgentState, retriever: Retrieval): Promise<void> {
  try {
    state.retrieval = await retriever.retrieve(state.ragQuery || state.question);
  } catch (error) {
    state.warnings.push(`Recherche documentaire impossible : ${(error as Error).message}`);
  }
}

export function formatRagContext(state: AgentState): string {
  if (!ragFound(state)) return "";
  const blocks = state.retrieval!.chunks.map(
    (item) => `<extrait source="[${citation(item.chunk)}]">\n${item.chunk.text}\n</extrait>`,
  );
  return `### Extraits documentaires\n${blocks.join("\n\n")}`;
}
