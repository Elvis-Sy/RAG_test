import { beforeAll, describe, expect, it } from "vitest";

import { MCPClient } from "../app/agent/mcp/client.js";
import { calculate, computeStats } from "../app/mcp-server/tools/calculator.js";
import { describeTable, listTables, queryDatabase, validateSelect } from "../app/mcp-server/tools/database.js";
import { getLotStatus, getStockCoverage, listLots } from "../app/mcp-server/tools/lots.js";
import { computePerformance } from "../app/mcp-server/tools/performance.js";
import { seedTempDb } from "./helpers.js";

describe("Domaine de calcul", () => {
  it("règles de priorité", () => {
    expect(calculate("72450 * (1 - 0.04)").result).toBeCloseTo(69552);
    expect(calculate("2 ^ 10").result).toBe(1024);
    expect(calculate("-2**2").result).toBe(-4);
    expect(calculate("round(sqrt(2), 3)").result).toBe(1.414);
    expect(calculate("7 // 2 + 7 % 3").result).toBe(4);
  });

  it.each(["process.exit()", "require('fs')", "a + 1", "1 / 0", "9 ** 9999", "(1).constructor", "1 +", "2 3"])(
    "rejette l'expression invalide %s",
    (expression) => {
      expect(() => calculate(expression)).toThrow();
    },
  );

  it("calculer les performances", () => {
    const z = computePerformance({ aliment_kg: 3600, effectif_initial: 1000, morts: 38, poids_moyen_kg: 2, age_jours: 35 });
    expect(z).toMatchObject({ effectif_final: 962, taux_mortalite_pct: 3.8, poids_vif_total_kg: 1924, indice_consommation: 1.871 });
    expect(() => computePerformance({ aliment_kg: 10, effectif_initial: 0, morts: 0, poids_moyen_kg: 1 })).toThrow();
  });

  it("calculer les statistiques", () => {
    const stats = computeStats([10, 20, 30, 40]);
    expect(stats).toMatchObject({ mean: 25, median: 25, sum: 100 });
  });
});

describe("Domaine de BDD", () => {
  beforeAll(() => {
    seedTempDb();
  });

  it.each([
    "DELETE FROM lots",
    "SELECT 1; DROP TABLE lots",
    "UPDATE lots SET statut='x'",
    "PRAGMA table_info(lots)",
    "WITH x AS (SELECT 1) INSERT INTO lots VALUES (1)",
  ])("rejetter les requêtes non autorisées: %s", (sql) => {
    expect(() => validateSelect(sql)).toThrow();
  });

  it("consulter BDD", () => {
    expect(new Set(listTables().tables)).toEqual(new Set(["lots", "evenements", "stocks", "depenses", "ventes"]));
    expect(describeTable("lots").columns.map((c) => c.name)).toEqual(expect.arrayContaining(["id", "code", "statut"]));
    const result = queryDatabase(
      "SELECT SUM(quantite) AS aliment FROM evenements WHERE lot_id = 1 AND type = 'alimentation'",
    );
    expect((result.rows[0] as { aliment: number }).aliment).toBe(3600);
  });

  it("limiter la taille du résultat", () => {
    const result = queryDatabase("SELECT * FROM evenements, lots");
    expect(result.row_count).toBe(100);
    expect(result.truncated).toBe(true);
  });

  it("lister les lots", () => {
    expect(listLots().nombre).toBe(8);
    const pondeuses = listLots({ atelier: "pondeuse" }).lots as { atelier: string; batiment: string }[];
    expect(pondeuses.every((l) => l.atelier === "pondeuse" && l.batiment === "B4")).toBe(true);
    expect(() => listLots({ atelier: "porc" })).toThrow("Atelier inconnu");
  });

  it("restituer le statut d'un lot", () => {
    const status = getLotStatus("l-2026-07", "2026-12-10");
    expect(status).toMatchObject({ effectif_vivant: 962, mortalite_cumulee: 38, aliment_consomme_kg: 3600 });
    expect(status.derniere_pesee).toMatchObject({ poids_moyen_kg: 2, age_jours: 35 });
    expect(status.performance).toMatchObject({ indice_consommation: 1.871, taux_mortalite_pct: 3.8 });
    expect(status.vaccinations).toHaveLength(3);
    expect(() => getLotStatus("L-1999-01")).toThrow("Lot inconnu");
  });

  it("calculer la couverture des stocks en jours", () => {
    const [finition] = getStockCoverage("finition").stocks;
    expect(finition).toMatchObject({ article: "Aliment finition poulet", couverture_jours: 5 });
    expect(() => getStockCoverage("caviar")).toThrow("Aucun article");
  });
});

describe("Protocole MCP réel", () => {
  beforeAll(() => {
    seedTempDb();
  });

  it("découvrir les 9 outils", async () => {
    const client = new MCPClient({ timeoutMs: 30_000 });
    await client.connect();
    try {
      expect(new Set(client.tools.map((t) => t.name))).toEqual(
        new Set([
          "get_exchange_rate", "get_forecast",
          "calculate", "compute_stats", "compute_performance",
          "list_lots", "get_lot_status", "get_stock_coverage", "list_tables", "describe_table", "query_database",
        ]),
      );
      expect(new Set(client.domains.values())).toEqual(new Set(["WEB", "CALCUL", "BDD"]));
      expect(client.openaiTools().every((t) => t.type === "function")).toBe(true);

      const ok = await client.callTool("calculate", { expression: "1500 * 1.08" });
      expect(ok.ok).toBe(true);
      expect(ok.content).toContain("1620");

      expect((await client.callTool("list_lots", { atelier: null, statut: null })).ok).toBe(true);
      expect((await client.callTool("get_stock_coverage", { article: null })).ok).toBe(true);

      const refused = await client.callTool("query_database", { sql: "DROP TABLE lots" });
      expect(refused.ok).toBe(false);
      expect(refused.content).toContain("SELECT");

      expect((await client.callTool("send_email", {})).ok).toBe(false);
    } finally {
      await client.close();
    }
  });

  it("dépasser le délai d'exécution sans crasher l'agent", async () => {
    const client = new MCPClient({ timeoutMs: 30_000 });
    await client.connect();
    try {
      client.timeoutMs = 300; // a deliberately slow query (counts to 50 million) cannot finish in 300 ms
      const slow = "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 50000000) SELECT COUNT(*) FROM c";
      const result = await client.callTool("query_database", { sql: slow });
      expect(result.ok).toBe(false);
      expect(result.content).toContain("Délai dépassé");
    } finally {
      await client.close();
    }
  });
});
