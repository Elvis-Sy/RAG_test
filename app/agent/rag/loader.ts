/** Loads the documents of the corpus (Markdown / text). */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";

export type Document = { source: string; text: string }; // source = file name

const SUPPORTED_EXTENSIONS = new Set([".md", ".txt"]);

export function loadCorpus(corpusDir: string): Document[] {
  if (!existsSync(corpusDir)) throw new Error(`Dossier de corpus introuvable : ${corpusDir}`);
  const documents = readdirSync(corpusDir)
    .filter((name) => SUPPORTED_EXTENSIONS.has(extname(name).toLowerCase()))
    .sort()
    .map((name) => ({ source: name, text: readFileSync(join(corpusDir, name), "utf-8") }));
  if (documents.length === 0) throw new Error(`Aucun document .md/.txt dans ${corpusDir}`);
  return documents;
}
