"""Cuts the map inside the wall into assets and places them zone by zone.

Writes carte/public/: assets/<categorie>/*.png, catalogue.json (one entry per asset), carte.json
(the zone grid) and zones/<zone>.json (the placements drawn in each zone).

Every painted pixel inside the wall goes to exactly one placement, taken in this order, each
step working on what the previous ones left:
1. the off-style drawings outlined by hand in horsstyle.json;
2. the areas of speciaux.json, one huge asset each (Skypiea, the title...);
3. the game's sprites found by match.py: the sprite itself where the map shows it pixel for
   pixel, otherwise a variant cut from the map over the sprite's outline;
4. the wall, the roads, the water and the train's passengers;
5. the drawings in loud colours or outlined in black;
6. everything else, split where the foreground thins out (a watershed on its blurred density);
7. the leftover specks (flowers, lone pixels), one asset per zone.
A piece larger than a zone is cut along the zone grid. The ground is one grass asset per zone,
and identical cut-outs share one asset.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import unicodedata

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage.draw import polygon as draw_polygon
from skimage.morphology import h_maxima, remove_small_holes
from skimage.segmentation import watershed

from common import CACHE, CARTE, GRASS, PALETTE, REPO, load_rgba, source_index, to_index, write_json

PUBLIC = CARTE / 'public'
TOOLS = CARTE / 'tools'
ZONE = 512
OVERVIEW = 12  # map pixels per pixel of the minimap picture
WALL_BAND = [2, 3, 4, 5, 32, 58, 59, 60]
WALL_DEPTH = 34  # px from the outer edge of the region
WATER = [18, 19, 20, 43, 44, 45]
WATER_GLINTS = [4, 5, 22]
BANKS = [GRASS, 40, 41, 11, 29, 30, 37, 38, 39, 10, 9, 50, 36, 2, 3, 62, 63]
ROAD = 11
NEAR = 0.9  # share of a game sprite's pixels found in place for it to be placed as a variant
SIGMA = 10.0  # blur of the foreground density, px
DEPTH = 20  # dip of the density (out of 255) that separates two objects
SPECK = 12  # px; a smaller isolated piece goes to its zone's speck asset
EIGHT = np.ones((3, 3), bool)

# Colour families, to name the category of a piece cut from the map.
FAMILIES = {
    'vert': [40, 41, 15, 16, 17, 12, 13, 14],
    'jaune': [10, 9, 38, 39, 37, 8],
    'brun': [29, 30, 50, 51, 56, 57, 53, 62, 61],
    'clair': [11, 36, 52, 31, 63, 55, 54],
    'gris': [2, 3, 4, 5, 32, 58, 59, 60],
    'noir': [1],
    'vif': [6, 7, 33, 34, 35, 21, 22, 23, 24, 25, 26, 27, 28, 46],
    'mauve': [47, 48, 49],  # lavender fields, as well as loud drawings
    'bleu': WATER,
}
LOUD = FAMILIES['vif'] + FAMILIES['noir']
FIGURE_MIN = 60  # px
FIGURE_HOLE = 1500  # px; a loud outline around a larger area is a frame, not a figure
ODD = 0.2  # share of loud colours from which a piece is flagged off-style
ODD_NOTE = "couleurs vives et contours noirs, rares dans le reste de la carte : un dessin d'un autre style"
NEVER_ODD = {'sol', 'route', 'eau', 'rempart', 'detail', 'panneau', 'champ'}
# Draw order. Placements never share a pixel, so it only matters for the look of a selection.
LAYERS = ['sol', 'eau', 'route', 'champ', 'vegetation', 'detail', 'paysage', 'bati', 'pierre', 'maison', 'decor',
          'ville', 'divers', 'figure', 'panneau', 'ciel', 'rempart', 'train', 'special']
ARCHIVED = "rangé dans assets/archive/ : dessiné à une autre échelle que la carte"


def zone_name(zx: int, zy: int) -> str:
    return f'{chr(65 + zx)}{zy + 1}'


def slug(text: str) -> str:
    text = unicodedata.normalize('NFKD', text).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', text.lower()).strip('-')


def game_category(rel: str) -> str:
    parts = rel.split('/')
    if parts[1] == 'archive':
        return 'ciel' if parts[2] in ('ciel', 'bird') else 'decor'
    top, name = parts[2], parts[-1].lower()
    if top == 'ville':
        return 'ville'
    if top == 'house':
        return 'maison'
    if top == 'tree' or name.startswith(('buisson', 'herbe')):
        return 'vegetation'
    if top in ('ciel', 'montgolfiere'):
        return 'ciel'
    if name.startswith('champ'):
        return 'champ'
    return 'decor'


def game_name(rel: str) -> str:
    parts = rel.split('/')
    if parts[2] == 'ville':
        return slug(parts[3])
    return slug(parts[-1].rsplit('.', 1)[0])


class Cut:
    """The map split into placements: `owner` holds, for each pixel, the placement that draws it."""

    def __init__(self, idx: np.ndarray, region: np.ndarray, flags: bytes):
        self.idx = idx
        self.region = region
        # horsstyle.json, read once so that a run never mixes two versions; carte.json records which.
        self.flags = json.loads(flags)
        self.flags_version = hashlib.sha1(flags).hexdigest()
        self.fg = region & (idx != GRASS) & (idx != 0)
        self.owner = np.zeros(idx.shape, np.int32)
        self.meta: list[dict] = []
        h, w = idx.shape
        self.zone_of = (np.arange(h) // ZONE)[:, None] * 64 + (np.arange(w) // ZONE)[None, :]

    def free(self) -> np.ndarray:
        return self.fg & (self.owner == 0)

    def add(self, mask: np.ndarray, win: tuple[slice, slice] | None = None, **meta) -> None:
        """One placement over `mask`, which covers the window `win` (the whole map by default)."""
        self.meta.append(meta)
        owner = self.owner if win is None else self.owner[win]
        owner[mask & (owner == 0)] = len(self.meta)

    def add_labels(self, lab: np.ndarray, make) -> int:
        """Adds one placement per label of `lab` (0 = none); `make(label)` gives its metadata."""
        n = int(lab.max())
        if not n:
            return 0
        base = len(self.meta)
        take = (lab > 0) & (self.owner == 0)
        self.owner[take] = base + lab[take]
        self.meta.extend(make(i) for i in range(1, n + 1))
        return n

    def by_zone(self, mask: np.ndarray, lab: np.ndarray | None = None, always: bool = False) -> np.ndarray:
        """Labels of `mask`: its connected pieces, those larger than a zone cut along the grid."""
        if lab is None:
            lab, _ = ndi.label(mask, EIGHT)
        sel = lab > 0
        key = lab[sel].astype(np.int64) * 4096
        if always:
            key += self.zone_of[sel]
        else:
            objs = ndi.find_objects(lab)
            big = np.zeros(int(lab.max()) + 1, bool)
            for i, s in enumerate(objs):
                if s is not None and (s[0].stop - s[0].start > ZONE or s[1].stop - s[1].start > ZONE):
                    big[i + 1] = True
            cut = big[lab[sel]]
            key[cut] += self.zone_of[sel][cut]
        _, inv = np.unique(key, return_inverse=True)
        out = np.zeros(lab.shape, np.int32)
        out[sel] = inv.ravel() + 1
        return out


def specials(cut: Cut) -> None:
    conf = json.loads((TOOLS / 'speciaux.json').read_text())
    for z in conf['zones']:
        xs, ys = zip(*z['polygone'])
        rr, cc = draw_polygon(ys, xs, cut.idx.shape)
        inside = np.zeros(cut.idx.shape, bool)
        inside[rr, cc] = True
        take = inside & cut.free()
        meta = {'categorie': z['categorie'], 'nom': z['nom'], 'titre': z['titre']}
        if z.get('horsStyle'):
            meta['horsStyle'] = z['horsStyle']
        if z.get('decoupe') == 'zone':
            meta['parZone'] = True
            one = take.astype(np.int32)
            n = cut.add_labels(cut.by_zone(take, lab=one, always=True), lambda i: dict(meta))
        else:
            cut.add(take, **meta)
            n = 1
        print(f"  {z['nom']}: {int(take.sum())} px, {n} placement(s)")


def game_sprites(cut: Cut) -> None:
    matches = json.loads((CACHE / 'matches.json').read_text())
    candidates = []
    for m in matches:
        rel = m['sprite']
        strict = '/tree/' in rel or '/archive/wall/' in rel  # their partial hits are just look-alikes
        for hit in m['hits']:
            if hit['inside'] >= 0.5 and hit['ratio'] >= (1.0 if strict else NEAR):
                candidates.append((hit['ratio'] * m['opaque'], rel, hit))
    candidates.sort(key=lambda c: -c[0])
    sprites: dict[str, np.ndarray] = {}
    placed = exact_count = 0
    for _, rel, hit in candidates:
        if rel not in sprites:
            sprites[rel] = to_index(load_rgba(REPO / rel))
        sprite = sprites[rel]
        x, y = hit['x'], hit['y']
        sh, sw = sprite.shape
        win = (slice(y, y + sh), slice(x, x + sw))
        opaque = (sprite > 0) & (sprite < 64)
        foot = opaque & cut.region[win]
        free = foot & (cut.owner[win] == 0)
        if free.sum() < max(SPECK, 0.85 * foot.sum()):
            continue
        exact = free.sum() == foot.sum() == (sprite > 0).sum() and np.array_equal(cut.idx[win][opaque], sprite[opaque])
        meta = {'categorie': game_category(rel), 'jeu': rel, 'ressemblance': hit['ratio'], 'exact': bool(exact),
                'nom': game_name(rel)}
        if '/archive/' in rel:
            meta['horsStyle'] = ARCHIVED
        if exact:
            meta['image'] = (rel, x, y, sw, sh)
        cut.add(free, win, **meta)
        placed += 1
        exact_count += bool(exact)
    print(f'  {placed} game sprites placed, {exact_count} of them exactly as in the game')


def wall_mask(cut: Cut) -> np.ndarray:
    """The grey band running along the outer edge of the region."""
    ys, xs = np.nonzero(cut.region)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    win = (slice(y0 - 1, y1 + 1), slice(x0 - 1, x1 + 1))
    region = cut.region[win]
    depth = ndi.distance_transform_edt(region)
    band = ndi.binary_closing(np.isin(cut.idx[win], WALL_BAND), EIGHT) & region & (depth <= WALL_DEPTH)
    lab, _ = ndi.label(band, EIGHT)
    edge = np.unique(lab[(depth <= 2) & band])
    mask = np.zeros(cut.idx.shape, bool)
    mask[win] = np.isin(lab, edge[edge > 0])
    return mask


def wall(cut: Cut) -> None:
    take = wall_mask(cut) & cut.free()
    n = cut.add_labels(cut.by_zone(take, always=True), lambda i: {'categorie': 'rempart'})
    print(f'  wall: {int(take.sum())} px in {n} pieces')


def roads(cut: Cut) -> None:
    yellow = cut.idx == ROAD
    thick = ndi.binary_dilation(ndi.binary_opening(yellow, EIGHT), EIGHT)
    road = yellow & ~thick & cut.free()
    lab, _ = ndi.label(road, EIGHT)
    sizes = np.bincount(lab.ravel())
    road &= sizes[lab] >= 30
    n = cut.add_labels(cut.by_zone(road), lambda i: {'categorie': 'route'})
    print(f'  roads: {int(road.sum())} px in {n} pieces')


def water(cut: Cut) -> None:
    blue = np.isin(cut.idx, WATER)
    wet = ndi.binary_closing(blue, EIGHT) & np.isin(cut.idx, WATER + WATER_GLINTS) & cut.free()
    lab, n = ndi.label(wet, EIGHT)
    sizes = np.bincount(lab.ravel(), minlength=n + 1)
    # Water lies in the landscape; blue fan art is outlined in black or other loud colours.
    rim = (ndi.grey_dilation(lab, footprint=EIGHT) > 0) & (lab == 0)
    rim_lab = ndi.grey_dilation(lab, footprint=EIGHT)[rim]
    rim_all = np.bincount(rim_lab, minlength=n + 1)
    rim_land = np.bincount(rim_lab, weights=np.isin(cut.idx[rim], BANKS), minlength=n + 1)
    keep = (sizes >= 60) & (rim_land >= 0.6 * np.maximum(rim_all, 1))
    keep[0] = False
    wet &= keep[lab]
    n = cut.add_labels(cut.by_zone(wet), lambda i: {'categorie': 'eau'})
    print(f'  water: {int(wet.sum())} px in {n} pieces')


def padded_window(mask: np.ndarray, pad: int) -> tuple[slice, slice]:
    ys, xs = np.nonzero(mask)
    return (slice(max(0, ys.min() - pad), min(mask.shape[0], ys.max() + 1 + pad)),
            slice(max(0, xs.min() - pad), min(mask.shape[1], xs.max() + 1 + pad)))


def passengers(cut: Cut) -> None:
    """What stands on the train's wagons: the pieces touching the top of the band, shorter than
    `passagers` px (taller ones are landscape running into the rails)."""
    for z in json.loads((TOOLS / 'speciaux.json').read_text())['zones']:
        if not z.get('passagers'):
            continue
        top = min(y for _, y in z['polygone'])
        strip = (slice(top - z['passagers'], top), slice(None))
        lab, n = ndi.label(cut.free()[strip], EIGHT)
        riding = np.setdiff1d(np.unique(lab[-1]), np.unique(lab[0]))
        green = np.bincount(lab.ravel(), weights=np.isin(cut.idx[strip], FAMILIES['vert']).ravel(), minlength=n + 1)
        sizes = np.bincount(lab.ravel(), minlength=n + 1)
        riding = riding[green[riding] < 0.3 * sizes[riding]]  # a wood or a hamlet by the rails stays landscape
        mask = np.zeros(cut.idx.shape, bool)
        mask[strip] = np.isin(lab, riding[riding > 0])
        meta = {'categorie': z['categorie'], 'nom': 'passager', 'parZone': True,
                'titre': 'Un passager du train de wplace', 'horsStyle': z['horsStyle']}
        n = cut.add_labels(cut.by_zone(mask), lambda i: dict(meta))
        print(f'  {n} passengers, {int(mask.sum())} px')


def hand_cut(cut: Cut) -> None:
    """The drawings outlined in horsstyle.json, before anything else can swallow them (a special
    area, a variant of a game sprite, the landscape they touch). They leave the wall whole unless
    they are painted over it (`surLeRempart`), and keep only their own colours when they fly over
    a wood (`couleurs`)."""
    wall_band = wall_mask(cut)
    for f in cut.flags['decouper']:
        area = np.zeros(cut.idx.shape, bool)
        for x0, y0, x1, y1 in f.get('boites', []):
            area[y0:y1, x0:x1] = True
        for poly in f.get('polygones', []):
            xs, ys = zip(*poly)
            rr, cc = draw_polygon(ys, xs, area.shape)
            area[rr, cc] = True
        if not f.get('surLeRempart'):
            area &= ~wall_band
        if 'couleurs' in f:
            area &= np.isin(cut.idx, f['couleurs'])
        cut.add(area & cut.free(), categorie='figure', nom=f['nom'], titre=f['note'], horsStyle=f['note'])
    print(f"  {len(cut.flags['decouper'])} drawings cut out by hand")


def figures(cut: Cut) -> None:
    """Drawings standing on the map, cut out before the landscape so that they don't merge with
    the wood or the village they touch: whatever is drawn in loud colours or outlined in black
    (fan art, logos, signs) together with what that encloses."""
    win = padded_window(cut.free(), 8)
    r = cut.free()[win]
    loud = r & np.isin(cut.idx[win], LOUD)
    dominant = r & (ndi.gaussian_filter(loud.astype(np.float32), 2) > ndi.gaussian_filter((r & ~loud).astype(np.float32), 2))
    # A loud outline keeps what it encloses (the white of a sign, a face), unless that is a whole landscape.
    enclosed = remove_small_holes(ndi.binary_closing(loud, EIGHT), max_size=FIGURE_HOLE)
    shape = (remove_small_holes(ndi.binary_closing(dominant, EIGHT, iterations=2), max_size=FIGURE_HOLE) | enclosed) & r
    lab, n = ndi.label(shape, EIGHT)
    sizes = np.bincount(lab.ravel(), minlength=n + 1)
    loud_px = np.bincount(lab.ravel(), weights=loud.ravel(), minlength=n + 1)
    keep = (sizes >= FIGURE_MIN) & (loud_px >= 0.3 * sizes)
    keep[0] = False
    full = np.zeros(cut.idx.shape, np.int32)
    full[win] = np.where(keep[lab], lab, 0)
    n = cut.add_labels(cut.by_zone(full > 0, lab=full), lambda i: {'categorie': 'figure'})
    print(f'  {n} loud drawings, {int((full > 0).sum())} px')


def objects(cut: Cut) -> None:
    rest = cut.free()
    win = padded_window(rest, int(3 * SIGMA))
    r = rest[win]
    density = ndi.gaussian_filter(r.astype(np.float32), SIGMA)
    density = np.round(density * 255).astype(np.uint8)
    markers, _ = ndi.label(h_maxima(density, DEPTH), EIGHT)
    # Specks a pixel or two away from an object are flooded with it.
    flood = ndi.binary_dilation(r, EIGHT, iterations=2) & cut.region[win]
    seg = watershed(-density.astype(np.int16), markers, mask=flood)
    seg[~r] = 0
    loose, _ = ndi.label(r & (seg == 0), EIGHT)
    sizes = np.bincount(loose.ravel())
    lone = (loose > 0) & (sizes[loose] >= SPECK)
    seg[lone] = loose[lone] + seg.max()
    full = np.zeros(cut.idx.shape, np.int32)
    full[win] = seg
    lab = cut.by_zone(full > 0, lab=full)
    n = cut.add_labels(lab, lambda i: {'categorie': None})
    print(f'  objects: {int((lab > 0).sum())} px in {n} pieces')


def specks(cut: Cut) -> None:
    rest = cut.free()
    n = cut.add_labels(cut.by_zone(rest, lab=np.where(rest, 1, 0).astype(np.int32), always=True),
                       lambda i: {'categorie': 'detail'})
    print(f'  specks: {int(rest.sum())} px in {n} zone assets')


def family_shares(colours: np.ndarray) -> dict[str, float]:
    counts = np.bincount(colours, minlength=64)
    total = max(1, counts.sum())
    return {f: counts[c].sum() / total for f, c in FAMILIES.items()}


def guess_category(colours: np.ndarray) -> str:
    f = family_shares(colours)
    if f['bleu'] > 0.5:
        return 'eau'
    if f['vert'] > 0.55:
        return 'vegetation'
    if f['jaune'] > 0.45 or f['mauve'] > 0.45:
        return 'champ'
    if f['gris'] > 0.5:
        return 'pierre'
    if f['brun'] + f['clair'] > 0.5:
        return 'bati'
    if f['vert'] > 0.25 and f['vif'] + f['noir'] < 0.08:
        return 'paysage'  # a village with its trees and fields, a wood with a farm...
    return 'divers'


def is_sign(crop: np.ndarray) -> bool:
    """A place-name sign: a small white panel framed in red, much wider than tall."""
    h, w = crop.shape
    painted = int((crop > 0).sum())
    if h > 26 or w < 1.8 * h or painted < max(40, 0.45 * w * h):
        return False
    return (crop == 5).sum() >= 0.25 * painted and np.isin(crop, [7, 33]).sum() >= 0.08 * painted


def odd_score(colours: np.ndarray) -> float:
    """How little a piece looks like the map: loud colours and black, which the landscape barely uses."""
    f = family_shares(colours)
    return round(f['vif'] + f['noir'], 3)


def save_asset(path, indices: np.ndarray) -> None:
    """A palette PNG over the 64 wplace colours, index 0 transparent: a third of the size of RGBA."""
    path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.fromarray(indices.astype(np.uint8), mode='P')
    img.putpalette(PALETTE[:, :3].ravel().tolist())
    img.save(path, optimize=True, transparency=0)


def file_safe(path: str) -> str:
    path = unicodedata.normalize('NFKD', path).encode('ascii', 'ignore').decode()
    return re.sub(r'[^A-Za-z0-9/_-]+', '-', path)


def write_outputs(cut: Cut) -> None:
    idx, owner = cut.idx, cut.owner
    for d in ('assets', 'zones'):
        shutil.rmtree(PUBLIC / d, ignore_errors=True)
    (PUBLIC / 'zones').mkdir(parents=True)
    slices = ndi.find_objects(owner)
    assets: dict[str, dict] = {}
    by_key: dict[bytes, str] = {}
    counters: dict[str, int] = {}
    placements = []
    for n, meta in enumerate(cut.meta, start=1):
        s = slices[n - 1] if n - 1 < len(slices) else None
        if 'image' in meta:
            rel, x, y, w, h = meta['image']
            key = rel.encode()
        elif s is None:
            continue
        else:
            y, x = s[0].start, s[1].start
            h, w = s[0].stop - y, s[1].stop - x
            crop = np.where(owner[s] == n, idx[s], 0).astype(np.uint8)
            key = hashlib.sha1(np.array([w, h], np.int32).tobytes() + crop.tobytes()).digest()
        aid = by_key.get(key)
        if aid is None:
            cat = meta['categorie']
            if 'image' in meta:
                aid = 'jeu/' + file_safe(rel.split('/', 1)[1].removeprefix('sprites/').rsplit('.', 1)[0])
                path = PUBLIC / 'assets' / f'{aid}.png'
                path.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(REPO / rel, path)
                colours = to_index(load_rgba(REPO / rel))
                colours = colours[(colours > 0) & (colours < 64)]
            else:
                colours = crop[crop > 0]
                cat = cat or guess_category(colours)
                if cat == 'figure' and 'nom' not in meta and is_sign(crop):
                    cat = 'panneau'
                named = bool(meta.get('nom'))
                zone = zone_name((x + w // 2) // ZONE, (y + h // 2) // ZONE)
                if named and meta.get('parZone'):
                    base = f"{cat}/{meta['nom']}-{zone}"
                elif named:
                    base = f"{cat}/{meta['nom']}"
                else:
                    base = f'{cat}/{zone}'
                k = counters[base] = counters.get(base, 0) + 1
                aid = base if k == 1 and (named or cat == 'detail') else f'{base}-{k}'
                save_asset(PUBLIC / 'assets' / f'{aid}.png', crop)
            entry = {'fichier': f'assets/{aid}.png', 'categorie': cat, 'l': int(w), 'h': int(h),
                     'pixels': int(colours.size), 'occurrences': 0, 'positions': [],
                     'insolite': odd_score(colours)}
            for k in ('titre', 'jeu', 'ressemblance', 'exact', 'horsStyle'):
                if k in meta:
                    entry[k] = meta[k]
            assets[aid] = entry
            by_key[key] = aid
        assets[aid]['occurrences'] += 1
        assets[aid]['positions'].append([int(x), int(y)])
        placements.append((n, aid, int(x), int(y), int(w), int(h)))

    flag_assets(assets, placements, owner, cut.flags)
    ground(cut, assets, placements)
    zones = write_zones(assets, placements)
    write_json(PUBLIC / 'catalogue.json', {'assets': assets})
    overview(cut)
    ys, xs = np.nonzero(cut.region)
    counts: dict[str, int] = {}
    for a in assets.values():
        counts[a['categorie']] = counts.get(a['categorie'], 0) + 1
    write_json(PUBLIC / 'carte.json', {
        'source': REPO.joinpath('wplace-48.3744N-0.7496E-2026-12-25T1416Z.png').name,
        'largeur': int(owner.shape[1]), 'hauteur': int(owner.shape[0]),
        'emprise': [int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1],
        'zone': ZONE, 'apercu': {'fichier': 'apercu.png', 'echelle': OVERVIEW},
        'calques': LAYERS, 'categories': counts, 'zones': zones,
        'placements': len(placements), 'assets': len(assets),
        'etiquettes': cut.flags_version,
    })
    print(f'{len(assets)} assets, {len(placements)} placements, {len(zones)} zones')


def flag_assets(assets: dict, placements: list, owner: np.ndarray, flags: dict) -> None:
    """The automatic flag, then the points of horsstyle.json. An asset a point decides keeps what the
    automatic flag said in `horsStyleAuto` (null: nothing), so that the editor can take the point back."""
    for a in assets.values():
        if 'horsStyle' not in a and a['categorie'] not in NEVER_ODD and a['insolite'] >= ODD and a['pixels'] >= 30:
            a['horsStyle'] = ODD_NOTE
    number_to_asset = {n: aid for n, aid, *_ in placements}
    for key in ('signaler', 'garder'):
        for f in flags[key]:
            x, y = f['point']
            inside = 0 <= y < owner.shape[0] and 0 <= x < owner.shape[1]
            aid = number_to_asset.get(int(owner[y, x])) if inside else None
            if aid is None:
                print(f"  horsstyle.json: nothing at {x},{y} ({f['note']})")
                continue
            a = assets[aid]
            a.setdefault('horsStyleAuto', a.get('horsStyle'))
            if key == 'signaler':
                a['horsStyle'] = f['note']
            else:
                a.pop('horsStyle', None)


def ground(cut: Cut, assets: dict, placements: list) -> None:
    painted = cut.region & (cut.idx != 0)
    ys, xs = np.nonzero(cut.region)
    n = len(cut.meta)
    for zy in range(ys.min() // ZONE, ys.max() // ZONE + 1):
        for zx in range(xs.min() // ZONE, xs.max() // ZONE + 1):
            win = (slice(zy * ZONE, (zy + 1) * ZONE), slice(zx * ZONE, (zx + 1) * ZONE))
            m = painted[win]
            if not m.any():
                continue
            aid = f'sol/{zone_name(zx, zy)}'
            save_asset(PUBLIC / 'assets' / f'{aid}.png', np.where(m, GRASS, 0))
            h, w = m.shape
            assets[aid] = {'fichier': f'assets/{aid}.png', 'categorie': 'sol', 'l': w, 'h': h, 'pixels': int(m.sum()),
                           'occurrences': 1, 'positions': [[zx * ZONE, zy * ZONE]], 'insolite': 0.0}
            n += 1
            placements.append((n, aid, zx * ZONE, zy * ZONE, w, h))


def overview(cut: Cut) -> None:
    """A small picture of the region for the viewer's minimap, one pixel per OVERVIEW map pixels."""
    ys, xs = np.nonzero(cut.region)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgba = PALETTE[np.where(cut.region, cut.idx, 0)[y0:y1, x0:x1]]
    img = Image.fromarray(rgba).resize(((x1 - x0) // OVERVIEW, (y1 - y0) // OVERVIEW), Image.BOX)
    img.save(PUBLIC / 'apercu.png', optimize=True)


def write_zones(assets: dict, placements: list) -> list[dict]:
    order = {c: i for i, c in enumerate(LAYERS)}
    zones: dict[tuple[int, int], list] = {}
    for p in placements:
        n, aid, x, y, w, h = p
        for zy in range(y // ZONE, (y + h - 1) // ZONE + 1):
            for zx in range(x // ZONE, (x + w - 1) // ZONE + 1):
                zones.setdefault((zx, zy), []).append(p)
    out = []
    for (zx, zy), items in sorted(zones.items(), key=lambda kv: (kv[0][1], kv[0][0])):
        items.sort(key=lambda p: (order[assets[p[1]]['categorie']], p[0]))
        name = zone_name(zx, zy)
        home = [p for p in items if (p[2] + p[4] // 2) // ZONE == zx and (p[3] + p[5] // 2) // ZONE == zy]
        write_json(PUBLIC / 'zones' / f'{name}.json', {
            'zone': name, 'x': zx * ZONE, 'y': zy * ZONE,
            'placements': [[n, aid, x, y] for n, aid, x, y, _, _ in items],
        }, compact=True)
        x0 = min(p[2] for p in items)
        y0 = min(p[3] for p in items)
        x1 = max(p[2] + p[4] for p in items)
        y1 = max(p[3] + p[5] for p in items)
        out.append({'zone': name, 'x': zx * ZONE, 'y': zy * ZONE, 'placements': len(home),
                    'emprise': [x0, y0, x1, y1]})
    return out


def main() -> None:
    idx = source_index()
    region = np.load(CACHE / 'region.npy')
    cut = Cut(idx, region, (TOOLS / 'horsstyle.json').read_bytes())
    print(f'{int(cut.fg.sum())} painted pixels inside the wall')
    for step in (hand_cut, specials, game_sprites, wall, roads, water, passengers, figures, objects, specks):
        print(step.__name__)
        step(cut)
    left = int(cut.free().sum())
    if left:
        raise SystemExit(f'{left} pixels have no placement')
    np.save(CACHE / 'owner.npy', cut.owner)
    write_outputs(cut)


if __name__ == '__main__':
    main()
