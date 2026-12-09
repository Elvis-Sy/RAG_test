/**
  Interface en ligne de commande de Vokatrao-copilot
 */

import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";

import chalk from "chalk";

import { LLMClient, LLMError } from "./llm/client.js";
import { loadPrompt } from "./prompts/index.js";
import { type RetrievalResult, Retriever, citation } from "./rag/retriever.js";

const NOT_FOUND =
  "Je ne trouve pas cette information dans les documents de l'exploitation. " +
  "Je préfère ne pas répondre plutôt que de donner une information non vérifiée.";

function formatExcerpts(result: RetrievalResult): string {
  return result.chunks
    .map((item) => `<extrait source="[${citation(item.chunk)}]">\n${item.chunk.text}\n</extrait>`)
    .join("\n\n");
}

async function ask(llm: LLMClient, retriever: Retriever, question: string): Promise<void> {
  const result = await retriever.retrieve(question);
  let answer: string;
  if (!result.found) {
    answer = NOT_FOUND;
  } else {
    const message = await llm.chat([
      { role: "system", content: loadPrompt("answer", { context: formatExcerpts(result) }) },
      { role: "user", content: question },
    ]);
    answer = message.content?.trim() || NOT_FOUND;
  }

  console.log(`\n${chalk.green.bold("Réponse")}\n${answer}\n`);
  console.log(chalk.dim(`Meilleur score : ${result.bestScore.toFixed(3)} -> ${result.found ? "pertinent" : "sous le seuil"}`));
  for (const item of result.chunks) {
    console.log(chalk.dim(`   - ${citation(item.chunk)}  (cos ${item.denseScore.toFixed(3)})`));
  }
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({ 
    options: { question: { type: "string", short: "q" } },
    allowPositionals: true, 
  });
  const question = values.question ?? (positionals.length ? positionals.join(" ") : undefined);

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

  try {
    if (question) {
      await ask(llm, retriever, question);
    } else {
      console.log(chalk.bold("AgriCopilot : posez votre question ('exit' pour quitter)."));
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        while (true) {
          const question = (await rl.question(chalk.blue.bold("\nVous > "))).trim();
          if (["exit", "quit", "q"].includes(question.toLowerCase())) break;
          if (question) await ask(llm, retriever, question);
        }
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) throw error;
      } finally {
        rl.close();
      }
    }
  } catch (error) {
    if (error instanceof LLMError) console.error(chalk.red(error.message));
    else throw error;
  }
  return 0;
}

process.exitCode = await main();
