DROP TABLE IF EXISTS ventes;
DROP TABLE IF EXISTS depenses;
DROP TABLE IF EXISTS evenements;
DROP TABLE IF EXISTS stocks;
DROP TABLE IF EXISTS lots;

CREATE TABLE lots (
    id               INTEGER PRIMARY KEY,
    code             TEXT NOT NULL UNIQUE,   -- ex. L-2026-07
    atelier          TEXT NOT NULL,          -- poulet_chair, pondeuse
    batiment         TEXT NOT NULL,          -- B1 à B3 (poulet de chair), B4 (pondeuses)
    date_debut       TEXT NOT NULL,          -- YYYY-MM-DD (mise en place)
    effectif_initial INTEGER NOT NULL,       -- nombre d'animaux à la mise en place
    statut           TEXT NOT NULL           -- en_cours, cloture
);

CREATE TABLE evenements (
    id       INTEGER PRIMARY KEY,
    lot_id   INTEGER NOT NULL REFERENCES lots(id),
    date     TEXT NOT NULL,                  -- YYYY-MM-DD
    type     TEXT NOT NULL,                  -- mortalite, alimentation, pesee, vaccination
    quantite REAL NOT NULL,                  -- mortalite: nb morts ; alimentation: kg ; pesee: poids moyen (kg) ; vaccination: doses
    detail   TEXT                            -- ex. nom du vaccin
);

CREATE TABLE stocks (
    id                INTEGER PRIMARY KEY,
    article           TEXT NOT NULL,
    categorie         TEXT NOT NULL,         -- aliment, vaccin, medicament
    quantite          REAL NOT NULL,
    unite             TEXT NOT NULL,         -- kg, doses
    consommation_jour REAL NOT NULL          -- consommation moyenne par jour (même unité)
);

CREATE TABLE depenses (
    id          INTEGER PRIMARY KEY,
    lot_id      INTEGER NOT NULL REFERENCES lots(id),
    date        TEXT NOT NULL,
    categorie   TEXT NOT NULL,               -- poussins, aliment, veterinaire, main_oeuvre
    montant_mga REAL NOT NULL                -- en ariary
);

CREATE TABLE ventes (
    id          INTEGER PRIMARY KEY,
    lot_id      INTEGER NOT NULL REFERENCES lots(id),
    date        TEXT NOT NULL,
    quantite_kg REAL NOT NULL,               -- poids vif vendu
    montant_mga REAL NOT NULL                -- en ariary
);
