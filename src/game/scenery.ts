import { TILE_HH, TILE_HW } from './constants';

/**
 * Scenery is the countryside the player settles in: neighbouring hamlets, fields, a lake, a mountain.
 * It is painted flat on the ground and owns every tile one of its opaque pixels touches, so nothing
 * can be built there and (unless `walkable`) nobody walks there. That rule is what lets a tall sprite
 * be drawn before the villagers without ever hiding one.
 */
export type SceneryGroup = 'bourg' | 'landmark' | 'hameau' | 'champ' | 'detail';

export interface SceneryDef {
  sprite: string;
  group: SceneryGroup;
  /** Flat crops: villagers cross them. */
  walkable?: boolean;
  /** Looping animation; the tile mask always comes from `sprite`. */
  frames?: string[];
  fps?: number;
}

const blocking = 'elementdecord/bloquant/';
const flat = 'elementdecord/nonbloquant/';
const numbered = (prefix: string, from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`);

export const SCENERY: SceneryDef[] = [
  { sprite: 'ville/est/ville', group: 'bourg' },
  { sprite: 'ville/saintdenisdauthou/ville', group: 'bourg' },
  { sprite: 'ville/montligeon/ville', group: 'bourg' },
  { sprite: 'ville/motte/ville', group: 'bourg', frames: numbered('ville/motte/ville-', 1, 7), fps: 5 },

  { sprite: `${blocking}montagne`, group: 'landmark' },
  { sprite: `${blocking}Sprite-0133`, group: 'landmark' },
  { sprite: `${blocking}Lisieux- eglise saint jacque`, group: 'landmark' },
  { sprite: `${blocking}eglise brevedent`, group: 'landmark' },
  { sprite: `${flat}Panneaux solaires`, group: 'landmark' },
  { sprite: `${flat}cinema`, group: 'landmark' },
  { sprite: 'universite/idle', group: 'landmark' },
  { sprite: 'marche/idle', group: 'landmark' },
  { sprite: 'elementdecord/Dessous/eolienne', group: 'landmark', frames: numbered('elementdecord/Dessous/eolienne-', 0, 7), fps: 6 },

  { sprite: `${flat}ameau`, group: 'hameau' },
  { sprite: `${blocking}Abord rémalard-2`, group: 'hameau' },
  { sprite: `${blocking}Abord rémalard-3`, group: 'hameau' },
  { sprite: `${blocking}deuxmaison`, group: 'hameau' },
  { sprite: `${blocking}fermepomme`, group: 'hameau' },
  { sprite: `${blocking}maison de la serre`, group: 'hameau' },
  { sprite: `${blocking}poulailler`, group: 'hameau' },
  { sprite: `${blocking}moulin`, group: 'hameau' },
  { sprite: `${blocking}citerne`, group: 'hameau' },
  { sprite: `${flat}Sprite-0120`, group: 'hameau' },
  { sprite: `${flat}CIMETIERE`, group: 'hameau' },
  { sprite: `${flat}CHAMP VACHE`, group: 'hameau' },

  { sprite: `${flat}champ`, group: 'champ', walkable: true },
  ...numbered(`${flat}champ`, 2, 19).map((sprite): SceneryDef => ({ sprite, group: 'champ', walkable: true })),
  { sprite: `${flat}CHAMP BLE 2`, group: 'champ', walkable: true },
  { sprite: `${flat}herbebotte`, group: 'champ', walkable: true },

  { sprite: `${flat}buisson1`, group: 'detail' },
  { sprite: `${flat}buisson2`, group: 'detail' },
  { sprite: `${flat}buisson3`, group: 'detail' },
];

export const SCENERY_BY_SPRITE: ReadonlyMap<string, SceneryDef> = new Map(SCENERY.map((d) => [d.sprite, d]));

export function scenerySpriteKeys(): string[] {
  return SCENERY.flatMap((d) => [d.sprite, ...(d.frames ?? [])]);
}

/** Ground footprint of a scenery sprite, measured on its pixels. */
export interface SceneryShape {
  /** Position, in the PNG, of the anchor: bottom centre of the opaque area. */
  ax: number;
  ay: number;
  /** Tiles owned, as (dx, dy) pairs relative to the tile whose north corner carries the anchor. */
  tiles: number[];
}

export type SceneryShapes = ReadonlyMap<string, SceneryShape>;

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row by row. */
  data: ArrayLike<number>;
}

/** A tile belongs to the sprite as soon as this many of its 16 pixels are opaque. */
const MIN_PIXELS_PER_TILE = 2;

export function computeShape(image: Pixels): SceneryShape {
  const { width, height, data } = image;
  let minX = width;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3]! === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return { ax: 0, ay: 0, tiles: [] };

  const ax = Math.round((minX + maxX + 1) / 2);
  const ay = maxY + 1;
  const counts = new Map<number, number>();
  for (let y = 0; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (data[(y * width + x) * 4 + 3]! === 0) continue;
      const u = (x + 0.5 - ax) / TILE_HW;
      const v = (y + 0.5 - ay) / TILE_HH;
      const dx = Math.floor((u + v) / 2);
      const dy = Math.floor((v - u) / 2);
      const key = (dx + 2048) * 4096 + (dy + 2048);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const tiles: number[] = [];
  for (const [key, count] of counts) {
    if (count < MIN_PIXELS_PER_TILE) continue;
    tiles.push(Math.floor(key / 4096) - 2048, (key % 4096) - 2048);
  }
  return { ax, ay, tiles };
}

export function computeShapes(read: (sprite: string) => Pixels | undefined): Map<string, SceneryShape> {
  const shapes = new Map<string, SceneryShape>();
  for (const def of SCENERY) {
    const pixels = read(def.sprite);
    if (pixels) shapes.set(def.sprite, computeShape(pixels));
  }
  return shapes;
}
