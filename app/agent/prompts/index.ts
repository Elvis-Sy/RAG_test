/** Prompts stored as Markdown files (easier to read, review and diff). */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = dirname(fileURLToPath(import.meta.url));

export function loadPrompt(name: string, variables: Record<string, string> = {}): string {
  let text = readFileSync(join(DIR, `${name}.md`), "utf-8");
  for (const [key, value] of Object.entries(variables)) text = text.replaceAll(`{{${key}}}`, value);
  return text;
}
