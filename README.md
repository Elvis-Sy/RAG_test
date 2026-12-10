# TEST TECHNIQUE (sur le thème de Vokatrao)

Assistant en ligne de commande qui répond aux questions d'une exploitation agricole et d'élevage fictive. Et dans notre cas, la Ferme Andri (Ferme Avicole basée à Toamasina, Madagascar), à partir de deux sources :

- **un corpus documentaire (RAG)** : fiches techniques, protocole sanitaire, règles de stockage, procédures ;
- **un serveur MCP développé pour le projet** : 11 outils dans 3 domaines, **web** (météo, taux de change), **calcul** et **base de données** (lots, événements, stocks, dépenses, ventes).

Pour chaque question, un **routeur** choisit d'utiliser les documents, les outils, les deux ou aucun. Sa décision est affichée avec la réponse et enregistrée.


## 1. Instruction de lancement

**Prérequis** : Node.js 22.13 ou plus récent (pour `node:sqlite`) et une clé d'API LLM. Le projet a été testé avec une clé Groq et le modèle `openai/gpt-oss-120b`.

```bash
npm install
cp .env.example .env     # puis renseigner LLM_API_KEY

npm run seed             # crée la base de démonstration : data/agri.db
npm run ingest           # indexe le corpus : data/index
npm run agent            # mode interactif ('exit' pour quitter)
```

Le premier `npm run ingest` télécharge le modèle d'embeddings et peut prendre plusieurs minutes.


### Lancer le serveur MCP sans l'agent

```bash
npm run seed           # si la base n'existe pas encore
npm run mcp:server     # serveur MCP sur stdio, pour n'importe quel client MCP
npm run mcp:inspect    # MCP Inspector : lister et appeler les outils dans le navigateur
```

Le serveur n'importe aucun code de l'agent et n'a pas besoin de clé LLM.

### Tests

```bash
npm test               # 41 tests, sans clé d'API
npm run typecheck
npm run check:web      # appelle les vraies API web ; les 3 lignes ERR sont des erreurs attendues
npm run calibrate      # mesure les scores qui servent à régler le seuil de pertinence
```

Le LLM est simulé dans les tests. Le serveur MCP, SQLite et LanceDB sont réels.


## 2. Architecture

```mermaid
flowchart TD
    Q[Question] --> R{Routeur}
    R -->|RAG| D1[Documents]
    R -->|HYBRID| D2[Documents]
    R -->|MCP| M[Outils MCP]
    R -->|NONE / CLARIFY| F[Réponse directe]
    D2 --> M
    D1 --> A[Rédaction]
    M --> A
```


1. **Routeur** : le LLM reçoit la question, le sommaire du corpus et la liste des outils. Il choisit une route et la justifie.
2. **Documents** : recherche vectorielle et BM25 dans LanceDB. Les 4 meilleurs extraits sont retenus, sauf si rien n'est assez pertinent.
3. **Outils MCP** : le LLM choisit et enchaîne les outils d'un serveur séparé (web, calcul, base SQLite). En `HYBRID`, il connaît déjà les extraits trouvés.
4. **Rédaction** : le LLM répond à partir de ces seuls éléments, en citant leurs sources.

**Réponse directe** (`NONE` et `CLARIFY`) : l'assistant rappelle son périmètre ou demande une précision, sans recherche ni outil.

### Organisation des dossiers

| Dossier | Contenu |
|---|---|
| `app/agent/orchestration/` | enchaînement des étapes, état partagé, routeur et autres nœuds |
| `app/agent/rag/` | chargement, découpage, embeddings, index, recherche |
| `app/agent/mcp/`, `app/agent/llm/` | clients MCP et LLM |
| `app/agent/prompts/` | consignes du LLM, en Markdown |
| `app/mcp-server/` | serveur MCP autonome : outils, schéma SQL |
| `corpus/` | les 7 documents du RAG |
| `scripts/` | création de la base, indexation, calibration, vérification des API web |
| `tests/` | tests du RAG, du serveur MCP et de l'orchestration |


## 3. Choix techniques

### TypeScript plutôt que Python

Python est le choix habituel pour un projet d'IA. J'ai choisi TypeScript pour une raison d'abord pratique : **c'est le langage que je maîtrise le mieux, et le test devait être rendu en 24 heures.** Prendre en main Python et ses outils aurait pris du temps sur l'essentiel : la qualité du RAG, le serveur MCP, le routage et la gestion des échecs.

Ce choix convient aussi au projet. L'assistant n'entraîne aucun modèle, ce qui aurait justifié Python : il **coordonne** un LLM distant, un serveur MCP, une base SQLite, un index et des API web. Pour ce travail d'intégration, TypeScript apporte :

1. **Des erreurs détectées avant l'exécution.** Les étapes partagent un même état (`AgentState`) et les routes forment un type fermé. `npm run typecheck` signale une faute de frappe ou un champ oublié, sans appeler le LLM.
2. **Des outils MCP au contrat vérifié.** Avec le SDK MCP officiel et Zod, un même schéma décrit l'outil au LLM, contrôle les arguments reçus et vérifie les types du code.
3. **Un asynchrone natif.** L'assistant passe l'essentiel de son temps à attendre le LLM, les outils ou une API.
4. **Un seul environnement.** `npm install` suffit : LanceDB et SQLite sont embarqués, et le modèle d'embeddings tourne dans le même processus.


