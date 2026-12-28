"""Looks for the game's sprites in the screenshot.

Most sprites of assets/sprites/ were cut out of this very map, so many of them should be found
pixel for pixel. Each sprite votes for its position: a few of its rarest pixels are looked up in
the screenshot, every hit proposes an origin, and the origins with the most votes are compared
pixel by pixel. Writes .cache/matches.json.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

from common import CACHE, GAME_ARCHIVE, GAME_SPRITES, GRASS, REPO, load_rgba, source_index, to_index

ANCHORS = 40
CANDIDATES = 400
MIN_RATIO = 0.75  # share of the sprite's non-grass pixels that must be found in place
ARCHIVE_DIRS = ['ciel', 'decor', 'bird', 'siege', 'tour', 'wall', 'torche', 'potence']


def sprite_files() -> list[Path]:
    files = [p for p in GAME_SPRITES.rglob('*.png') if not p.name.endswith('_mask.png')]
    for d in ARCHIVE_DIRS:
        files += list((GAME_ARCHIVE / d).rglob('*.png'))
    return sorted(files)


class Finder:
    def __init__(self, idx: np.ndarray, region: np.ndarray):
        self.idx = idx
        self.region = region
        self.h, self.w = idx.shape
        flat = idx.ravel()
        order = np.argsort(flat, kind='stable')
        counts = np.bincount(flat, minlength=256)
        starts = np.concatenate([[0], np.cumsum(counts)])
        self.positions = {c: order[starts[c]:starts[c + 1]] for c in range(1, 64) if counts[c]}
        self.freq = counts

    def find(self, sprite: np.ndarray, rng: np.random.Generator) -> list[dict]:
        sh, sw = sprite.shape
        ys, xs = np.nonzero((sprite > 0) & (sprite < 64))
        cs = sprite[ys, xs]
        solid = cs != GRASS
        if solid.sum() < 12:
            return []
        ys, xs, cs = ys[solid], xs[solid], cs[solid]
        # Rarest colours first, a random spread among pixels of equal rarity.
        rank = self.freq[cs] + rng.random(len(cs))
        pick = np.argsort(rank)[:ANCHORS]
        origins = []
        for i in pick:
            pos = self.positions.get(int(cs[i]))
            if pos is None:
                continue
            py, px = np.divmod(pos, self.w)
            oy, ox = py - ys[i], px - xs[i]
            ok = (oy >= 0) & (ox >= 0) & (oy + sh <= self.h) & (ox + sw <= self.w)
            origins.append(oy[ok] * self.w + ox[ok])
        if not origins:
            return []
        votes, counts = np.unique(np.concatenate(origins), return_counts=True)
        top = np.argsort(-counts)[:CANDIDATES]
        top = top[counts[top] >= max(3, len(pick) // 4)]
        found = []
        for o in votes[top]:
            oy, ox = divmod(int(o), self.w)
            window = self.idx[oy:oy + sh, ox:ox + sw]
            hit = window[ys, xs] == cs
            ratio = float(hit.mean())
            if ratio >= MIN_RATIO:
                inside = float(self.region[oy:oy + sh, ox:ox + sw][ys, xs].mean())
                found.append({'x': ox, 'y': oy, 'ratio': round(ratio, 4), 'inside': round(inside, 3)})
        found.sort(key=lambda f: -f['ratio'])
        kept = []
        for f in found:  # one hit per place: near-identical origins are the same occurrence
            if all(abs(f['x'] - k['x']) > sw // 2 or abs(f['y'] - k['y']) > sh // 2 for k in kept):
                kept.append(f)
        return kept


def main() -> None:
    idx = source_index()
    region = np.load(CACHE / 'region.npy')
    finder = Finder(idx, region)
    rng = np.random.default_rng(0)
    only = sys.argv[1:]
    results = []
    for path in sprite_files():
        rel = str(path.relative_to(REPO))
        if only and not any(o in rel for o in only):
            continue
        rgba = load_rgba(path)
        sprite = to_index(rgba)
        opaque = int((rgba[..., 3] > 0).sum())
        unknown = int(((sprite == 255) & (rgba[..., 3] > 0)).sum())
        hits = finder.find(sprite, rng)
        results.append({'sprite': rel, 'w': sprite.shape[1], 'h': sprite.shape[0], 'opaque': opaque,
                        'offPalette': unknown, 'hits': hits})
        best = hits[0] if hits else None
        print(f'{rel:70s} {len(hits):3d} hits' + (f'  best {best}' if best else ''), flush=True)
    out = CACHE / ('matches.json' if not only else 'matches_partial.json')
    out.write_text(json.dumps(results, indent=1))


if __name__ == '__main__':
    main()
