# Game design

Le document de référence pour ce que Perche Pixel doit être. Il sépare ce qui est joué
aujourd'hui (vérifiable dans `src/game/`) de ce qui n'est encore qu'une idée. Rien de ce
qui est marqué « idée » ou « à trancher » n'est implémenté.

- [Le jeu](#le-jeu) : concept, plaisir, jouabilité.
- [L'atelier](#latelier) : arbre d'évolution et boucle de jeu.
- [Journal des idées](#journal-des-idées) : les pistes notées en cours de route.

---

## Le jeu

### Concept

Un jeu de gestion en pixel art isométrique, dans le navigateur : on fonde un hameau du
Perche et on en fait un village. Le joueur décide quoi bâtir ; les habitants s'organisent
seuls. Le terrain et l'imagerie viennent du Perche réel (la carte `carte/` est tirée d'une
fresque wplace de la région).

### Le plaisir recherché

Hypothèses de travail, à confirmer en jouant :

- voir le village grandir et s'animer sans avoir à diriger chaque habitant ;
- l'arbitrage entre deux bras et une bouche de plus : chaque habitant aide et coûte ;
- un paysage reconnaissable, celui du Perche, qui se remplit à mesure qu'on joue ;
- des parties courtes (aujourd'hui 6 à 15 jours de jeu, une minute chacun).

### Jouabilité actuelle

Ce que le jeu fait aujourd'hui (voir le [README](../README.md) pour le détail) :

- cinq colons autour d'une mairie ;
- le joueur pose librement scieries, fermes, champs, chaumières et maisons de bourg ;
  l'emplacement compte, puisque scieries et fermes travaillent à portée ;
- les habitants prennent d'eux-mêmes les chantiers, puis les emplois ;
- deux ressources, bois et blé ; la famine tue ;
- victoire : vingt habitants et l'église bâtie. Les objectifs servent de tutoriel
  (`src/game/objectives.ts`).

### À trancher

- Placement libre ou emplacements prédéfinis (voir le [journal](#2026-12-27--placement-libre-ou-emplacements-prédéfinis)).
- Un joueur invisible qui décide d'en haut, ou un personnage incarné qui reçoit des quêtes
  (voir le [journal](#2026-12-27--un-personnage-incarné-des-quêtes-et-lor)).
- Une partie qui s'arrête à l'église, ou une partie qui continue par âges (Hameau, Village,
  Bourg dans l'atelier) ?
- Quelle pression une fois le village stable ? C'est la critique principale faite à Banished.

---

## L'atelier

L'outil lui-même est décrit dans [`atelier/README.md`](../atelier/README.md) ; l'arbre est
dans `atelier/public/arbre.json`. Cette partie dit ce que l'arbre doit produire comme jeu.

### Arbre d'évolution

L'arbre actuel est un premier modèle tiré de l'étude de Banished
(`research/reports/Banished tech tree and events.md`) :

- trois âges : Hameau (le jeu actuel), Village, Bourg ;
- les paliers passent par des matériaux (pierre, fer, outils), comme dans Banished, plutôt
  que par une recherche pure ;
- les vrais déblocages sont ce qu'on ne peut pas bâtir soi-même : le marchand, les
  colporteurs, une génération instruite ;
- des événements qui grandissent avec le village et des occasions qui portent leur risque
  (le marchand amène l'épidémie).

Le jeu ne lit pas encore l'arbre.

### Boucle de jeu

La boucle actuelle, à la minute :

1. regarder ce qui manque (bois, blé, lits) ;
2. poser un bâtiment à un endroit choisi ;
3. attendre que les habitants le bâtissent et le fassent tourner ;
4. la population monte si lits et blé suivent, et recommencer.

À l'échelle de la partie, les objectifs enchaînent : scierie, nourriture, dix habitants,
vingt habitants, église. Ce qui doit s'y ajouter avec l'arbre (âges, déblocages, événements)
reste à écrire ici une fois le choix de placement fait, parce qu'il change la boucle
(voir ci-dessous).

---

## Journal des idées

### 2026-12-27 · Placement libre ou emplacements prédéfinis

Deux références, deux façons de donner la main au joueur :

- [Banished](https://store.steampowered.com/app/242920/Banished/) : le joueur place tout,
  bâtiments et zones de récolte. L'emplacement est le problème à résoudre (distances,
  portée, logistique). Tout est constructible dès le premier jour ; ce sont les ressources
  qui freinent.
- [Kingdom Classic](https://store.steampowered.com/app/368230/Kingdom_Classic/) : toutes
  les constructions sont des emplacements posés d'avance sur la carte. Le joueur ne choisit
  ni où ni comment, seulement s'il paie et quand. Payer débloque un bâtiment ou en améliore
  un ; une seule monnaie, des pièces.

Ce que chacun donne :

| | Placement libre (Banished) | Emplacements prédéfinis (Kingdom) |
|---|---|---|
| Décision du joueur | où et quoi | quoi et quand |
| Plaisir | planifier, optimiser une disposition | arbitrer une ressource rare, choisir le bon moment |
| Interface | outil de pose, rotation, aperçu de portée | un clic sur un emplacement, un prix |
| Rythme | réglé par les ressources | réglé par le concepteur, emplacement par emplacement |
| Carte | générée, n'importe quelle disposition doit marcher | dessinée à la main, chaque lieu a un sens |
| Rejouabilité | dispositions différentes à chaque partie | même carte, autres choix d'ordre |

Le jeu actuel est du côté Banished (pose libre, portée des scieries et des fermes).

Ce qui plaide pour regarder l'autre côté : la carte du Perche est déjà une carte faite à la
main, avec des lieux réels. Des emplacements prédéfinis permettraient de mettre l'église
là où est l'église, le moulin sur la rivière, et de faire de la carte elle-même le fil de
la progression.

Pistes intermédiaires :

- les bâtiments-clés (mairie, église, moulin, halle) sur des emplacements fixes, le
  quotidien (champs, chaumières) en pose libre ;
- des parcelles dessinées d'avance, sur lesquelles le joueur choisit quoi bâtir ;
- des emplacements fixes qui se découvrent à mesure que le village grandit.

Ce que ça changerait dans l'atelier : avec des emplacements prédéfinis, un nœud Bâtiment
aurait un lieu sur la carte, et « débloquer » devient payer un emplacement. L'arbre se
rapproche d'une carte de sites à ouvrir dans un ordre contraint, et la boucle passe de
« poser et optimiser » à « choisir quoi payer ensuite ».

Statut : idée notée, pas de décision.

### 2026-12-27 · Un personnage incarné, des quêtes et l'or

L'idée : le joueur incarne un personnage, seigneur ou duc, ou un enfant qui grandit
jusqu'à devenir quelqu'un de puissant. Les quêtes sont données à ce personnage, et elles
guident l'exploration d'un monde prédéfini, la carte du Perche. Une ressource s'ajoute :
l'or. Il sert au commerce, et aussi au jeu de rôle pendant les quêtes (payer un passeur,
acheter un renseignement, racheter une dette, faire un don à l'abbaye).

Ce que ça apporte :

- un fil dans une carte faite à la main : la quête dit où aller et pourquoi, là où les
  objectifs actuels ne servent que de tutoriel ;
- une progression qu'on voit : l'enfant devient seigneur, et ses étapes peuvent porter les
  âges de l'arbre (Hameau, Village, Bourg) ;
- ça va avec les emplacements prédéfinis de l'idée précédente. Kingdom le fait déjà : le
  monarque à cheval paie lui-même les emplacements avec sa bourse.

Le problème que l'idée soulève : si l'or s'obtient en revenant au village ou à un atelier
pour le ramasser à la main, le joueur fait la navette. Ça contredit le principe de gestion
du jeu, où le joueur décide et où les habitants s'organisent seuls : le personnage
deviendrait un porteur de plus. Kingdom assume ce va-et-vient, mais c'est un jeu
d'action et de gestion, et ses distances sont courtes.

Pistes pour lever la contradiction, à explorer :

- l'or arrive seul : un impôt ou une dîme versés au personnage où qu'il soit, à des dates
  fixes du calendrier (la Saint-Michel, la Saint-Martin). Le village produit, le personnage
  dépense ;
- un intendant ou un messager apporte la bourse, avec un délai qui dépend de la distance :
  s'éloigner a un coût sans demander d'aller-retour ;
- revenir au village sert à autre chose que ramasser : rendre la justice, entendre les
  requêtes des habitants, qui deviennent des quêtes. On revient parce qu'il s'y passe
  quelque chose ;
- l'or n'est pas produit par le village mais gagné en quête, tandis que le village produit
  bois et blé ; les deux économies ne se croisent qu'au marché ;
- le village est une affaire de décrets (bâtir, taxer, rationner) que le personnage peut
  donner à distance ; sa présence n'est utile que pour certains actes, comme poser la
  première pierre de l'église.

Questions ouvertes :

- le personnage est-il sur la même carte isométrique que le village, ou sur une carte du
  Perche à plus grande échelle, où le village n'est qu'un lieu parmi d'autres ?
- que devient le village pendant l'absence : il tourne seul, il ralentit, il s'expose ?
- un enfant qui grandit suppose le temps long (des années de jeu), alors qu'une partie
  dure aujourd'hui 6 à 15 jours. Faut-il un calendrier en saisons ?
- quel est le cœur du jeu : la gestion, avec une aventure autour, ou l'aventure, avec un
  village qui la finance ?

Statut : idée notée, pas de décision.
