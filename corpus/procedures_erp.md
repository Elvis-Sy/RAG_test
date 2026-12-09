# Procédures de saisie dans l'application VOKATRAO de l'exploitation

## Créer un lot

Un lot est créé le jour de la mise en place des animaux. Il faut renseigner l'atelier (poulet de chair, pondeuse), le bâtiment, la date de début et l'effectif initial. Le code du lot est attribué automatiquement au format L-AAAA-NN. Un lot créé reste au statut « en cours » jusqu'à sa clôture.

## Saisir un événement

Tout ce qui arrive à un lot est saisi comme un événement daté :
- mortalité : nombre d'animaux morts, saisi chaque jour ;
- alimentation : quantité d'aliment distribuée en kg, saisie à chaque livraison au bâtiment ;
- pesée : poids moyen en kg, mesuré sur un échantillon d'au moins 50 animaux ;
- vaccination : nom du vaccin et nombre de doses.

Les événements doivent être saisis au plus tard le lendemain. Un événement erroné n'est jamais supprimé : on saisit un événement correctif.

## Enregistrer une dépense ou une vente

Chaque dépense est rattachée à un lot et à une catégorie (poussins, aliment, vétérinaire, main-d'œuvre). Chaque vente est rattachée à un lot, avec le poids vif vendu et le montant en ariary. Cela permet de calculer la marge de chaque lot.

## Clôturer un lot

Un lot est clôturé quand tous ses animaux sont vendus ou réformés. Avant la clôture, vérifier que toutes les ventes et dépenses sont saisies. Après la clôture, le lot passe au statut « clôturé » et ses données ne sont plus modifiables.
