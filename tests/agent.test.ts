import { describe, expect, it } from "vitest";

import { type ChatMessage, LLMError, type LLMMessage, parseJson, stripReasoning } from "../app/agent/llm/client.js";
import type { ToolResult } from "../app/agent/mcp/client.js";
import { AgentGraph, buildCorpusSummary } from "../app/agent/orchestration/graph.js";
import { NOT_FOUND, OUT_OF_SCOPE, answerNode } from "../app/agent/orchestration/nodes/answer.js";
import { type ToolRunner, mcpNode } from "../app/agent/orchestration/nodes/mcpNode.js";
import { routeNode } from "../app/agent/orchestration/nodes/router.js";
import { newState, sourcesUsed } from "../app/agent/orchestration/state.js";
import { type Retrieval, type RetrievalResult, citation } from "../app/agent/rag/retriever.js";
import { FakeLLM, toolCall } from "./helpers.js";

const CHUNK = {
  id: "fiche_poulet_chair.md#1",
  source: "fiche_poulet_chair.md",
  section: "Indice de consommation",
  text: "[Poulet de chair] L'IC cible à 35 jours est inférieur ou égal à 1,75.",
};

class FakeRetriever implements Retrieval {
  constructor(private readonly found: boolean) {}
  async retrieve(query: string): Promise<RetrievalResult> {
    return {
      query,
      found: this.found,
      bestScore: this.found ? 0.88 : 0.62,
      chunks: this.found ? [{ chunk: CHUNK, rrfScore: 0.03, denseScore: 0.88 }] : [],
    };
  }
}

class FakeMCP implements ToolRunner {
  connected = true;
  domains = new Map([["get_lot_status", "BDD"], ["query_database", "BDD"], ["calculate", "CALCUL"]]);
  calls: [string, Record<string, unknown>][] = [];
  constructor(private readonly fail = false) {}
  openaiTools() {
    return [];
  }
  describeTools() {
    return "- get_lot_status : état d'un lot\n- query_database : SQL\n- calculate : calcul";
  }
  async callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    this.calls.push([name, args]);
    return this.fail
      ? { ok: false, content: "Délai dépassé : l'outil n'a pas répondu en 10 s.", durationMs: 10_000 }
      : { ok: true, content: '{"performance": {"indice_consommation": 1.871}}', durationMs: 12 };
  }
}

class DownLLM extends FakeLLM {
  constructor() {
    super([]);
  }
  override async chat(messages: ChatMessage[]): Promise<LLMMessage> {
    this.calls.push(messages);
    throw new LLMError("LLM indisponible après 3 tentatives : 429 quota");
  }
}

describe("router", () => {
  it("génerer un résumé du corpus", () => {
    const summary = buildCorpusSummary();
    expect(summary).toContain("fiche_poulet_chair.md");
    expect(summary).toContain("Indice de consommation");
  });

  it("interpreter la décision", async () => {
    const state = newState("À quel âge fait-on le rappel Newcastle ?");
    await routeNode(state, new FakeLLM([{ route: "RAG", reason: "protocole sanitaire", rag_query: "âge rappel Newcastle" }]), "corpus", "outils");
    expect(state.route).toBe("RAG");
    expect(state.ragQuery).toBe("âge rappel Newcastle");
  });

  it("basculer en mode HYBRID", async () => {
    const state = newState("???");
    await routeNode(state, new FakeLLM(["pas du json"]), "corpus", "outils");
    expect(state.route).toBe("HYBRID");
    expect(state.warnings.length).toBeGreaterThan(0);
  });
});

describe("réponses déterministes", () => {
  it("'indiquer' quand le RAG ne trouve rien", async () => {
    const state = newState("Quel est le menu de la cantine ?", "RAG");
    state.retrieval = await new FakeRetriever(false).retrieve("cantine");
    await answerNode(state, new FakeLLM([])); // no LLM call: FakeLLM would fail
    expect(state.answer).toBe(NOT_FOUND);
  });

  it("hors périmètre", async () => {
    const state = newState("Donne-moi une recette de romazava", "NONE");
    await answerNode(state, new FakeLLM([]));
    expect(state.answer).toBe(OUT_OF_SCOPE);
  });
});

