import type { RetrievalResult } from "../rag/retriever.js";

export const ROUTES = ["RAG", "MCP", "HYBRID", "NONE", "CLARIFY"] as const;
export type Route = (typeof ROUTES)[number];

export const needsRag = (route: Route | null) => route === "RAG" || route === "HYBRID";
export const needsMcp = (route: Route | null) => route === "MCP" || route === "HYBRID";

export type ToolCallRecord = {
  name: string;
  domain: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  result: string;
  durationMs: number;
};

export type AgentState = {
  question: string;
  route: Route | null;
  routeReason: string;
  ragQuery: string;
  clarification: string;
  retrieval: RetrievalResult | null;
  toolCalls: ToolCallRecord[];
  mcpSummary: string;
  answer: string;
  warnings: string[];
  timingsMs: Record<string, number>;
};

export function newState(question: string, route: Route | null = null): AgentState {
  return {
    question: question.trim(),
    route,
    routeReason: "",
    ragQuery: "",
    clarification: "",
    retrieval: null,
    toolCalls: [],
    mcpSummary: "",
    answer: "",
    warnings: [],
    timingsMs: {},
  };
}

export const ragFound = (state: AgentState) => state.retrieval?.found === true;

export function sourcesUsed(state: AgentState): string[] {
  const used = ragFound(state) ? ["RAG"] : [];
  return [...used, ...[...new Set(state.toolCalls.map((c) => `MCP:${c.domain}`))].sort()];
}
