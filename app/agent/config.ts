/** Configuration centralisée (variables d'environnement / fichier .env). */

import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import dotenv from "dotenv";

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: join(PROJECT_ROOT, ".env"), quiet: true });

const env = (name: string, fallback: string) => process.env[name] ?? fallback;

export const settings = {
  // LLM (API compatible OpenAI)
  llmBaseUrl: env("LLM_BASE_URL", "https://api.groq.com/openai/v1"),
  llmApiKey: env("LLM_API_KEY", ""),
  llmModel: env("LLM_MODEL", "llama-3.3-70b-versatile"),

  // RAG
  corpusDir: join(PROJECT_ROOT, "corpus"),
  indexDir: join(PROJECT_ROOT, "data", "index"),
  embeddingModel: env("EMBEDDING_MODEL", "Xenova/multilingual-e5-small"),
  topK: Number(env("RAG_TOP_K", "4")),
  minScore: Number(env("RAG_MIN_SCORE", "0.82")),
  chunkSize: 800,
  chunkOverlap: 120,

  //MCP
  mcpToolTimeoutMs: Number(env("MCP_TOOL_TIMEOUT", "10")) * 1000,
  maxToolIterations: Number(env("MAX_TOOL_ITERATIONS", "5")),

  //Logs
  traceFile: join(PROJECT_ROOT, "logs", "trace.jsonl"),
} as const;
