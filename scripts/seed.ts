import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { SCHEMA_PATH, connectReadwrite, dbPath } from "../app/mcp-server/database/connection.js";

type Lot = [id: number, code: string, atelier: string, batiment: string, dateDebut: string, effectif: number, statut: string];
type Event = [day: number, type: string, quantite: number, detail: string | null];

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const WITNESS: Lot = [1, "L-2026-07", "poulet_chair", "B2", "2026-10-20", 1000, "en_cours"];
const WITNESS_EVENTS: Event[] = [
  [1, "vaccination", 1000, "Newcastle + Bronchite infectieuse (HB1)"],
  [3, "mortalite", 12, null],
  [7, "alimentation", 120, "aliment démarrage"],
  [7, "vaccination", 990, "Gumboro"],
  [10, "mortalite", 8, null],
  [14, "alimentation", 380, "aliment démarrage"],
  [14, "pesee", 0.45, null],
  [14, "vaccination", 985, "Newcastle rappel (La Sota)"],
  [17, "mortalite", 6, null],
  [21, "alimentation", 700, "aliment croissance"],
  [24, "mortalite", 7, null],
  [28, "alimentation", 1050, "aliment croissance"],
  [28, "pesee", 1.45, null],
  [31, "mortalite", 5, null],
  [35, "alimentation", 1350, "aliment finition"],
  [35, "pesee", 2.0, null],
];
const WITNESS_EXPENSES: [day: number, categorie: string, montant: number][] = [
  [0, "poussins", 2_500_000],
  [35, "aliment", 7_920_000],
  [14, "veterinaire", 350_000],
  [35, "main_oeuvre", 600_000],
];

const STOCKS: [string, string, number, string, number][] = [
  ["Aliment démarrage poulet", "aliment", 800, "kg", 60],
  ["Aliment croissance poulet", "aliment", 2400, "kg", 150],
  ["Aliment finition poulet", "aliment", 900, "kg", 180],
  ["Aliment pondeuse", "aliment", 3000, "kg", 110],
  ["Vaccin Newcastle (La Sota)", "vaccin", 2000, "doses", 70],
  ["Vaccin Gumboro", "vaccin", 500, "doses", 70],
  ["Anticoccidien", "medicament", 40, "litres", 1.5],
];

function seededRandom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(items: T[]) => items[Math.floor(next() * items.length)],
  };
}

export function seed(): void {
  const rng = seededRandom(42);
  const db = connectReadwrite();
  db.exec(readFileSync(SCHEMA_PATH, "utf-8"));

  const insertLot = db.prepare("INSERT INTO lots VALUES (?,?,?,?,?,?,?)");
  const insertEvent = db.prepare("INSERT INTO evenements (lot_id, date, type, quantite, detail) VALUES (?,?,?,?,?)");
  const insertExpense = db.prepare("INSERT INTO depenses (lot_id, date, categorie, montant_mga) VALUES (?,?,?,?)");
  const insertSale = db.prepare("INSERT INTO ventes (lot_id, date, quantite_kg, montant_mga) VALUES (?,?,?,?)");
  const insertStock = db.prepare("INSERT INTO stocks (article, categorie, quantite, unite, consommation_jour) VALUES (?,?,?,?,?)");

  let eventCount = 0;
  db.exec("BEGIN");


  insertLot.run(...WITNESS);
  for (const [day, type, quantite, detail] of WITNESS_EVENTS) {
    insertEvent.run(WITNESS[0], addDays(WITNESS[4], day), type, quantite, detail);
    eventCount++;
  }
  for (const [day, categorie, montant] of WITNESS_EXPENSES) insertExpense.run(WITNESS[0], addDays(WITNESS[4], day), categorie, montant);

  // Autres lots : générés
  const lotCount = 8;
  for (let id = 2; id <= lotCount; id++) {
    const atelier = rng.pick(["poulet_chair", "poulet_chair", "pondeuse"]);
    const effectif = rng.int(500, 1500);
    const start = addDays("2026-01-05", (id - 2) * 40 + rng.int(0, 10));
    const statut = start < "2026-09-01" ? "cloture" : "en_cours";
    // pondeuses en B4, poulets de chair en B1 à B3 (voir exploitation.md)
    const batiment = atelier === "pondeuse" ? "B4" : `B${rng.int(1, 3)}`;
    insertLot.run(id, `L-2026-${String(id + 6).padStart(2, "0")}`, atelier, batiment, start, effectif, statut);

    let totalFeed = 0;
    let dead = 0;
    for (let week = 1; week <= 5; week++) {
      const feed = Math.round(effectif * 0.7 * week * (0.9 + rng.next() * 0.2));
      totalFeed += feed;
      insertEvent.run(id, addDays(start, week * 7), "alimentation", feed, null);
      const deaths = rng.int(0, Math.ceil(effectif * 0.012));
      dead += deaths;
      insertEvent.run(id, addDays(start, week * 7 - 3), "mortalite", deaths, null);
      eventCount += 2;
    }
    const weight = 1.8 + rng.next() * 0.4;
    insertEvent.run(id, addDays(start, 35), "pesee", Math.round(weight * 100) / 100, null);
    eventCount++;
    insertExpense.run(id, start, "poussins", effectif * 2_500);
    insertExpense.run(id, addDays(start, 35), "aliment", totalFeed * 2_200);
    if (statut === "cloture") {
      const kg = Math.round((effectif - dead) * weight);
      insertSale.run(id, addDays(start, 40), kg, kg * 11_000);
    }
  }

  STOCKS.forEach((s) => insertStock.run(...s));
  db.exec("COMMIT");
  db.close();
  console.log(`Base créée : ${dbPath()} (${lotCount} lots, ${eventCount} événements, ${STOCKS.length} articles en stock)`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) seed();
