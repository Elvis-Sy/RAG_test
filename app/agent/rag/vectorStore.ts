
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as lancedb from "@lancedb/lancedb";

import { BM25 } from "./bm25.js";
import type { Chunk } from "./chunker.js";

const TABLE = "andri_chunks";

export type Scored = { chunk: Chunk; score: number };

export interface SearchIndex {
  readonly size: number;
  denseSearch(queryEmbedding: number[], k: number): Promise<Scored[]>; // score = cosinus similarity
  bm25Search(query: string, k: number): Scored[];
}

export class VectorStore implements SearchIndex {
  private chunks: Chunk[] = [];
  private byId = new Map<string, Chunk>();
  private bm25: BM25 | null = null;
  private table: lancedb.Table | null = null;

  constructor(private readonly indexDir: string) {}

  private get chunksFile(): string {
    return join(this.indexDir, "chunks.json");
  }

  get size(): number {
    return this.chunks.length;
  }

  // ---------- build ----------
  async build(chunks: Chunk[], embeddings: number[][]): Promise<void> {
    mkdirSync(this.indexDir, { recursive: true });
    const db = await lancedb.connect(join(this.indexDir, "lancedb"));
    const rows = chunks.map((c, i) => ({ ...c, vector: embeddings[i] }));
    this.table = await db.createTable(TABLE, rows, { mode: "overwrite" });
    writeFileSync(this.chunksFile, JSON.stringify(chunks, null, 1), "utf-8");
    this.setChunks(chunks);
  }

  // ---------- load ----------
  async load(): Promise<void> {
    if (!existsSync(this.chunksFile)) throw new Error("Index absent. Lancez d'abord : npm run ingest");
    const db = await lancedb.connect(join(this.indexDir, "lancedb"));
    this.table = await db.openTable(TABLE);
    this.setChunks(JSON.parse(readFileSync(this.chunksFile, "utf-8")) as Chunk[]);
  }

  private setChunks(chunks: Chunk[]): void {
    this.chunks = chunks;
    this.byId = new Map(chunks.map((c) => [c.id, c]));
    this.bm25 = new BM25(chunks.map((c) => c.text));
  }

  // ---------- search ----------
  async denseSearch(queryEmbedding: number[], k: number): Promise<Scored[]> {
    if (!this.table) throw new Error("index not loaded");
    const rows = await this.table
      .vectorSearch(queryEmbedding)
      .distanceType("cosine")
      .limit(Math.min(k, this.chunks.length))
      .toArray();
    
    return rows.map((row: { id: string; _distance: number }) => ({ chunk: this.byId.get(row.id)!, score: 1 - row._distance }));
  }

  bm25Search(query: string, k: number): Scored[] {
    if (!this.bm25) throw new Error("index not loaded");
    const scores = this.bm25.scores(query);
    return this.chunks
      .map((chunk, i) => ({ chunk, score: scores[i] }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}
