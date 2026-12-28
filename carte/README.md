# Carte de Perche Pixel

La carte wplace de Perche Pixel (la capture `wplace-48.3744N-0.7496E-2026-12-25T1416Z.png`, à la
racine du dépôt), reconstruite à l'intérieur du rempart blanc avec des assets posés zone par zone.

| Commande | |
| --- | --- |
| `npm run carte` | La visionneuse, avec l'éditeur d'étiquettes. |
| `npm run carte:build` | La visionneuse seule, en site statique (sans éditeur). |
| `npm run carte:reconstruire` | Recoupe la carte (`decompose.py`), puis vérifie qu'elle redonne la capture pixel pour pixel (`verify.py`). |

## Les outils Python

Dans `tools/`, à lancer dans cet ordre la première fois (ils lisent la capture à la racine) :
`mask.py` (l'intérieur du rempart), `match.py` (les sprites du jeu dans la carte), `decompose.py`
(la découpe en assets, écrite dans `public/`) et `verify.py`. Ensuite, seuls les deux derniers
servent.

Ils attendent un environnement Python dans `carte/.venv` :

```sh
python3 -m venv carte/.venv
carte/.venv/bin/pip install -r carte/tools/requirements.txt
```

`CARTE_PYTHON=/chemin/vers/python` en désigne un autre, pour `npm run carte` comme pour
`npm run carte:reconstruire`.

## Étiqueter ce qui fait partie du style

Le bouton **Éditer** de la visionneuse (ou la touche `e`) ouvre l'éditeur. Il n'existe qu'avec
`npm run carte`, car il écrit dans `tools/horsstyle.json` par le serveur de développement.

- **Dans le style** / **Hors style** sur l'asset sélectionné pose un point sur le pixel cliqué,
  dans `garder` ou `signaler`. La raison d'un hors style se tape dans le panneau. **Retirer** rend
  l'asset à l'étiquette automatique. L'effet est immédiat, sans reconstruire.
- **Revue** (`n`, `⇧N`) passe d'un asset à l'autre parmi ceux qui ne sont pas encore étiquetés à la
  main, les couleurs les plus criardes d'abord.
- **Nouvelle découpe** entoure, d'un polygone ou d'une boîte, un dessin hors style que la découpe a
  fondu dans le paysage. Il ne devient un asset à part qu'après une reconstruction.
- **Reconstruire** lance `decompose.py` puis `verify.py`, et recharge la carte. La carte indique si
  elle a été coupée avec la version actuelle de `horsstyle.json`.

Touches : `1` dans le style, `2` hors style, `0` retirer, `n` suivant, `⌘Z` annuler. Pendant un
tracé : Entrée ou double-clic pour fermer le polygone, `⌫` retire le dernier sommet, Échap annule.

Chaque modification est enregistrée tout de suite, dans la mise en page du fichier, pour que les
diffs restent lisibles. Si le fichier a changé sur le disque entre-temps (une modification à la
main, un `git checkout`), l'éditeur recharge la version du disque au lieu de l'écraser.
