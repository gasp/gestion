"""Finds the region inside the white wall and writes it to carte/masque.png.

The wall is a band of white and grey pixels, but fan art is pasted over it in places, so a plain
flood fill leaks. Instead: every pixel gets its distance to the nearest wall pixel, the inside and
the outside are seeded far from any wall, and a watershed grows both seeds until they meet on the
wall. Where pasted art hides the wall, `wall.json` adds barrier lines along its hidden course and
extra seeds on either side.
"""
from __future__ import annotations

import json

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage.draw import line as draw_line
from skimage.draw import polygon as draw_polygon
from skimage.segmentation import watershed

from common import CACHE, CARTE, source_index

WALL_CORE = [5, 4, 32]  # white top, light and mid grey
WALL_BAND = [2, 3, 4, 5, 32, 58, 59, 60]  # the whole band, its shadow side included
BAND_WIDTH = 14


def inside_mask(idx: np.ndarray, fixes: dict) -> np.ndarray:
    h, w = idx.shape
    wall = np.isin(idx, WALL_CORE)
    for barrier in fixes['barriers']:
        pts = barrier['points']
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            rr, cc = draw_line(y0, x0, y1, x1)
            for d in range(-2, 3):
                for e in range(-2, 3):
                    wall[np.clip(rr + d, 0, h - 1), np.clip(cc + e, 0, w - 1)] = True
    dist = ndi.distance_transform_edt(~wall).astype(np.float32)
    free, _ = ndi.label(dist > fixes['radius'], structure=np.ones((3, 3)))
    cx, cy = fixes['centre']
    border = np.unique(np.concatenate([free[0], free[-1], free[:, 0], free[:, -1]]))
    outside = np.isin(free, border[border > 0])
    if outside[cy, cx]:
        raise SystemExit('the outside reaches the centre: a barrier is missing in wall.json')
    markers = np.zeros(idx.shape, np.int32)
    markers[outside] = 1
    markers[free == free[cy, cx]] = 2
    for key, value in (('outside', 1), ('inside', 2)):
        for seed in fixes[key]:
            xs, ys = zip(*seed['polygon'])
            rr, cc = draw_polygon(ys, xs, idx.shape)
            markers[rr, cc] = value
    inside = watershed(-dist, markers) == 2
    parts, _ = ndi.label(inside)
    return ndi.binary_fill_holes(parts == parts[cy, cx])


def with_wall_band(idx: np.ndarray, inside: np.ndarray) -> np.ndarray:
    """The watershed stops in the middle of the wall: grow it through the rest of the band."""
    band = np.isin(idx, WALL_BAND)
    region = ndi.binary_dilation(inside, np.ones((3, 3), bool), iterations=BAND_WIDTH, mask=band | inside)
    # Coloured flecks on the wall top are not band colours: close the pinholes they leave.
    near = ndi.distance_transform_edt(~inside) <= BAND_WIDTH
    region |= ndi.binary_closing(region, np.ones((5, 5), bool)) & near
    return ndi.binary_fill_holes(region)


def main() -> None:
    idx = source_index()
    fixes = json.loads((CARTE / 'tools' / 'wall.json').read_text())
    inside = inside_mask(idx, fixes)
    region = with_wall_band(idx, inside)
    np.save(CACHE / 'inside.npy', inside)
    np.save(CACHE / 'region.npy', region)
    ys, xs = np.nonzero(region)
    print(f'inside {int(inside.sum())} px, with the wall band {int(region.sum())} px, '
          f'bbox x {xs.min()}..{xs.max()} y {ys.min()}..{ys.max()}')
    Image.fromarray(region).save(CARTE / 'masque.png', optimize=True)


if __name__ == '__main__':
    main()
