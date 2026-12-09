import { settings } from "../config.js";

export interface Embedder {
  embedPassages(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

type Extractor = (texts: string[], options: { pooling: "mean"; normalize: boolean }) => Promise<{ tolist(): number[][] }>;

export class TransformersEmbedder implements Embedder {
  private extractor: Promise<Extractor> | null = null;

  constructor(readonly modelName: string = settings.embeddingModel) {}

  private load(): Promise<Extractor> {
    this.extractor ??= import("@huggingface/transformers").then(
      ({ pipeline }) => pipeline("feature-extraction", this.modelName, { dtype: "fp32" }) as unknown as Promise<Extractor>,
    );
    return this.extractor;
  }

  private get usesE5Prefixes(): boolean {
    return this.modelName.toLowerCase().includes("e5");
  }

  async embedPassages(texts: string[], batchSize = 16): Promise<number[][]> {
    const extractor = await this.load();
    const inputs = this.usesE5Prefixes ? texts.map((t) => `passage: ${t}`) : texts;
    const vectors: number[][] = [];
    for (let i = 0; i < inputs.length; i += batchSize) {
      const output = await extractor(inputs.slice(i, i + batchSize), { pooling: "mean", normalize: true });
      vectors.push(...output.tolist());
    }
    return vectors;
  }

  async embedQuery(text: string): Promise<number[]> {
    const extractor = await this.load();
    const output = await extractor([this.usesE5Prefixes ? `query: ${text}` : text], { pooling: "mean", normalize: true });
    return output.tolist()[0];
  }
}