describe("boucles d'outils", () => {
  it("détecter et interrompre les boucles", async () => {
    const same = () => [toolCall(String(Math.random()), "query_database", { sql: "SELECT 1" })];
    const llm = new FakeLLM([same(), same(), same(), "fin"]);
    const state = newState("Combien de lots ?", "MCP");
    const mcp = new FakeMCP();
    await mcpNode(state, llm, mcp, 5);
    expect(mcp.calls).toHaveLength(1); // the identical call is executed only once
    expect(state.warnings.some((w) => w.includes("Boucle"))).toBe(true);
  });

  it("respecter la limite d'itération", async () => {
    const llm = new FakeLLM([0, 1, 2].map((i) => [toolCall(String(i), "calculate", { expression: `${i}+1` })]));
    const state = newState("calcul", "MCP");
    await mcpNode(state, llm, new FakeMCP(), 3);
    expect(state.toolCalls).toHaveLength(3);
    expect(state.warnings.some((w) => w.includes("Limite"))).toBe(true);
  });

  it("transmettre les champs supplémentaires de tool_call au LLM", async () => {
    const signature = { google: { thought_signature: "abc123" } };
    const llm = new FakeLLM([[toolCall("1", "calculate", { expression: "1+1" }, { extra_content: signature })], "fin"]);
    await mcpNode(newState("1+1 ?", "MCP"), llm, new FakeMCP(), 3);
    const assistantTurn = llm.calls[1].find((m) => m.role === "assistant") as LLMMessage;
    expect(assistantTurn.tool_calls?.[0].extra_content).toEqual(signature);
  });

  it("MCP indisponible", async () => {
    const state = newState("Quels lots sont en cours ?", "MCP");
    await mcpNode(state, new FakeLLM([]), null);
    await answerNode(state, new FakeLLM([]));
    expect(state.answer).toContain("pas pu obtenir");
    expect(state.warnings.length).toBeGreaterThan(0);
  });
});

describe("graph complet", () => {
  it("traiter un cas d'erreur avec un outil défaillant", async () => {
    const llm = new FakeLLM([
      { route: "HYBRID", reason: "norme + donnée du lot", rag_query: "indice de consommation cible" },
      [toolCall("1", "get_lot_status", { code: "L-2026-07" })],
      "La base n'a pas répondu.",
      `Je n'ai pas pu obtenir l'IC du lot. Cible : 1,75 au plus [${citation(CHUNK)}].`,
    ]);
    const state = await new AgentGraph(llm, new FakeRetriever(true), new FakeMCP(true)).run(
      "Le lot L-2026-07 respecte-t-il l'IC cible ?",
    );
    expect(state.route).toBe("HYBRID");
    expect(state.toolCalls[0].ok).toBe(false);
    expect(state.answer).toContain("fiche_poulet_chair.md");
    const finalPrompt = llm.calls.at(-1)![0].content as string;
    expect(finalPrompt).toContain(`[${citation(CHUNK)}]`);
    expect(finalPrompt).toContain("ÉCHEC");
    expect(sourcesUsed(state)).toEqual(["RAG", "MCP:BDD"]);
  });

  it("gérer une erreur de connexion au LLM", async () => {
    const llm = new DownLLM();
    const mcp = new FakeMCP();
    const state = await new AgentGraph(llm, new FakeRetriever(true), mcp).run("Quels lots sont en cours ?");
    expect(state.route).toBeNull();
    expect(state.answer).toContain("indisponible");
    expect(llm.calls).toHaveLength(1);
    expect(mcp.calls).toHaveLength(0);
  });
});

describe("récupération du JSON", () => {
  it("supprimer les blocs de raisonnement", () => {
    expect(stripReasoning("<thought>je réfléchis</thought>\nRéponse.")).toBe("Réponse.");
    expect(parseJson('<think>{"route": "FAUX"}</think>```json\n{"route": "RAG"}\n```')).toEqual({ route: "RAG" });
    expect(parseJson('texte {pas du json} puis {"route": "NONE"} fin')).toEqual({ route: "NONE" });
  });
});
