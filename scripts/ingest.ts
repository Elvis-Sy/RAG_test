import { settings } from "../app/agent/config.js";
import { chunkCorpus } from "../app/agent/rag/chunker.js";
import { TransformersEmbedder } from "../app/agent/rag/embeddings.js";
import { loadCorpus } from "../app/agent/rag/loader.js";
import { VectorStore } from "../app/agent/rag/vectorStore.js";

const start = performance.now();
const docs = loadCorpus(settings.corpusDir);
const chunks = chunkCorpus(docs, settings.chunkSize, settings.chunkOverlap);

console.log(`${docs.length} documents -> ${chunks.length} chunks`);

const counts = new Map<string, number>();
for (const c of chunks) counts.set(c.source, (counts.get(c.source) ?? 0) + 1);
for (const [source, count] of [...counts].sort()) console.log(`  - ${source}: ${count} chunks`);

console.log(`Calcul des embeddings (${settings.embeddingModel})...`);
const embeddings = await new TransformersEmbedder().embedPassages(chunks.map((c) => c.text));

await new VectorStore(settings.indexDir).build(chunks, embeddings);
console.log(`Index écrit dans ${settings.indexDir} en ${((performance.now() - start) / 1000).toFixed(1)} s`);
