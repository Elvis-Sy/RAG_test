/**
  Interface en ligne de commande de Vokatrao-copilot
 */

import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import chalk from "chalk";

import { LLMClient, LLMError } from "./llm/client.js";
import { MCPClient } from "./mcp/client.js";
import { answerNode } from "./orchestration/nodes/answer.js";
import { mcpNode } from "./orchestration/nodes/mcpNode.js";
import { ragNode } from "./orchestration/nodes/ragNode.js";
import { newState, sourcesUsed } from "./orchestration/state.js";
import { Retriever, citation } from "./rag/retriever.js";

async function ask(llm: LLMClient, retriever: Retriever, mcp: MCPClient, question: string): Promise<void> {
  const state = newState(question, "HYBRID");
  await ragNode(state, retriever);
  await mcpNode(state, llm, mcp);
  await answerNode(state, llm);

  console.log(`\n${chalk.green.bold("Réponse")}\n${state.answer}\n`);
  console.log(chalk.dim(`Sources utilisées : ${sourcesUsed(state).join(" + ") || "aucune"}`));
  for (const item of state.retrieval?.chunks ?? []) {
    console.log(chalk.dim(`   - ${citation(item.chunk)}  (cos ${item.denseScore.toFixed(3)})`));
  }
  for (const call of state.toolCalls) {
    console.log(chalk.dim(`   - [${call.domain}] ${call.name} ${JSON.stringify(call.arguments)} -> ${call.ok ? "ok" : "erreur"} (${call.durationMs} ms)`));
  }
  for (const warning of state.warnings) console.log(chalk.yellow(`⚠ ${warning}`));
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ 
    options: { question: { type: "string", short: "q" } },
    allowPositionals: true, 
  });
  const question = values.question ?? (positionals.length ? positionals.join(" ") : undefined);

  let llm: LLMClient;
  let retriever: Retriever;
  const mcp = new MCPClient();
  try {
    llm = new LLMClient();
    console.log(chalk.dim("Chargement de l'index et du modèle d'embeddings..."));
    retriever = await Retriever.fromDisk();
    await mcp.connect();
    console.log(`${chalk.green("Serveur MCP connecté")} : ${mcp.tools.length} outils`);
  } catch (error) {
    console.error(chalk.red((error as Error).message));
    await mcp.close();
    return 1;
  }

  try {
    if (question) {
      await ask(llm, retriever, mcp, question);
    } else {
      console.log(chalk.bold("Vokatrao-copilot : posez votre question ('exit' pour quitter)."));
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        while (true) {
          const question = (await rl.question(chalk.blue.bold("\nVous > "))).trim();
          if (["exit", "quit", "q"].includes(question.toLowerCase())) break;
          if (question) await ask(llm, retriever, mcp, question);
        }
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) throw error; // Ctrl+C / Ctrl+D
      } finally {
        rl.close();
      }
    }
  } catch (error) {
    if (error instanceof LLMError) console.error(chalk.red(error.message));
    else throw error;
  } finally {
    await mcp.close();
  }
  return 0;
}

process.exitCode = await main();
