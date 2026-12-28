"""points.py asset_id...: a map point on each placement of these assets, for horsstyle.json."""
from __future__ import annotations

import json
import sys

import numpy as np

from common import CACHE, CARTE


def main() -> None:
    public = CARTE / 'public'
    carte = json.loads((public / 'carte.json').read_text())
    catalogue = json.loads((public / 'catalogue.json').read_text())['assets']
    owner = np.load(CACHE / 'owner.npy', mmap_mode='r')
    wanted = set(sys.argv[1:])
    seen = set()
    for z in carte['zones']:
        for n, aid, x, y in json.loads((public / 'zones' / f"{z['zone']}.json").read_text())['placements']:
            if aid not in wanted or n in seen:
                continue
            seen.add(n)
            a = catalogue[aid]
            mine = np.argwhere(owner[y:y + a['h'], x:x + a['l']] == n)
            if not len(mine):
                print(f'{aid}: no pixel of its own')
                continue
            centre = np.array([a['h'] / 2, a['l'] / 2])
            py, px = mine[np.argmin(((mine - centre) ** 2).sum(1))]
            print(f'{aid:28s} [{x + px}, {y + py}]  {a["l"]}x{a["h"]} insolite {a["insolite"]}')


if __name__ == '__main__':
    main()
