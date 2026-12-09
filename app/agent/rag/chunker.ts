import type { Document } from "./loader.js";

export type Chunk = {
  id: string;
  source: string;
  section: string;
  text: string;
};

const HEADING = /^(#{1,3})\s+(.+?)\s*$/;

function splitSections(text: string): [string, string, string][] {
  let title = "";
  let section = "";
  let current: string[] = [];
  const sections: [string, string, string][] = [];

  const flush = () => {
    const body = current.join("\n").trim();
    if (body) sections.push([title, section || title, body]);
    current = [];
  };

  for (const line of text.split(/\r?\n/)) {
    const match = HEADING.exec(line);
    if (match) {
      flush();
      if (match[1].length === 1) {
        title = match[2];
        section = "";
      } else {
        section = match[2];
      }
    } else {
      current.push(line);
    }
  }
  flush();
  return sections;
}

export function splitText(text: string, size: number, overlap: number): string[] {
  if (text.length <= size) return [text];

  let separator = "";
  let parts: string[] = [];
  for (const candidate of ["\n\n", "\n", ". ", " "]) {
    parts = text.split(candidate).filter((p) => p.trim());
    if (parts.length > 1) {
      separator = candidate;
      break;
    }
  }
  if (!separator) {
    const pieces: string[] = [];
    for (let i = 0; i < text.length; i += size - overlap) pieces.push(text.slice(i, i + size));
    return pieces;
  }

  const chunks: string[] = [];
  let current = "";
  for (const part of parts) {
    const candidate = current ? `${current}${separator}${part}` : part;
    if (candidate.length <= size) {
      current = candidate;
      continue;
    }
    if (current) {
      chunks.push(current);
      let tail = overlap ? current.slice(-overlap) : "";
      
      if (tail.includes(" ")) tail = tail.slice(tail.indexOf(" ") + 1);
      current = tail ? `${tail}${separator}${part}` : part;
    } else {
      current = part;
    }
    if (current.length > size) {
      const sub = splitText(current, size, overlap);
      chunks.push(...sub.slice(0, -1));
      current = sub[sub.length - 1];
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function chunkDocument(doc: Document, size = 800, overlap = 120): Chunk[] {
  const chunks: Chunk[] = [];
  for (const [title, section, body] of splitSections(doc.text)) {
    const context = section !== title ? `${title} > ${section}` : title;
    for (const piece of splitText(body, size, overlap)) {
      chunks.push({ id: `${doc.source}#${chunks.length}`, source: doc.source, section, text: `[${context}]\n${piece.trim()}` });
    }
  }
  return chunks;
}

export function chunkCorpus(docs: Document[], size = 800, overlap = 120): Chunk[] {
  return docs.flatMap((doc) => chunkDocument(doc, size, overlap));
}
