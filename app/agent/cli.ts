/**
  Interface en ligne de commande de Vokatrao-copilot
 */

import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import chalk from "chalk";

import { settings } from "./config.js";
import { LLMClient, LLMError } from "./llm/client.js";
import { MCPClient } from "./mcp/client.js";
import { AgentGraph } from "./orchestration/graph.js";
import { Retriever } from "./rag/retriever.js";
import { render, writeJsonl } from "./tracing.js";

async function ask(agent: AgentGraph, question: string, showTrace: boolean): Promise<void> {
  console.log(chalk.dim("Réflexion en cours..."));
  const state = await agent.run(question);

  console.log(`\n${chalk.green.bold("Réponse >")} ${state.answer}\n`);
  if (showTrace) render(state);
  writeJsonl(state, settings.traceFile);
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ 
    options: { 
      question: { type: "string", short: "q" },
      "no-trace": { type: "boolean", default: false },
    },
    allowPositionals: true, 
  });
  const question = values.question ?? (positionals.length ? positionals.join(" ") : undefined);
  const showTrace = !values["no-trace"];

  let llm: LLMClient;
  let retriever: Retriever;
  try {
    llm = new LLMClient();
    console.log(chalk.dim("Chargement de l'index et du modèle d'embeddings..."));
    retriever = await Retriever.fromDisk();
  } catch (error) {
    console.error(chalk.red((error as Error).message));
    return 1;
  }

  let mcp: MCPClient | null = new MCPClient();
  try {
    await mcp.connect();
    console.log(`${chalk.green("Serveur MCP connecté")} : ${mcp.tools.length} outils`);
  } catch (error) {
    console.log(chalk.yellow(`Serveur MCP indisponible (${(error as Error).message}) : mode dégradé, RAG seul.`));
    await mcp.close();
    mcp = null;
  }

  const agent = new AgentGraph(llm, retriever, mcp);

  try {
    if (question) {
      await ask(agent, question, showTrace);
    } else {
      console.log(chalk.bold("Vokatrao-copilot : posez votre question ('exit' pour quitter)."));
      const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "" })
      try {
        while (true) {
          const question = (await rl.question(chalk.blue.bold("\nVous > "))).trim();
          if (["exit", "quit", "q"].includes(question.toLowerCase())) break;
          if (question) await ask(agent, question, showTrace);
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
    await mcp?.close();
  }
  return 0;
}

process.exitCode = await main();
