import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { z } from "zod";

import { calculate, computeStats } from "./tools/calculator.js";
import { describeTable, listTables, queryDatabase } from "./tools/database.js";
import { ATELIERS, STATUTS, getLotStatus, getStockCoverage, listLots } from "./tools/lots.js";
import { computePerformance } from "./tools/performance.js";
import { getExchangeRate, getForecast } from "./tools/web.js";

type Domain = "WEB" | "CALCUL" | "BDD";

function handler<A>(fn: (args: A) => unknown | Promise<unknown>) {
  return async (args: A) => {
    try {
      const result = await fn(args);
      return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
    } catch (error) {
      return { content: [{ type: "text" as const, text: (error as Error).message }], isError: true };
    }
  };
}

const describe = (domain: Domain, text: string) => `[${domain}] ${text}`;

export function createServer(): McpServer {
  const server = new McpServer(
    { name: "agri-tools", version: "1.0.0" },
    {
      instructions:
        "Outils de l'exploitation. Domaines : " +
        "web (données en temps réel), calcul (arithmétique, statistiques, performances d'un lot) et base de données de l'exploitation " +
        "(lots, événements, stocks, dépenses, ventes).",
    },
  );

  // ---------- WEB ----------
  server.registerTool(
    "get_exchange_rate",
    {
      description: describe(
        "WEB",
        "Donne le taux de change du jour et convertit un montant. Gère l'ariary (MGA).\n" +
          'Exemple : base="EUR", target="MGA", amount=30 convertit 30 € en ariary.',
      ),
      inputSchema: {
        base: z.string().describe("Devise source, code ISO 4217 (EUR, USD, MGA...)"),
        target: z.string().describe("Devise cible, code ISO 4217"),
        amount: z.number().nullish().describe("Montant à convertir (1 par défaut)"),
      },
    },
    handler(({ base, target, amount }: { base: string; target: string; amount?: number | null }) =>
      getExchangeRate(base, target, amount ?? 1),
    ),
  );

  server.registerTool(
    "get_forecast",
    {
      description: describe(
        "WEB",
        "Donne les prévisions météo jour par jour d'un site de l'exploitation : pluie (mm), probabilité de pluie, températures min/max. Le premier jour renvoyé est aujourd'hui.\n" +
          "Sites disponibles : Antsirabe (bâtiments B1 à B3), Ambatolampy (B4, pondeuses), Antananarivo (dépôt). " +
          'Exemple : city="Antsirabe", days=3.',
      ),
      inputSchema: {
        city: z.string().describe("Site : Antsirabe, Ambatolampy ou Antananarivo"),
        days: z.number().int().nullish().describe("Nombre de jours de prévision, de 1 à 16 (3 par défaut)"),
      },
    },
    handler(({ city, days }: { city: string; days?: number | null }) => getForecast(city, days ?? 3)),
  );

  // ---------- CALCUL ----------
  server.registerTool(
    "calculate",
    {
      description: describe(
        "CALCUL",
        "Évalue une expression arithmétique de façon sécurisée et renvoie le résultat exact.\n" +
          "À utiliser pour tout calcul (pourcentages, coûts, conversions, sommes...) plutôt que de calculer de tête.\n" +
          "Opérateurs : + - * / // % ** et parenthèses. Fonctions : abs, round, min, max, sqrt, log, exp. Constantes : pi, e.\n" +
          'Exemple : "11360000 / 1924".',
      ),
      inputSchema: { expression: z.string().describe("Expression arithmétique") },
    },
    handler(({ expression }: { expression: string }) => calculate(expression)),
  );

  server.registerTool(
    "compute_stats",
    {
      description: describe(
        "CALCUL",
        "Calcule des statistiques descriptives sur une liste de nombres : count, sum, mean, median, min, max, " +
          "stdev (écart-type d'échantillon). Utile sur des valeurs renvoyées par la base de données.",
      ),
      inputSchema: { values: z.array(z.number()).describe("Liste de nombres") },
    },
    handler(({ values }: { values: number[] }) => computeStats(values)),
  );

  server.registerTool(
    "compute_performance",
    {
      description: describe(
        "CALCUL",
        "Calcule les performances d'un lot à partir de valeurs fournies : effectif final, taux de mortalité (%), poids vif total, " +
          "indice de consommation (IC = kg d'aliment / kg de poids vif) et gain moyen quotidien (g/jour).\n" +
          "Pour un lot existant, get_lot_status donne déjà ces performances : utiliser cet outil pour une simulation ou des valeurs saisies.\n" +
          "Exemple : aliment_kg=3600, effectif_initial=1000, morts=38, poids_moyen_kg=2.0, age_jours=35.",
      ),
      inputSchema: {
        aliment_kg: z.number().describe("Aliment total consommé (kg)"),
        effectif_initial: z.number().int().describe("Nombre d'animaux à la mise en place"),
        morts: z.number().int().describe("Mortalité cumulée"),
        poids_moyen_kg: z.number().describe("Poids moyen à la dernière pesée (kg)"),
        age_jours: z.number().int().nullish().describe("Âge à la dernière pesée (jours), pour le GMQ"),
      },
    },
    handler(
      (args: { aliment_kg: number; effectif_initial: number; morts: number; poids_moyen_kg: number; age_jours?: number | null }) =>
  computePerformance({ ...args, age_jours: args.age_jours ?? undefined }),
    ),
  );

  // ---------- BDD : outils métier ----------
  server.registerTool(
    "list_lots",
    {
      description: describe(
        "BDD",
        "Liste les lots d'élevage (code, atelier, bâtiment, date de mise en place, effectif, statut), du plus récent au plus ancien.\n" +
          'Filtres facultatifs. Exemple : atelier="pondeuse", statut="en_cours".',
      ),
      inputSchema: {
        atelier: z.enum(ATELIERS).nullish().describe("Atelier : poulet_chair ou pondeuse"),
        statut: z.enum(STATUTS).nullish().describe("Statut : en_cours ou cloture"),
      },
    },
    handler(({ atelier, statut }: { atelier?: string | null; statut?: string | null }) =>
      listLots({ atelier: atelier ?? undefined, statut: statut ?? undefined }),
    ),
  );

  server.registerTool(
    "get_lot_status",
    {
      description: describe(
        "BDD",
        "Donne l'état complet d'un lot à partir de son code : effectif vivant, mortalité cumulée, aliment consommé, " +
          "dernière pesée, vaccinations faites, performances (indice de consommation, taux de mortalité, GMQ) et finances " +
          "(dépenses, ventes, marge en ariary).\n" +
          'Exemple : code="L-2026-07".',
      ),
      inputSchema: { code: z.string().describe("Code du lot, au format L-AAAA-NN") },
    },
    handler(({ code }: { code: string }) => getLotStatus(code)),
  );

  server.registerTool(
    "get_stock_coverage",
    {
      description: describe(
        "BDD",
        "Donne les stocks (aliments, vaccins, médicaments) avec leur couverture en jours (quantité / consommation par jour).\n" +
          'Filtre facultatif sur le nom de l\'article. Exemple : article="finition".',
      ),
      inputSchema: { article: z.string().nullish().describe("Partie du nom de l'article (facultatif)") },
    },
    handler(({ article }: { article?: string | null }) => getStockCoverage(article ?? undefined)),
  );

  // ---------- BDD : accès SQL générique ----------
  server.registerTool(
    "list_tables",
    {
      description: describe("BDD", "Liste les tables de la base de l'exploitation (lots, evenements, stocks, depenses, ventes)."),
      inputSchema: {},
    },
    handler(() => listTables()),
  );

  server.registerTool(
    "describe_table",
    {
      description: describe(
        "BDD",
        "Décrit les colonnes d'une table de la base de l'exploitation (nom, type) et en montre 3 lignes d'exemple. " +
          "À appeler avant d'écrire une requête si le schéma n'est pas connu.",
      ),
      inputSchema: { table: z.string().describe("Nom de la table") },
    },
    handler(({ table }: { table: string }) => describeTable(table)),
  );

  server.registerTool(
    "query_database",
    {
      description: describe(
        "BDD",
        "Exécute une requête SQL SELECT (SQLite, lecture seule) sur la base de l'exploitation. " +
          "À utiliser seulement si list_lots, get_lot_status et get_stock_coverage ne suffisent pas (comparaisons, totaux sur plusieurs lots...).\n" +
          "Schéma :\n" +
          "- lots(id, code 'L-2026-07', atelier 'poulet_chair'|'pondeuse', batiment, date_debut 'YYYY-MM-DD', effectif_initial, statut 'en_cours'|'cloture')\n" +
          "- evenements(id, lot_id, date, type 'mortalite'|'alimentation'|'pesee'|'vaccination', quantite, detail)\n" +
          "  quantite = nb de morts (mortalite), kg (alimentation), poids moyen en kg (pesee), doses (vaccination)\n" +
          "- stocks(id, article, categorie 'aliment'|'vaccin'|'medicament', quantite, unite, consommation_jour)\n" +
          "- depenses(id, lot_id, date, categorie, montant_mga)\n" +
          "- ventes(id, lot_id, date, quantite_kg, montant_mga)\n" +
          "Résultat limité à 100 lignes.",
      ),
      inputSchema: { sql: z.string().describe("Requête SELECT") },
    },
    handler(({ sql }: { sql: string }) => queryDatabase(sql)),
  );

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const transport = new StdioServerTransport();
  await createServer().connect(transport);
  console.error("Serveur MCP agri-tools démarré (stdio).");
}