**Ce que ce choix coûte.** L'écosystème RAG est plus mince. BM25, par exemple, est écrit à la main (45 lignes) au lieu de venir d'une bibliothèque. Un reranker ou une évaluation avancée demanderait aussi plus de travail.


### RAG

| Sujet | Choix | Pourquoi |
|---|---|---|
| **Chunking** | une section Markdown (`##`) par extrait, redécoupée au-delà de 800 caractères avec 120 de chevauchement | Dans ce corpus, une section traite un seul sujet. L'extrait reste cohérent et la citation est précise : fichier et section. Le titre du document est ajouté en tête de chaque extrait, car « Densité » seul ne dit pas de quel animal on parle. |
| **Embeddings** | `multilingual-e5-small`, exécuté en local | Il gère le français, n'a ni coût ni quota, et les documents ne quittent pas la machine pour être indexés. Sa petite taille suffit pour 32 extraits. |
| **Stockage vectoriel** | LanceDB | Base embarquée : aucun serveur à installer. L'index est un simple dossier. |
| **Retrieval** | vecteurs + BM25, fusionnés par RRF (k = 60), 4 extraits retenus | Les vecteurs trouvent les reformulations, BM25 les termes exacts (« Gumboro », « HB1 »). RRF ne compare que les rangs, ce qui évite de mélanger deux échelles de score. |

**Ne pas inventer de réponse.** Deux protections se complètent :

1. **Un seuil de similarité (0,812).** En dessous, l'assistant répond qu'il ne trouve pas l'information, sans appeler le LLM pour rédiger.
2. **La consigne de rédaction.** Le LLM ne doit utiliser que les extraits fournis et dire ce qui manque. Elle prend le relais quand le sujet est proche mais le détail absent, comme l'indice cible à 10 jours.


### MCP

- **Des outils métier avant le SQL libre.** `get_lot_status` répond en un appel là où le LLM devrait écrire plusieurs requêtes, avec un risque d'erreur à chacune. `query_database` reste disponible pour les questions non prévues.
- **Les outils donnent des faits, les documents donnent les règles.** `get_lot_status` renvoie un indice de 1,871 sans le juger. La cible de 1,75 n'existe que dans la fiche technique.
- **Un domaine web relié au corpus.** La météo sert aux règles sur la vaccination et l'épandage, le taux de change aux prix donnés en euros. Les deux services (Open-Meteo et open.er-api.com) fonctionnent sans clé.
- **Une base protégée deux fois.** Seules les requêtes `SELECT` ou `WITH` passent, limitées à 100 lignes, et la connexion SQLite est ouverte en lecture seule.
- **Une calculatrice sans `eval`.** Un petit analyseur n'accepte que les opérateurs et fonctions prévus.

### Orchestration

- **Un routeur explicite**, plutôt qu'un agent qui décide de tout en une seule boucle. Cela coûte un appel LLM de plus, mais la décision est lisible, testable et justifiée dans la trace.
- **Pas de framework** comme LangChain. L'enchaînement tient dans `graph.ts`, une soixantaine de lignes.
- **Une API compatible OpenAI.** Changer de fournisseur LLM ne demande que de modifier le `.env`.


## 4. Objectifs

### Socle

| Objectif | Statut | Où |
|---|---|---|
| RAG : ingestion, découpage, indexation, recherche | ✅ | `app/agent/rag/`, `scripts/ingest.ts` |
| Citation des sources | ✅ | `[fichier \| section]` |
| Réponse absente du corpus signalée | ✅ | seuil et consigne de rédaction |
| Serveur MCP avec plusieurs domaines | ✅ | web, calcul et base de données |
| Choix autonome des outils | ✅ | les outils sont découverts au démarrage, puis choisis par le LLM |
| Routage RAG, MCP ou les deux, traçable | ✅ | `router.ts`, `tracing.ts` |

### Pour aller plus loin

| Objectif | Statut | Détail ou raison |
|---|---|---|
| Gestion des échecs | ✅ | mise en place |
| Troisième domaine d'outils | ✅ | domaine web : météo et taux de change |
| Script d'évaluation automatique | ❌ | Non réalisé faute de temps. |
| Protection contre l'injection de prompts | ❌ Partiel | Non réalisé faute de temps. |

## 5. Limites et pistes d'amélioration

- **Pas de mémoire de conversation.** Chaque question est traitée seule : après une demande de précision, il faut reposer la question complète.
- **Une dépendance à des services gratuits.** Le quota du LLM peut ralentir ou bloquer les réponses, et la météo ne couvre que 4 villes.
- **Un petit corpus fictif.** Avec 7 documents, le seuil de pertinence est réglé sur peu de questions.
- **Uniquement des documents texte.** Le corpus n'accepte que les fichiers `.md` et `.txt`, et il faut relancer `npm run ingest` après chaque modification.