import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { seed } from "../scripts/seed.js";

export function seedTempDb(): string {
  const path = join(mkdtempSync(join(tmpdir(), "agri-")), "agri.db");
  process.env.AGRI_DB_PATH = path;
  seed();
  return path;
}
