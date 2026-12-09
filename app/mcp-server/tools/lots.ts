import { connectReadonly } from "../database/connection.js";
import { computePerformance } from "./performance.js";

export const ATELIERS = ["poulet_chair", "pondeuse"] as const;
export const STATUTS = ["en_cours", "cloture"] as const;

type Db = ReturnType<typeof connectReadonly>;
type LotRow = {
  id: number;
  code: string;
  atelier: string;
  batiment: string;
  date_debut: string;
  effectif_initial: number;
  statut: string;
};

function withDb<T>(fn: (db: Db) => T): T {
  const db = connectReadonly();
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const round1 = (x: number) => Math.round(x * 10) / 10;

/** Liste des lots, filtrée par atelier et/ou statut. */
export function listLots(filters: { atelier?: string; statut?: string } = {}) {
  const { atelier, statut } = filters;
  if (atelier && !(ATELIERS as readonly string[]).includes(atelier)) {
    throw new Error(`Atelier inconnu : ${atelier}. Valeurs possibles : ${ATELIERS.join(", ")}`);
  }
  if (statut && !(STATUTS as readonly string[]).includes(statut)) {
    throw new Error(`Statut inconnu : ${statut}. Valeurs possibles : ${STATUTS.join(", ")}`);
  }
  return withDb((db) => {
    const lots = db
      .prepare(
        `SELECT code, atelier, batiment, date_debut, effectif_initial, statut FROM lots
         WHERE (? IS NULL OR atelier = ?) AND (? IS NULL OR statut = ?)
         ORDER BY date_debut DESC`,
      )
      .all(atelier ?? null, atelier ?? null, statut ?? null, statut ?? null);
    return { nombre: lots.length, lots };
  });
}

/** État complet d'un lot : effectif, aliment, dernière pesée, vaccins, performances, finances. */
export function getLotStatus(code: string, today = new Date().toISOString().slice(0, 10)) {
  return withDb((db) => {
    const lot = db.prepare("SELECT * FROM lots WHERE code = ?").get(code.trim().toUpperCase()) as LotRow | undefined;
    if (!lot) {
      const codes = (db.prepare("SELECT code FROM lots ORDER BY code").all() as { code: string }[]).map((r) => r.code);
      throw new Error(`Lot inconnu : ${code}. Lots existants : ${codes.join(", ")}`);
    }

    const sumOf = (type: string) =>
      (db.prepare("SELECT COALESCE(SUM(quantite), 0) AS s FROM evenements WHERE lot_id = ? AND type = ?").get(lot.id, type) as { s: number }).s;
    const moneyOf = (table: "depenses" | "ventes") =>
      (db.prepare(`SELECT COALESCE(SUM(montant_mga), 0) AS s FROM ${table} WHERE lot_id = ?`).get(lot.id) as { s: number }).s;

    const morts = sumOf("mortalite");
    const alimentKg = sumOf("alimentation");
    const pesee = db
      .prepare("SELECT date, quantite FROM evenements WHERE lot_id = ? AND type = 'pesee' ORDER BY date DESC LIMIT 1")
      .get(lot.id) as { date: string; quantite: number } | undefined;
    const vaccinations = db
      .prepare("SELECT date, detail FROM evenements WHERE lot_id = ? AND type = 'vaccination' ORDER BY date")
      .all(lot.id);
    const depenses = moneyOf("depenses");
    const ventes = moneyOf("ventes");
    const agePesee = pesee ? daysBetween(lot.date_debut, pesee.date) : undefined;

    const { id: _id, ...infos } = lot;
    return {
      lot: infos,
      jours_depuis_mise_en_place: daysBetween(lot.date_debut, today),
      effectif_vivant: lot.effectif_initial - morts,
      mortalite_cumulee: morts,
      aliment_consomme_kg: alimentKg,
      derniere_pesee: pesee ? { date: pesee.date, poids_moyen_kg: pesee.quantite, age_jours: agePesee } : null,
      vaccinations,
      
      performance:
        pesee && alimentKg > 0
          ? computePerformance({
              aliment_kg: alimentKg,
              effectif_initial: lot.effectif_initial,
              morts,
              poids_moyen_kg: pesee.quantite,
              age_jours: agePesee,
            })
          : null,
      finances_mga: { depenses, ventes, marge: ventes - depenses },
    };
  });
}

/** Couverture des stocks : nombre de jours de consommation restants (quantité / consommation par jour). */
export function getStockCoverage(article?: string) {
  return withDb((db) => {
    const filter = article?.trim() ? `%${article.trim()}%` : null;
    const rows = db
      .prepare(
        `SELECT article, categorie, quantite, unite, consommation_jour FROM stocks
         WHERE (? IS NULL OR article LIKE ?) ORDER BY article`,
      )
      .all(filter, filter) as { article: string; quantite: number; consommation_jour: number }[];
    if (filter && rows.length === 0) {
      const all = (db.prepare("SELECT article FROM stocks ORDER BY article").all() as { article: string }[]).map((r) => r.article);
      throw new Error(`Aucun article ne correspond à « ${article} ». Articles en stock : ${all.join(", ")}`);
    }
    return {
      stocks: rows.map((r) => ({
        ...r,
        couverture_jours: r.consommation_jour > 0 ? round1(r.quantite / r.consommation_jour) : null,
      })),
    };
  });
}
