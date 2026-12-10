import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

import chalk from "chalk";
import Table from "cli-table3";

import { type AgentState, sourcesUsed } from "./orchestration/state.js";
import { citation } from "./rag/retriever.js";

const round = (x: number, digits: number) => Math.round(x * 10 ** digits) / 10 ** digits;

export function toRecord(state: AgentState) {
  const r = state.retrieval;
  return {
    timestamp: new Date().toISOString(),
    question: state.question,
    route: state.route,
    route_reason: state.routeReason,
    sources_used: sourcesUsed(state),
    rag: r && {
      query: r.query,
      found: r.found,
      best_score: round(r.bestScore, 4),
      chunks: r.chunks.map((c) => ({ citation: citation(c.chunk), dense_score: round(c.denseScore, 4), rrf: round(c.rrfScore, 5) })),
    },
    tool_calls: state.toolCalls.map((call) => ({
      tool: call.name,
      domain: call.domain,
      arguments: call.arguments,
      ok: call.ok,
      duration_ms: call.durationMs,
      result_preview: call.result.slice(0, 300),
    })),
    warnings: state.warnings,
    timings_ms: state.timingsMs,
    answer: state.answer,
  };
}

export function writeJsonl(state: AgentState, path: string): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, `${JSON.stringify(toRecord(state))}\n`, "utf-8");
}

export function render(state: AgentState): void {
  console.log(`${chalk.bold.cyan("Route")} : ${state.route ?? "?"}  ${chalk.dim(`(${state.routeReason})`)}`);
  console.log(`${chalk.bold.cyan("Sources utilisées")} : ${sourcesUsed(state).join(" + ") || "aucune source"}`);

  const r = state.retrieval;
  if (r) {
    const status = r.found ? chalk.green("pertinent") : chalk.red("sous le seuil");
    console.log(`${chalk.bold.cyan("RAG")} : meilleur score ${r.bestScore.toFixed(3)} -> ${status}`);
    if (r.found) {
      for (const c of r.chunks) console.log(`   - ${citation(c.chunk)}  ${chalk.dim(`(cos ${c.denseScore.toFixed(3)})`)}`);
    }
  }

  if (state.toolCalls.length) {
    const table = new Table({ head: ["Outil", "Domaine", "Arguments", "Statut", "ms"], colWidths: [20, 9, 50, 8, 8], wordWrap: true, style: { head: ["blue"] } });
    for (const call of state.toolCalls) {
      table.push([call.name, call.domain, JSON.stringify(call.arguments).slice(0, 140), call.ok ? chalk.green("ok") : chalk.red("erreur"), call.durationMs]);
    }
    console.log(table.toString());
  }

  for (const warning of state.warnings) console.log(chalk.yellow(`⚠ ${warning}`));
  console.log(chalk.dim(`Durées : ${Object.entries(state.timingsMs).map(([k, v]) => `${k} ${v} ms`).join(", ")}`));
}
