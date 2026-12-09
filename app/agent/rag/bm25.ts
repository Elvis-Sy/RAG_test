
const STOPWORDS = new Set(
  ("le la les un une des du de d l et ou a au aux en dans par pour sur avec sans ce ces cette " +
    "est sont qui que quoi quel quelle quels quelles se sa son ses leur leurs il elle on nous vous " +
    "ils elles je tu y ne pas plus moins comment combien quand est-ce").split(" "),
);

export function tokenize(text: string): string[] {
  const normalized = text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  return (normalized.match(/[a-z0-9]+/g) ?? []).filter((t) => !STOPWORDS.has(t));
}

export class BM25 {
  private readonly docs: Map<string, number>[];
  private readonly lengths: number[];
  private readonly avgLength: number;
  private readonly idf = new Map<string, number>();

  constructor(corpus: string[], private readonly k1 = 1.5, private readonly b = 0.75) {
    const tokenized = corpus.map(tokenize);
    this.lengths = tokenized.map((t) => t.length);
    this.avgLength = this.lengths.reduce((a, n) => a + n, 0) / Math.max(tokenized.length, 1);
    this.docs = tokenized.map((tokens) => {
      const tf = new Map<string, number>();
      for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
      return tf;
    });
    const df = new Map<string, number>();
    for (const tf of this.docs) for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    const n = this.docs.length;
    
    for (const [t, freq] of df) this.idf.set(t, Math.log(1 + (n - freq + 0.5) / (freq + 0.5)));
  }

  scores(query: string): number[] {
    const terms = tokenize(query);
    return this.docs.map((tf, i) => {
      const norm = this.k1 * (1 - this.b + (this.b * this.lengths[i]) / this.avgLength);
      return terms.reduce((score, t) => {
        const freq = tf.get(t) ?? 0;
        return freq ? score + (this.idf.get(t) ?? 0) * ((freq * (this.k1 + 1)) / (freq + norm)) : score;
      }, 0);
    });
  }
}
