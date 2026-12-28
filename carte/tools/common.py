"""Paths, palette and loaders shared by the map reconstruction tools."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

CARTE = Path(__file__).resolve().parent.parent
REPO = CARTE.parent
SOURCE = REPO / 'wplace-48.3744N-0.7496E-2026-12-25T1416Z.png'
CACHE = CARTE / '.cache'
ASSETS = CARTE / 'assets'
ZONES = CARTE / 'zones'
GAME_SPRITES = REPO / 'assets' / 'sprites'
GAME_ARCHIVE = REPO / 'assets' / 'archive'

# The 64 wplace colours. Index 0 is "no pixel"; the screenshot only ever uses 1..63.
PALETTE_HEX = [
    None, '000000', '3c3c3c', '787878', 'd2d2d2', 'ffffff', '600018', 'ed1c24', 'ff7f27', 'f6aa09',
    'f9dd3b', 'fffabc', '0eb968', '13e67b', '87ff5e', '0c816e', '10aea6', '13e1be', '28509e', '4093e4',
    '60f7f2', '6b50f6', '99b1fb', '780c99', 'aa38b9', 'e09ff9', 'cb007a', 'ec1f80', 'f38da9', '684634',
    '95682a', 'f8b277', 'aaaaaa', 'a50e1e', 'fa8072', 'e45c1a', 'd6b594', '9c8431', 'c5ad31', 'e8d45f',
    '4a6b3a', '5a944a', '84c573', '0f799f', 'bbfaf2', '7dc7ff', '4d31b8', '4a4284', '7a71c4', 'b5aef1',
    'dba463', 'd18051', 'ffc5a5', '9b5249', 'd18078', 'fab6a4', '7b6352', '9c846b', '333941', '6d758d',
    'b3b9d1', '6d643f', '948c6b', 'cdc59e',
]
PALETTE = np.zeros((64, 4), np.uint8)
for i, h in enumerate(PALETTE_HEX):
    if h:
        PALETTE[i] = [int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255]

GRASS = 42  # #84c573, the ground everywhere inside the wall (and the game's ground colour)


def rgb_key(rgb: np.ndarray) -> np.ndarray:
    rgb = rgb.astype(np.uint32)
    return (rgb[..., 0] << 16) | (rgb[..., 1] << 8) | rgb[..., 2]


_KEYS = rgb_key(PALETTE[:, :3])


def to_index(rgba: np.ndarray) -> np.ndarray:
    """RGBA pixels to palette indices; transparent pixels become 0, unknown colours 255."""
    keys = rgb_key(rgba[..., :3])
    out = np.full(keys.shape, 255, np.uint8)
    for i in range(1, 64):
        out[keys == _KEYS[i]] = i
    out[rgba[..., 3] == 0] = 0
    return out


def load_rgba(path: Path) -> np.ndarray:
    return np.array(Image.open(path).convert('RGBA'))


def source_index(path: Path = SOURCE) -> np.ndarray:
    """The screenshot as palette indices, cached since the conversion takes a few seconds."""
    CACHE.mkdir(exist_ok=True)
    cached = CACHE / 'source_index.npy'
    if cached.exists() and cached.stat().st_mtime > path.stat().st_mtime:
        return np.load(cached)
    idx = to_index(load_rgba(path))
    if (idx == 255).any():
        raise SystemExit(f'{path.name}: {int((idx == 255).sum())} pixels are not wplace colours')
    np.save(cached, idx)
    return idx


def save_index_png(path: Path, idx: np.ndarray) -> None:
    """Palette indices (0 = transparent) to an RGBA PNG."""
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(PALETTE[idx]).save(path, optimize=True)


def write_json(path: Path, data, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if compact:
        text = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
    else:
        text = json.dumps(data, ensure_ascii=False, indent=1)
    path.write_text(text + '\n', encoding='utf-8')
