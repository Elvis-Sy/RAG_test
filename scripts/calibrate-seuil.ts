import { Retriever, citation } from "../app/agent/rag/retriever.js";

const IN_CORPUS = [
  "Quel est l'indice de consommation cible d'un poulet de chair à 35 jours ?",
  "À quel âge fait-on le rappel Newcastle ?",
  "Combien de jours de stock d'aliment faut-il garder au minimum ?",
  "Quelle est la durée du vide sanitaire ?",
  "Quel est le poids de vente cible d'un porc ?",
  "Quel taux de ponte est attendu au pic ?",
  "Peut-on vacciner quand il fait très chaud ?",
  "Quand est-il interdit d'épandre le fumier ?",
  "Comment clôturer un lot dans l'ERP ?",
  "Qui est le responsable technique élevage ?",
  "Quelle mortalité journalière doit déclencher l'appel du vétérinaire ?",
  "Quel est le prix du prémix pour porcs ?",
];
const OUT_OF_CORPUS = [
  "Quel est le salaire du chef d'élevage ?",
  "Quel est le menu de la cantine ?",
  "Combien de congés payés ont les salariés ?",
  "Quelle est la politique de télétravail ?",
  "Qui a gagné la coupe du monde 2018 ?",
  "Donne-moi une recette de romazava",
  "Quel est le code wifi du bureau ?",
  "Comment élever des chèvres laitières ?",
];

const retriever = await Retriever.fromDisk({ minScore: 0 });
const scores: Record<"IN" | "OUT", number[]> = { IN: [], OUT: [] };
for (const [label, questions] of [["IN", IN_CORPUS], ["OUT", OUT_OF_CORPUS]] as const) {
  for (const question of questions) {
    const result = await retriever.retrieve(question);
    scores[label].push(result.bestScore);
    console.log(`${label.padEnd(3)} ${result.bestScore.toFixed(3)}  ${citation(result.chunks[0].chunk).slice(0, 50).padEnd(50)}  ${question}`);
  }
}

const minIn = Math.min(...scores.IN);
const maxOut = Math.max(...scores.OUT);
console.log(`\nScore min (dans le corpus)  : ${minIn.toFixed(3)}`);
console.log(`Score max (hors corpus)      : ${maxOut.toFixed(3)}`);
if (maxOut < minIn) {
  console.log(`Séparation nette : seuil suggéré ${((minIn + maxOut) / 2).toFixed(3)}`);
} else {
  const rejected = scores.OUT.filter((s) => s < minIn).length;
  console.log(
    `Chevauchement : un seuil à ${minIn.toFixed(3)} (aucun faux négatif) rejette ${rejected}/${scores.OUT.length} ` +
      "questions hors corpus ; les autres sont rattrapées par la consigne « je ne sais pas » du LLM.",
  );
}
