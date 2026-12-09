import { settings } from "../config.js";
import type { Chunk } from "./chunker.js";
import { type Embedder, TransformersEmbedder } from "./embeddings.js";
import { type SearchIndex, VectorStore } from "./vectorStore.js";

const RRF_K = 60;
const CANDIDATES = 10;

export type RetrievedChunk = { chunk: Chunk; rrfScore: number; denseScore: number };

export type RetrievalResult = { query: string; found: boolean; bestScore: number; chunks: RetrievedChunk[] };

export const citation = (chunk: Chunk) => `${chunk.source} | ${chunk.section}`;

export interface Retrieval {
  retrieve(query: string): Promise<RetrievalResult>;
}

export class Retriever implements Retrieval {
  constructor(
    readonly store: SearchIndex,
    readonly embedder: Embedder,
    private readonly topK = settings.topK,
    private readonly minScore = settings.minScore,
  ) {}

  static async fromDisk(options: { minScore?: number } = {}): Promise<Retriever> {
    const store = new VectorStore(settings.indexDir);
    await store.load();
    return new Retriever(store, new TransformersEmbedder(), settings.topK, options.minScore ?? settings.minScore);
  }

  async retrieve(query: string): Promise<RetrievalResult> {
    const dense = await this.store.denseSearch(await this.embedder.embedQuery(query), CANDIDATES);
    const lexical = this.store.bm25Search(query, CANDIDATES);

    const denseScores = new Map(dense.map((d) => [d.chunk.id, d.score]));
    const fused = new Map<string, RetrievedChunk>();
    for (const results of [dense, lexical]) {
      results.forEach(({ chunk }, index) => {
        const entry = fused.get(chunk.id) ?? { chunk, rrfScore: 0, denseScore: denseScores.get(chunk.id) ?? 0 };
        entry.rrfScore += 1 / (RRF_K + index + 1);
        fused.set(chunk.id, entry);
      });
    }

    const chunks = [...fused.values()].sort((a, b) => b.rrfScore - a.rrfScore).slice(0, this.topK);
    const bestScore = Math.max(0, ...denseScores.values());
    return { query, found: bestScore >= this.minScore, bestScore, chunks };
  }
}
