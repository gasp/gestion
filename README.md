# Perche Pixel

Fondez un hameau du Perche et faites-en un village. Un jeu de gestion en pixel art
isométrique, qui se joue dans le navigateur.

![Un village en cours de partie](docs/apercu.png)

Cinq colons s'installent autour d'une mairie. Vous décidez quoi bâtir et où ; eux
s'organisent seuls. Le bois vient des forêts, le blé des champs, et chaque nouvel habitant
est à la fois deux bras de plus et une bouche de plus. La partie est gagnée quand le village
compte vingt habitants et que son église est bâtie.

## Jouer

| Bâtiment | Rôle |
|---|---|
| Scierie | Ses bûcherons coupent les forêts à sa portée. Une forêt coupée à blanc repousse, lentement. |
| Ferme | Ses fermiers moissonnent les champs mûrs à sa portée. |
| Champ de blé | Le blé pousse seul, puis attend un fermier. |
| Chaumière, maison de bourg | Des lits : les nouveaux habitants arrivent tant qu'il reste un lit et du blé en réserve. |
| Église | L'objectif. Elle demande vingt habitants et beaucoup de bois. |

Les habitants prennent d'abord les chantiers (la moitié du village au plus), puis les fermes
et les scieries. La couleur de leur vêtement dit leur métier : blanc sans emploi, orange
bâtisseur, rouge bûcheron, bleu fermier. Sans nourriture, ils meurent un à un.

Commandes : glisser pour déplacer la carte, molette pour zoomer, clic pour poser ou
sélectionner, `R` pour changer de modèle de maison, `Échap` ou clic droit pour annuler,
`Espace` pour la pause, `1` `2` `3` pour la vitesse. La partie est sauvegardée dans le
navigateur.

## Lancer

Il faut Node 20.19 ou plus récent.

```bash
npm install
npm run dev        # le jeu, avec rechargement à chaud
npm test           # les tests de la simulation
npm run typecheck
npm run build      # le site statique, dans dist/
npm run preview    # sert dist/
npm run atelier    # l'atelier du concepteur : arbre des techniques et événements
```

Quelques paramètres d'URL aident à travailler : `?seed=7` choisit la carte, `?demo=300`
laisse un joueur automatique bâtir pendant 300 secondes de jeu (dans les deux cas la partie
sauvegardée n'est ni lue ni remplacée), `?debug` peint l'emprise au sol de chaque bâtiment. La capture ci-dessus vient de `?demo=505&seed=21&zoom=3&at=640,400`.

## Une seule échelle

Tous les sprites de `assets/sprites/` sont dessinés à la même densité, celle de la carte
Perche Pixel : un habitant y fait **3 px de haut**, une tuile de sol 8 × 4 px. Le jeu
affiche chaque PNG tel quel et n'applique qu'un zoom entier, le même pour tout l'écran. Les
règles pour dessiner ou ajouter un sprite sont dans [`assets/sprites/README.md`](assets/sprites/README.md) ;
les dessins faits pour une autre échelle sont rangés dans [`assets/archive/`](assets/archive/README.md).

## Le code

TypeScript, sans dépendance à l'exécution. Vite construit, Vitest teste.

| Dossier | Contenu |
|---|---|
| `src/game/` | La simulation : aucune référence au navigateur, pas de hasard caché. Une graine et une suite d'actions donnent toujours la même partie, ce qui permet de la tester entièrement dans Node. |
| `src/render/` | Le dessin sur un canvas : sol, décor, bâtiments et habitants triés par profondeur. |
| `src/ui/` | L'interface en HTML par-dessus la carte. |
| `src/main.ts` | La boucle, les entrées, la sauvegarde. |
| `tests/` | Géométrie, chemins, économie, et des parties entières jouées par le joueur automatique. |

Où changer quoi :

- le concept, le plaisir visé, la boucle de jeu et les idées en cours : [`docs/game-design.md`](docs/game-design.md) ;
- les chiffres de l'économie : `src/game/balance.ts` ;
- les bâtiments (coût, places, portée, sprites, emprise) : `src/game/defs.ts` ;
- le paysage : `src/game/scenery.ts`, et la composition de la carte dans `src/game/worldgen.ts` ;
- le déroulé des objectifs : `src/game/objectives.ts` ;
- l'arbre des techniques et les événements à venir : dans l'atelier ([`atelier/`](atelier/README.md)),
  qui les enregistre dans `atelier/public/arbre.json`. Le jeu ne le lit pas encore.

Après un changement d'équilibre, `npm test` rejoue six parties complètes et vérifie qu'elles
se gagnent sans famine, ni trop vite ni trop lentement.

## Déploiement

`npm run build` produit un site statique : n'importe quel hébergeur de fichiers convient.
Le dossier `deploy/` contient de quoi le tenir à jour sur une VM (voir
[`deploy/README.md`](deploy/README.md)).
