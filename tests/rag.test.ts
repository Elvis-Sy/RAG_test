import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { settings } from "../app/agent/config.js";
import { tokenize } from "../app/agent/rag/bm25.js";
import { chunkCorpus, chunkDocument } from "../app/agent/rag/chunker.js";
import type { Embedder } from "../app/agent/rag/embeddings.js";
import { type Document, loadCorpus } from "../app/agent/rag/loader.js";
import { Retriever, citation } from "../app/agent/rag/retriever.js";
import { VectorStore } from "../app/agent/rag/vectorStore.js";

const DOC: Document = {
  source: "test.md",
  text:
    "# Politique test\n\n## Livraison\n\nLa livraison est offerte dès 1500 euros.\n\n" +
    "## Retours\n\nLes retours sont acceptés sous 30 jours.\n",
};

describe("chunking", () => {
  it("découpage des en-têtes", () => {
    const chunks = chunkDocument(DOC);
    expect(chunks.map((c) => c.section)).toEqual(["Livraison", "Retours"]);
    expect(chunks[0].text.startsWith("[Politique test > Livraison]")).toBe(true);
    expect(chunks[1].text).toContain("30 jours");
    expect(chunks[1].text).not.toContain("1500");
  });

  it("respect des chevauchements", () => {
    const long = `# T\n\n## S\n\n${Array.from({ length: 200 }, (_, i) => `Phrase numéro ${i} sur un sujet donné.`).join(" ")}`;
    const chunks = chunkDocument({ source: "long.md", text: long }, 300, 60);
    expect(chunks.length).toBeGreaterThan(5);
    const prefix = "[T > S]\n".length;
    expect(chunks.every((c) => c.text.length - prefix <= 300)).toBe(true);
    const tail = chunks[0].text.slice(-30).split(" ").slice(1).join(" ");
    expect(chunks[1].text).toContain(tail); // overlap
  });

  it("découpage le corpus en sections citables", () => {
    const chunks = chunkCorpus(loadCorpus(settings.corpusDir));
    expect(chunks.length).toBeGreaterThanOrEqual(30);
    expect(chunks.every((c) => c.section && c.source.endsWith(".md"))).toBe(true);
    expect(new Set(chunks.map((c) => c.id)).size).toBe(chunks.length);
  });

  it("tokenizer les mots", () => {
    expect(tokenize("Quel est le délai de remboursement ?")).toEqual(["delai", "remboursement"]);
  });
});

class KeywordEmbedder implements Embedder {
  private vec(text: string): number[] {
    const vocab = ["livraison", "offerte", "retours", "jours", "remboursement", "garantie", "cantine"];
    const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
    const v = [...vocab.map((w) => words.filter((x) => x === w).length), 0.01];
    const norm = Math.hypot(...v);
    return v.map((x) => x / norm);
  }
  async embedPassages(texts: string[]) {
    return texts.map((t) => this.vec(t));
  }
  async embedQuery(text: string) {
    return this.vec(text);
  }
}

async function makeRetriever(): Promise<Retriever> {
  const chunks = chunkDocument(DOC);
  const embedder = new KeywordEmbedder();
  const store = new VectorStore(mkdtempSync(join(tmpdir(), "novalys-index-")));
  await store.build(chunks, await embedder.embedPassages(chunks.map((c) => c.text)));
  return new Retriever(store, embedder, 2, 0.5);
}

describe("recherche hybride", () => {
  it("trouver les chunks pertinents", async () => {
    const result = await (await makeRetriever()).retrieve("délai des retours");
    expect(result.found).toBe(true);
    expect(citation(result.chunks[0].chunk)).toBe("test.md | Retours");
  });

  it("vérifier le seuil de pertinence", async () => {
    const result = await (await makeRetriever()).retrieve("menu de la cantine");
    expect(result.found).toBe(false);
    expect(result.bestScore).toBeLessThan(0.5);
  });
});
