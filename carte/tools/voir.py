"""voir.py x0 y0 x1 y1 [zoom] [out.png]: the map with each placement outlined in its category's colour.

For checking the cut by eye. Off-style placements are outlined in red, thicker.
"""
from __future__ import annotations

import json
import sys

import numpy as np
from PIL import Image, ImageDraw
from skimage.segmentation import find_boundaries

from common import CACHE, CARTE, PALETTE, source_index

COLOURS = {
    'special': (255, 0, 255), 'jeu': (0, 255, 255), 'rempart': (255, 255, 255), 'route': (255, 255, 0),
    'eau': (0, 120, 255), 'vegetation': (0, 90, 0), 'champ': (255, 150, 0), 'bati': (150, 60, 0),
    'pierre': (90, 90, 90), 'divers': (200, 0, 120), 'detail': (255, 200, 200), 'train': (255, 0, 0),
}


def main() -> None:
    x0, y0, x1, y1 = map(int, sys.argv[1:5])
    zoom = int(sys.argv[5]) if len(sys.argv) > 5 else 2
    out = sys.argv[6] if len(sys.argv) > 6 else f'/tmp/voir_{x0}_{y0}.png'
    idx = source_index()[y0:y1, x0:x1]
    owner = np.load(CACHE / 'owner.npy', mmap_mode='r')[y0:y1, x0:x1].copy()
    catalogue = json.loads((CARTE / 'public' / 'catalogue.json').read_text())['assets']
    zones = json.loads((CARTE / 'public' / 'carte.json').read_text())['zones']
    number_to_asset = {}
    for z in zones:
        for n, aid, *_ in json.loads((CARTE / 'public' / 'zones' / f"{z['zone']}.json").read_text())['placements']:
            number_to_asset[n] = aid
    img = PALETTE[idx][..., :3].repeat(zoom, 0).repeat(zoom, 1)
    big = owner.repeat(zoom, 0).repeat(zoom, 1)
    if '--teinte' in sys.argv:
        tint = np.random.default_rng(3).integers(0, 256, (int(owner.max()) + 1, 3)).astype(np.uint16)
        img = ((img.astype(np.uint16) + tint[big]) // 2).astype(np.uint8)
        img[big == 0] = PALETTE[idx][..., :3].repeat(zoom, 0).repeat(zoom, 1)[big == 0]
    edges = find_boundaries(big, mode='inner') & (big > 0)
    colour = np.zeros(big.shape + (3,), np.uint8)
    odd = np.zeros(big.shape, bool)
    for n in np.unique(big[edges]):
        a = catalogue[number_to_asset[int(n)]]
        key = 'jeu' if 'jeu' in a else a['categorie']
        sel = edges & (big == n)
        colour[sel] = COLOURS.get(key, (255, 255, 255))
        if a.get('horsStyle'):
            odd |= big == n
    img = img.copy()
    img[edges] = colour[edges]
    if odd.any():
        ring = find_boundaries(odd, mode='thick')
        img[ring] = (255, 0, 0)
    im = Image.fromarray(img)
    d = ImageDraw.Draw(im)
    for x in range((x0 // 100 + 1) * 100, x1, 100):
        d.text(((x - x0) * zoom + 2, 2), str(x), fill=(255, 255, 255))
    for y in range((y0 // 100 + 1) * 100, y1, 100):
        d.text((2, (y - y0) * zoom + 2), str(y), fill=(255, 255, 255))
    im.save(out)
    print(out)


if __name__ == '__main__':
    main()
