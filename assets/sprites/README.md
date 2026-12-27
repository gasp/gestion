# Sprites

Tout ce dossier est dessiné **à la même densité de pixels**, celle de la carte Perche Pixel
(`church/church.png` et `elementdecord/bloquant/LE BOULAY.png` en sont les références).
Le jeu affiche chaque PNG tel quel : il ne redimensionne, ne tourne et ne déforme aucun sprite.
Le zoom est un multiplicateur **entier et global** (×2, ×3, ×4…), le même pour tout l'écran.

## L'échelle

| Repère | Taille |
|---|---|
| Un habitant | **3 px de haut**, 1 px de large (1 px de tête, 2 px de vêtement) |
| Une fenêtre | 1 × 2 px |
| Un étage | environ 5 px |
| Une chaumière | environ 22 px de large |
| Un arbre | environ 10 px de haut |
| Une tuile de sol | losange de **8 × 4 px** (environ 2,3 m de côté) |

Un sprite dessiné pour une autre échelle (un personnage de 15 px, par exemple) ne peut pas
entrer dans le jeu : il faut le redessiner à cette échelle-ci. Ceux qui existaient sont rangés
dans `assets/archive/`.

## Règles de dessin

- **Projection isométrique 2:1** : les arêtes au sol avancent de 2 px pour 1 px de haut.
- **Pixels francs** : pas d'anticrénelage, pas de transparence partielle.
- **Palette de la carte** : herbe `#84c573`, `#5a944a`, `#4a6b3a` ; terre `#dba463`, `#95682a`,
  `#684634` ; blé `#e8d45f`, `#c5ad31`. Le sol du jeu est en `#84c573` : une frange d'herbe de
  cette couleur autour d'un dessin se fond donc dans le terrain.
- **Animation** : des fichiers `<nom>-0.png`, `<nom>-1.png`… tous de la même taille.
- **Forêts** : cinq états `<nom>s0.png` (intacte) à `<nom>s4.png` (coupée à blanc), même taille.

## Ce que le jeu utilise

| Dossier | Rôle |
|---|---|
| `building/mairie.png` | La mairie, point de départ du village |
| `church/church.png` | L'église : la bâtir fait gagner la partie |
| `house/H*.png` | Chaumières (H1, H2, H5, H6, H13, H15, H16, H18) et maisons de bourg (H4, H9 à H12, H14, H17) |
| `scierie/idle-*.png`, `chantier-*.png` | La scierie au travail et son chantier |
| `elementdecord/bloquant/LE BOULAY.png` | La ferme |
| `elementdecord/nonbloquant/CHAMP BLE.png` | Le champ de blé (la terre nue et le blé en herbe en sont des recolorations) |
| `tree/foret*s*.png` | Les forêts que les bûcherons exploitent |
| le reste de `elementdecord/`, `marche/`, `universite/`, `ville/{est,saintdenisdauthou,montligeon,motte}` | Le paysage posé autour du village |

Le reste (`ciel/`, `montgolfiere/`, les autres `ville/`, `house/H3.png`, `H19.png`…) est à la
bonne échelle mais n'est pas encore employé.

## Ajouter un sprite

**Un décor** : déposer le PNG, puis l'inscrire dans `SCENERY` (`src/game/scenery.ts`). Son
emprise au sol est mesurée sur ses pixels : toute tuile touchée par un pixel opaque lui
appartient (on n'y bâtit pas, et on n'y marche pas sauf s'il est marqué `walkable`).

**Un bâtiment** : déposer le PNG, puis lui donner une entrée dans `BUILDINGS`
(`src/game/defs.ts`) avec son emprise `w × h` en tuiles et son ancre `ax, ay` : la position,
dans le PNG, du **coin sud** de sa base (la pointe basse du bâtiment). Pour vérifier le
calage, lancer le jeu avec `?debug` : chaque emprise est peinte en magenta par-dessus son
sprite, et doit couvrir exactement le pied des murs.

**Le chantier d'un bâtiment** se dessine tout seul : le jeu tire de son sprite `siteStages`
étapes (fondations et tas de bois, puis les murs qui montent dans un échafaudage, puis la
charpente ; trois pour une maison, six pour l'église). Pour un chantier dessiné à la main,
déposer `<nom>-0.png`, `<nom>-1.png`… à la taille du sprite et les nommer dans `siteFrames`,
comme la scierie (`scierie/chantier-*.png`).

**Nouveaux PNG d'un dossier pas encore employé** : ajouter son motif dans
`src/render/sprites.ts`, qui liste les dossiers embarqués dans le jeu.
