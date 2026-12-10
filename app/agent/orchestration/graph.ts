import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { settings } from "../config.js";
import { type LLM, LLMError } from "../llm/client.js";
import type { Retrieval } from "../rag/retriever.js";
import { LLM_UNAVAILABLE, answerNode } from "./nodes/answer.js";
import { type ToolRunner, mcpNode } from "./nodes/mcpNode.js";
import { ragNode } from "./nodes/ragNode.js";
import { routeNode } from "./nodes/router.js";
import { type AgentState, needsMcp, needsRag, newState } from "./state.js";

export function buildCorpusSummary(corpusDir = settings.corpusDir): string {
  return readdirSync(corpusDir)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => {
      const text = readFileSync(join(corpusDir, name), "utf-8");
      const title = /^# (.+)$/m.exec(text)?.[1] ?? name;
      const sections = [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim());
      return `- ${name} : ${title.trim()} (${sections.join(", ")})`;
    })
    .join("\n");
}

async function timed<T>(state: AgentState, name: string, fn: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await fn();
  } finally {
    state.timingsMs[name] = Math.round(performance.now() - start);
  }
}

export class AgentGraph {
  private readonly corpusSummary = buildCorpusSummary();

  constructor(
    private readonly llm: LLM,
    private readonly retriever: Retrieval,
    private readonly mcp: ToolRunner | null,
  ) {}

  async run(question: string): Promise<AgentState> {
    const state = newState(question);
    const toolsSummary = this.mcp?.connected ? this.mcp.describeTools() : "";

    try {
      await timed(state, "router", () => routeNode(state, this.llm, this.corpusSummary, toolsSummary));
    } catch (error) {
      if (!(error instanceof LLMError)) throw error;
      state.warnings.push(`Routeur : ${error.message}`);
      state.answer = LLM_UNAVAILABLE;
      return state;
    }
    if (needsRag(state.route)) await timed(state, "rag", () => ragNode(state, this.retriever));
    if (needsMcp(state.route)) await timed(state, "mcp", () => mcpNode(state, this.llm, this.mcp));
    await timed(state, "answer", () => answerNode(state, this.llm));
    return state;
  }
}
