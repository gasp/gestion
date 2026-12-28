"""planche.py out.png [filter] [count] [start]: a contact sheet of assets, for review by eye.

filter: 'grands' (largest first, default), 'insolites' (loudest colours first) or a category name.
Each asset is shown on grass, scaled to fit its cell, with its id.
"""
from __future__ import annotations

import json
import sys

from PIL import Image, ImageDraw

from common import CARTE

CELL = 220
COLS = 6


def main() -> None:
    out = sys.argv[1]
    which = sys.argv[2] if len(sys.argv) > 2 else 'grands'
    count = int(sys.argv[3]) if len(sys.argv) > 3 else 36
    start = int(sys.argv[4]) if len(sys.argv) > 4 else 0
    cat = json.loads((CARTE / 'public' / 'catalogue.json').read_text())['assets']
    items = [(k, a) for k, a in cat.items() if which not in ('grands', 'insolites')
             or a['categorie'] not in ('sol', 'detail', 'route', 'rempart', 'train')]
    if which == 'grands':
        items.sort(key=lambda kv: -kv[1]['pixels'])
    elif which == 'insolites':
        items = [kv for kv in items if kv[1]['pixels'] >= 150]
        items.sort(key=lambda kv: -kv[1]['insolite'])
    else:
        items = [kv for kv in items if kv[1]['categorie'] == which]
        items.sort(key=lambda kv: -kv[1]['pixels'])
    items = items[start:start + count]
    rows = (len(items) + COLS - 1) // COLS
    sheet = Image.new('RGB', (COLS * CELL, rows * (CELL + 14)), (40, 40, 40))
    d = ImageDraw.Draw(sheet)
    for i, (k, a) in enumerate(items):
        img = Image.open(CARTE / 'public' / a['fichier']).convert('RGBA')
        fit = (CELL - 4) / max(img.width, img.height)
        s = min(4, int(fit)) if fit >= 1 else fit
        img = img.resize((max(1, int(img.width * s)), max(1, int(img.height * s))),
                         Image.NEAREST if s >= 1 else Image.BOX)
        bg = Image.new('RGBA', img.size, (132, 197, 115, 255))
        bg.alpha_composite(img)
        x, y = (i % COLS) * CELL, (i // COLS) * (CELL + 14)
        sheet.paste(bg.convert('RGB'), (x + (CELL - img.width) // 2, y + (CELL - img.height) // 2))
        label = f"{k} {a['insolite']:.2f}" + (' HS' if a.get('horsStyle') else '')
        d.text((x + 2, y + CELL), label, fill=(255, 255, 0) if a.get('horsStyle') else (255, 255, 255))
    sheet.save(out)
    print(out, len(items))


if __name__ == '__main__':
    main()
