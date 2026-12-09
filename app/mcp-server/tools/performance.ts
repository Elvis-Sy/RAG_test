export type PerformanceInput = {
  aliment_kg: number;
  effectif_initial: number;
  morts: number;
  poids_moyen_kg: number;
  age_jours?: number;
  poids_initial_kg?: number;
};

const round = (x: number, digits: number) => Math.round(x * 10 ** digits) / 10 ** digits;

export function computePerformance(input: PerformanceInput) {
  const { aliment_kg, effectif_initial, morts, poids_moyen_kg, age_jours, poids_initial_kg = 0.04 } = input;
  if (effectif_initial <= 0) throw new Error("effectif_initial doit être > 0");
  if (morts < 0 || morts >= effectif_initial) throw new Error("morts doit être compris entre 0 et effectif_initial - 1");
  if (aliment_kg <= 0 || poids_moyen_kg <= 0) throw new Error("aliment_kg et poids_moyen_kg doivent être > 0");

  const effectif_final = effectif_initial - morts;
  const poids_vif_total_kg = effectif_final * poids_moyen_kg;
  return {
    effectif_final,
    taux_mortalite_pct: round((morts / effectif_initial) * 100, 2),
    poids_vif_total_kg: round(poids_vif_total_kg, 1),
    indice_consommation: round(aliment_kg / poids_vif_total_kg, 3),
    gmq_g_par_jour: age_jours ? round(((poids_moyen_kg - poids_initial_kg) / age_jours) * 1000, 1) : null,
  };
}
