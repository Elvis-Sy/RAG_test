import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ChatMessage, type ChatOptions, type LLM, type LLMMessage, type ToolCall, parseJson } from "../app/agent/llm/client.js";

import { seed } from "../scripts/seed.js";

export function seedTempDb(): string {
  const path = join(mkdtempSync(join(tmpdir(), "agri-")), "agri.db");
  process.env.AGRI_DB_PATH = path;
  seed();
  return path;
}

export function toolCall(id: string, name: string, args: Record<string, unknown>, extra: Record<string, unknown> = {}): ToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) }, ...extra };
}

export class FakeLLM implements LLM {
  readonly calls: ChatMessage[][] = [];
  constructor(private readonly responses: (string | ToolCall[] | Record<string, unknown>)[]) {}

  async chat(messages: ChatMessage[], _options: ChatOptions = {}): Promise<LLMMessage> {
    this.calls.push(structuredClone(messages));
    const response = this.responses.shift();
    if (response === undefined) throw new Error("FakeLLM : plus de réponse scriptée");
    if (Array.isArray(response)) return { role: "assistant", content: null, tool_calls: response };
    return { role: "assistant", content: typeof response === "string" ? response : JSON.stringify(response) };
  }

  async chatJson(messages: ChatMessage[]): Promise<Record<string, unknown>> {
    return parseJson((await this.chat(messages, { jsonMode: true })).content ?? "");
  }
}
