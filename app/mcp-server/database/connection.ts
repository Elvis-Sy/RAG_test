import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = resolve(HERE, "../../..");
export const SCHEMA_PATH = join(HERE, "schema.sql");

export function dbPath(): string {
  return process.env.AGRI_DB_PATH ?? join(PROJECT_ROOT, "data", "agri.db");
}

export function connectReadonly(): DatabaseSync {
  const path = dbPath();
  if (!existsSync(path)) {
    throw new Error(`Base de données introuvable (${path}). Lancez d'abord : npm run seed`);
  }
  return new DatabaseSync(path, { readOnly: true });
}

export function connectReadwrite(): DatabaseSync {
  const path = dbPath();
  mkdirSync(dirname(path), { recursive: true });
  return new DatabaseSync(path);
}
