import OpenAI, { APIConnectionError, APIError, RateLimitError } from "openai";

import { settings } from "../config.js";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
  [extra: string]: unknown; // e.g. Gemini 3's thought signature (extra_content), to send back
};

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | LLMMessage
  | { role: "tool"; tool_call_id: string; content: string };

export type LLMMessage = { role: "assistant"; content: string | null; [extra: string]: unknown; tool_calls?: ToolCall[] };

export type ToolDefinition = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type ChatOptions = { temperature?: number, tools?: ToolDefinition[], jsonMode?: boolean };

export interface LLM {
  chat(messages: ChatMessage[], options?: ChatOptions): Promise<LLMMessage>;
  chatJson(messages: ChatMessage[]): Promise<Record<string, unknown>>;
}

export class LLMError extends Error {}

const BACKOFF_SECONDS = [5, 15, 30];
const MAX_WAIT_SECONDS = 60;

export class LLMClient implements LLM {
  private readonly client: OpenAI;
  readonly model: string;

  constructor(model?: string, private readonly maxRetries = 3) {
    if (!settings.llmApiKey) {
      throw new LLMError("LLM_API_KEY manquante : copiez .env.example en .env et renseignez votre clé.");
    }
    this.model = model ?? settings.llmModel;
    
    this.client = new OpenAI({ baseURL: settings.llmBaseUrl, apiKey: settings.llmApiKey, timeout: 60_000, maxRetries: 0 });
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<LLMMessage> {
    const request: Record<string, unknown> = {
      model: this.model,
      messages,
      temperature: options.temperature ?? 0,
    };
    if (options.tools?.length) {
      request.tools = options.tools;
      request.tool_choice = "auto";
    }
    if (options.jsonMode) request.response_format = { type: "json_object" };

    let lastError: unknown;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const completion = await this.client.chat.completions.create(request as any);
        const message = completion.choices[0].message as unknown as LLMMessage;
        if (message.content) message.content = stripReasoning(message.content);
        return message;
      } catch (error) {
        const retryable =
          error instanceof RateLimitError ||
          error instanceof APIConnectionError ||
          (error instanceof APIError && (error.status ?? 0) >= 500);
        if (!retryable) {
          const status = error instanceof APIError ? ` (${error.status})` : "";
          throw new LLMError(`Erreur API LLM${status} : ${errorDetail(error)}`);
        }
        lastError = error;
      }
      if (attempt < this.maxRetries) {
        const delay = retryDelay(lastError, attempt);
        if (delay > MAX_WAIT_SECONDS) throw new LLMError(`Quota LLM épuisé : ${errorDetail(lastError)}`);
        await new Promise((r) => setTimeout(r, delay * 1000));
      }
    }
    throw new LLMError(`LLM indisponible après ${this.maxRetries} tentatives : ${errorDetail(lastError)}`);
  }

  async chatJson(messages: ChatMessage[]): Promise<Record<string, unknown>> {
    const message = await this.chat(messages, { jsonMode: true });
    return parseJson(message.content ?? "");
  }
}


function retryDelay(error: unknown, attempt: number): number {
  if (error instanceof APIError) {
    const header = error.headers?.get?.("retry-after");
    if (header && !Number.isNaN(Number(header))) return Number(header);
    const match = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(JSON.stringify(error.error ?? ""));
    if (match) return Number(match[1]) + 1;
  }
  return BACKOFF_SECONDS[Math.min(attempt - 1, BACKOFF_SECONDS.length - 1)];
}

function errorDetail(error: unknown): string {
  if (error instanceof APIError) {
    const body = Array.isArray(error.error) ? error.error[0] : error.error;
    const message = (body as any)?.error?.message ?? (body as any)?.message ?? error.message;
    return String(message).slice(0, 300);
  }
  return String(error).slice(0, 300);
}

const REASONING = /<(thought|think|thinking)>[\s\S]*?<\/\1>\s*/gi;

export function stripReasoning(text: string): string {
  return text.replace(REASONING, "").trim();
}

export function parseJson(text: string): Record<string, unknown> {
  const cleaned = stripReasoning(text);
  for (let start = cleaned.indexOf("{"); start !== -1; start = cleaned.indexOf("{", start + 1)) {
    for (let end = cleaned.lastIndexOf("}"); end > start; end = cleaned.lastIndexOf("}", end - 1)) {
      try {
        const value = JSON.parse(cleaned.slice(start, end + 1));
        if (value && typeof value === "object" && !Array.isArray(value)) return value;
      } catch {
        
      }
    }
  }
  throw new Error(`Aucun JSON dans la réponse : ${cleaned.slice(0, 200)}`);
}
