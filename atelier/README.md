# L'atelier

L'outil du concepteur pour donner de la durée à Perche Pixel : on y dessine l'arbre des
techniques et les événements, on vérifie qu'il tient debout, puis on le joue à la main. Il
ne touche pas au jeu : il produit un fichier, `public/arbre.json`, que le jeu pourra lire
le jour où l'on implémentera l'arbre.

```bash
npm run atelier          # http://localhost:5173, enregistre dans atelier/public/arbre.json
npm run atelier:build    # une copie statique dans atelier/dist/
```

Sous `npm run atelier`, chaque modification est écrite dans `atelier/public/arbre.json`
une demi-seconde plus tard : l'arbre se versionne avec le reste du dépôt. Si le fichier
change pendant que l'atelier est ouvert (un `git pull`, une retouche à la main), l'atelier
le recharge en revenant sur sa fenêtre ; s'il avait lui-même des modifications en attente,
il ne les écrit pas par-dessus et demande laquelle garder. La copie construite n'a pas de
serveur pour écrire : elle part de l'`arbre.json` livré et garde les changements dans le
navigateur (Exporter pour les récupérer).

## Lire l'arbre

Un lien se lit toujours de la même façon : **la source est requise pour la cible**. Un nœud
qui reçoit plusieurs liens les demande tous, sauf un OU.

| Nœud | Tient quand… | Réglages |
|---|---|---|
| Technique | elle est recherchée (ou connue dès le départ) | âge, coût, jours de recherche, effets |
| Bâtiment | au moins un exemplaire est bâti | âge, coût, effets, lien vers le bâtiment du jeu, sprite |
| Ressource | ce qui la produit tient (ou elle est là dès le départ) | lien vers la ressource du jeu |
| Événement | il est arrivé | message, fréquence, retour, effets, choix du joueur |
| Seuil | population, jour, morts, stock ou nombre de bâtiments atteint | mesure, ≥ ou ≤, valeur |
| OU | une de ses entrées tient | |
| NON | aucune de ses entrées ne tient | |

Un lien peut porter une quantité : depuis un bâtiment, le nombre bâti (« 4 chaumières ») ;
depuis une ressource, le stock ; depuis un événement, une fenêtre (« dans les 2 jours après
le marchand »).

Un événement possible arrive soit aussitôt (un jalon scénarisé), soit au hasard : **une fois
tous les N jours pour chaque unité exposée** (le village, chaque habitant, chaque bâtiment
d'un type). C'est la lecture, déduite, des réglages de Banished : plus le village grandit,
plus le risque revient, ce qui garde la pression sur une partie avancée. Les temps sont en
jours de jeu, une minute chacun ; une partie atteint aujourd'hui son église en 6 à 15 jours.

## Ce que l'atelier vérifie

Le panneau de gauche liste, nœud par nœud :

- ce qui n'est **jamais atteignable**, même en supposant chaque seuil atteint et chaque
  événement arrivé, avec la cause (une ressource que rien ne produit, un OU sans entrée) ;
- les **boucles** de prérequis ;
- les **coûts payés dans une ressource qui n'arrive qu'après** : la pierre exigée par une
  technique que l'on peut rechercher avant d'avoir une carrière ;
- un nœud qui demande un nœud d'un **âge plus tardif** ;
- les bâtiments du jeu dont le **seuil de population** n'apparaît pas en amont ;
- les événements sans condition ni hasard, répétables sans délai, sans effet ;
- les références cassées (une ressource supprimée dans un coût), les noms en double.

Le panneau Document (rien de sélectionné) donne le **rythme** : par âge, le nombre de
techniques et de bâtiments, les jours de recherche et ce que tout cela coûte, et le nœud qui
arrive le plus tard si seule la recherche freinait. La case « jour au plus tôt » affiche
cette date sur chaque nœud.

## Le mode Essai

`T` ou le bouton Essai : jour, population, morts et stocks se règlent à gauche, et l'arbre
se colore (acquis, possible, verrouillé). Un clic sur un nœud possible le recherche, le bâtit
ou le déclenche ; un clic sur un autre dit ce qui lui manque. Le panneau de droite donne, pour
un événement, sa fréquence au rythme actuel du village.

## Commandes

Tirer depuis le rond de droite d'un nœud vers un autre pour les relier ; lâché dans le vide,
le lien propose d'en créer un. Double-clic dans le vide : nouveau nœud. Glisser le fond ou
tenir Espace : déplacer la vue ; pincer ou Ctrl + molette : zoomer ; Maj + glisser :
sélection par rectangle. `Suppr` efface, `⌘Z` / `⇧⌘Z` annule et rétablit, `⌘D` duplique,
`F` cadre, `/` cherche. Ranger range tout l'arbre en colonnes de prérequis.

## Le modèle de départ

« Nouveau… » propose un arbre vide ou le modèle tiré de `research/reports` : le jeu actuel
comme premier âge (Hameau), puis la pierre, le fer et les outils comme paliers de matériaux,
le marchand et les colporteurs comme vrais déblocages, et des dangers qui suivent la taille du
village ou accompagnent ses occasions (le marchand apporte l'épidémie). Les notes de chaque
nœud disent d'où vient l'idée.

## Le fichier

`arbre.json` est écrit avec un ordre de clés fixe et des positions entières, pour des diffs
lisibles. Les identifiants (`t-taille`, `e-marchand`…) sont stables : le code du jeu pourra
s'y référer. Les types sont dans [`src/model.ts`](src/model.ts) ; en bref :

```ts
{
  version: 1,
  title, notes,
  ages: [{ id, name, color }],                       // dans l'ordre de la partie
  nodes: [
    { kind: 'tech', id, name, age, start, cost: [{ resource, amount }], days, effects, notes, x, y },
    { kind: 'building', id, name, age, start, game, sprite, cost, effects, … },
    { kind: 'resource', id, name, start, game, … },
    { kind: 'event', id, name, message, every, per, building, repeat, cooldown, effects,
      choices: [{ label, effects }], … },
    { kind: 'threshold', id, variable, ref, op, value, … },
    { kind: 'any' | 'not', id, … },
  ],
  edges: [{ id, from, to, amount, within }],          // from est requis pour to
}
```

Un effet est l'un de : `stock` (ressource ±), `people` (habitants ±), `destroy` (bâtiments
détruits), `upgrade` (amélioration d'un bâtiment, en mots), `modifier` (cible en mots, ± %,
durée en jours, 0 pour toujours), `note`. Les cibles des modificateurs sont du texte libre :
c'est au moment d'implémenter qu'on décidera lesquelles le jeu sait lire.
