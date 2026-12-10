import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { PROJECT_ROOT, settings } from "../config.js";
import type { ToolDefinition } from "../llm/client.js";

export type ToolResult = { ok: boolean; content: string; durationMs: number };

type McpTool = { name: string; description?: string; inputSchema: Record<string, unknown> };

const DOMAIN_TAG = /^\[(\w+)\]\s*/;
const SERVER_ENTRY = join(PROJECT_ROOT, "app", "mcp-server", "server.ts");

export class MCPClient {
  timeoutMs: number;
  tools: McpTool[] = [];
  domains = new Map<string, string>();
  private client: Client | null = null;
  private stderrTail = "";

  constructor(options: { timeoutMs?: number } = {}) {
    this.timeoutMs = options.timeoutMs ?? settings.mcpToolTimeoutMs;
  }

  async connect(): Promise<void> {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", SERVER_ENTRY],
      cwd: PROJECT_ROOT,
      env: Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined)) as Record<string, string>,
      stderr: "pipe",
    });
    
    transport.stderr?.on("data", (chunk) => {
      this.stderrTail = (this.stderrTail + String(chunk)).slice(-1000);
    });
    const client = new Client({ name: "agri-agent", version: "1.0.0" });
    try {
      await client.connect(transport, { timeout: 30_000 });
    } catch (error) {
      throw new Error(`Le serveur MCP n'a pas démarré : ${(error as Error).message}\n${this.stderrTail}`);
    }
    this.client = client;
    this.tools = (await client.listTools()).tools as McpTool[];
    for (const tool of this.tools) {
      this.domains.set(tool.name, DOMAIN_TAG.exec(tool.description ?? "")?.[1] ?? "MCP");
    }
  }

  async close(): Promise<void> {
    await this.client?.close();
    this.client = null;
  }

  get connected(): boolean {
    return this.client !== null;
  }

  openaiTools(): ToolDefinition[] {
    return this.tools.map((tool) => ({
      type: "function",
      function: {
        name: tool.name,
        description: tool.description ?? "",
        parameters: tool.inputSchema ?? { type: "object", properties: {} },
      },
    }));
  }

  describeTools(): string {
    return this.tools.map((t) => `- ${t.name} : ${(t.description ?? "").split("\n")[0]}`).join("\n");
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<ToolResult> {
    const start = performance.now();
    const elapsed = () => Math.round(performance.now() - start);

    if (!this.client) return { ok: false, content: "Serveur MCP non connecté.", durationMs: 0 };
    if (!this.domains.has(name)) {
      return { ok: false, content: `Outil inconnu : ${name}. Outils disponibles : ${[...this.domains.keys()].sort().join(", ")}`, durationMs: 0 };
    }
    try {
      const result = await this.client.callTool({ name, arguments: args }, undefined, { timeout: this.timeoutMs });
      const blocks = (result.content ?? []) as { type: string; text?: string }[];
      const text = blocks.map((b) => b.text ?? "").join("\n").trim();
      return { ok: !result.isError, content: text || "(résultat vide)", durationMs: elapsed() };
    } catch (error) {
      const message = (error as Error).message ?? String(error);
      if (/timed out|timeout/i.test(message)) {
        return { ok: false, content: `Délai dépassé : l'outil ${name} n'a pas répondu en ${this.timeoutMs / 1000} s.`, durationMs: elapsed() };
      }
      return { ok: false, content: `Échec de l'appel MCP ${name} : ${message}`, durationMs: elapsed() };
    }
  }
}
