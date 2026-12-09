import { connectReadonly } from "../database/connection.js";

export const MAX_ROWS = 100;
const FORBIDDEN =
  /\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|truncate)\b/i;

export function validateSelect(sql: string): string {
  const query = sql.trim().replace(/;+\s*$/, "").trim();
  if (!query) throw new Error("Requête vide.");
  if (query.includes(";")) throw new Error("Une seule requête est autorisée.");
  if (!/^(select|with)\b/i.test(query)) throw new Error("Seules les requêtes SELECT (lecture) sont autorisées.");
  if (FORBIDDEN.test(query)) throw new Error("La requête contient un mot-clé d'écriture interdit.");
  return query;
}

function withDb<T>(fn: (db: ReturnType<typeof connectReadonly>) => T): T {
  const db = connectReadonly();
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

export function listTables() {
  return withDb((db) => {
    const rows = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as { name: string }[];
    return { tables: rows.map((r) => r.name) };
  });
}

export function describeTable(table: string) {
  return withDb((db) => {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(
      (r) => r.name,
    );
    if (!tables.includes(table)) {
      throw new Error(`Table inconnue : ${table}. Tables disponibles : ${tables.sort().join(", ")}`);
    }
    
    const columns = (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string; type: string }[]).map(
      (c) => ({ name: c.name, type: c.type }),
    );
    const sample_rows = db.prepare(`SELECT * FROM "${table}" LIMIT 3`).all();
    return { table, columns, sample_rows };
  });
}

export function queryDatabase(sql: string) {
  const query = validateSelect(sql);
  return withDb((db) => {
    const rows = db.prepare(`SELECT * FROM (${query}) LIMIT ${MAX_ROWS + 1}`).all();
    return { row_count: Math.min(rows.length, MAX_ROWS), truncated: rows.length > MAX_ROWS, rows: rows.slice(0, MAX_ROWS) };
  });
}
