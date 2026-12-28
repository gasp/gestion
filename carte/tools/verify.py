"""Rebuilds the map from carte/public alone (carte.json, zones/, assets/) and compares it with the
screenshot: every pixel inside the wall must come out identical, and nothing may be drawn outside.

Also checks that every asset of the catalogue is used and every placed asset is in the catalogue.
Writes .cache/reconstruction.png (and .cache/ecarts.png when pixels differ).
"""
from __future__ import annotations

import json
import sys

import numpy as np
from PIL import Image

from common import CACHE, CARTE, PALETTE, load_rgba, source_index, to_index

PUBLIC = CARTE / 'public'


def main() -> None:
    carte = json.loads((PUBLIC / 'carte.json').read_text())
    catalogue = json.loads((PUBLIC / 'catalogue.json').read_text())['assets']
    order = {c: i for i, c in enumerate(carte['calques'])}
    placements = {}
    for z in carte['zones']:
        for n, aid, x, y in json.loads((PUBLIC / 'zones' / f"{z['zone']}.json").read_text())['placements']:
            if n in placements and placements[n] != (aid, x, y):
                sys.exit(f'placement {n} differs between zones')
            placements[n] = (aid, x, y)
    used = {aid for aid, _, _ in placements.values()}
    missing = used - catalogue.keys()
    unused = catalogue.keys() - used
    if missing:
        sys.exit(f'{len(missing)} placed assets are not in the catalogue, e.g. {sorted(missing)[:5]}')
    if unused:
        sys.exit(f'{len(unused)} catalogue assets are never placed, e.g. {sorted(unused)[:5]}')
    positions: dict[str, list] = {}
    for aid, x, y in placements.values():
        positions.setdefault(aid, []).append([x, y])
    wrong = [a for a, p in positions.items()
             if catalogue[a]['occurrences'] != len(p) or sorted(catalogue[a]['positions']) != sorted(p)]
    if wrong:
        sys.exit(f'{len(wrong)} assets have occurrences or positions that disagree with the zones, e.g. {wrong[:5]}')

    out = np.zeros((carte['hauteur'], carte['largeur']), np.uint8)
    images: dict[str, np.ndarray] = {}
    for n, (aid, x, y) in sorted(placements.items(), key=lambda kv: (order[catalogue[kv[1][0]]['categorie']], kv[0])):
        if aid not in images:
            a = catalogue[aid]
            img = to_index(load_rgba(PUBLIC / a['fichier']))
            if img.shape != (a['h'], a['l']):
                sys.exit(f'{aid}: the PNG is {img.shape[1]}x{img.shape[0]}, the catalogue says {a["l"]}x{a["h"]}')
            if (img == 255).any():
                sys.exit(f'{aid}: colours outside the wplace palette')
            images[aid] = img
        img = images[aid]
        h, w = img.shape
        view = out[y:y + h, x:x + w]
        if view.shape != img.shape:
            sys.exit(f'{aid} at {x},{y} runs off the map')
        np.copyto(view, img, where=img > 0)

    idx = source_index()
    region = np.load(CACHE / 'region.npy')
    inside_bad = region & (out != idx)
    outside_drawn = ~region & (out != 0)
    Image.fromarray(PALETTE[out]).save(CACHE / 'reconstruction.png')
    print(f'{len(placements)} placements of {len(used)} assets in {len(carte["zones"])} zones')
    print(f'inside the wall: {int(region.sum())} px, {int(inside_bad.sum())} differ from the screenshot')
    print(f'outside the wall: {int(outside_drawn.sum())} px drawn')
    if inside_bad.any() or outside_drawn.any():
        diff = PALETTE[out][..., :3] // 4
        diff[inside_bad | outside_drawn] = (255, 0, 255)
        Image.fromarray(diff).save(CACHE / 'ecarts.png')
        sys.exit('the reconstruction differs from the screenshot: see .cache/ecarts.png')
    print('identical')


if __name__ == '__main__':
    main()
