import { existsSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { BUILDINGS, FORESTS, objectSpriteKeys } from '../src/game/defs';
import { SCENERY, computeShape, scenerySpriteKeys } from '../src/game/scenery';
import { decodePng, realShapes, spriteFile } from './helpers/png';

describe('sprites', () => {
  test('every sprite the game names exists in assets/sprites', () => {
    const missing = [...objectSpriteKeys(), ...scenerySpriteKeys()].filter((key) => !existsSync(spriteFile(key)));
    expect(missing).toEqual([]);
  });

  test('every building variant anchors its footprint inside its own picture', () => {
    for (const def of Object.values(BUILDINGS)) {
      for (const v of def.variants) {
        const image = decodePng(spriteFile(v.sprite));
        expect(v.ax, v.sprite).toBeGreaterThanOrEqual(0);
        expect(v.ax, v.sprite).toBeLessThanOrEqual(image.width);
        expect(v.ay, v.sprite).toBeLessThanOrEqual(image.height);
        // The footprint is about as wide as the building's base: neither a sliver nor a field around it.
        expect((v.w + v.h) * 4, v.sprite).toBeGreaterThan(image.width * 0.6);
        expect((v.w + v.h) * 4, v.sprite).toBeLessThan(image.width * 1.3);
        for (const frame of [...(v.workFrames ?? []), ...(v.siteFrames ?? [])]) {
          const other = decodePng(spriteFile(frame));
          expect([other.width, other.height], frame).toEqual([image.width, image.height]);
        }
      }
    }
  });

  test('the five stages of a forest share one canvas', () => {
    for (const def of FORESTS) {
      const sizes = def.stages.map((key) => decodePng(spriteFile(key))).map((p) => `${p.width}x${p.height}`);
      expect(new Set(sizes).size, def.sprite).toBe(1);
      expect(def.stages).toHaveLength(5);
    }
  });

  test('animated scenery keeps the size of its still frame', () => {
    for (const def of SCENERY) {
      if (!def.frames) continue;
      const still = decodePng(spriteFile(def.sprite));
      for (const frame of def.frames) {
        const other = decodePng(spriteFile(frame));
        expect([other.width, other.height], frame).toEqual([still.width, still.height]);
      }
    }
  });
});

describe('scenery footprints', () => {
  const blank = (width: number, height: number): { width: number; height: number; data: Uint8Array } => ({
    width,
    height,
    data: new Uint8Array(width * height * 4),
  });
  const paint = (image: { width: number; data: Uint8Array }, x: number, y: number): void => {
    image.data[(y * image.width + x) * 4 + 3] = 255;
  };

  test('one tile of pixels owns exactly the tile north of the anchor', () => {
    const image = blank(8, 4);
    for (const [y, from, to] of [[0, 3, 4], [1, 1, 6], [2, 1, 6], [3, 3, 4]] as const) for (let x = from; x <= to; x++) paint(image, x, y);
    const shape = computeShape(image);
    expect([shape.ax, shape.ay]).toEqual([4, 4]);
    expect(shape.tiles).toEqual([-1, -1]);
  });

  test('a full rectangle of pixels owns every tile it covers, and a stray pixel owns none', () => {
    const image = blank(40, 20);
    for (let y = 4; y < 20; y++) for (let x = 12; x < 28; x++) paint(image, x, y);
    paint(image, 0, 0);
    const shape = computeShape(image);
    const tiles = new Set<string>();
    for (let i = 0; i < shape.tiles.length; i += 2) tiles.add(`${shape.tiles[i]},${shape.tiles[i + 1]}`);
    expect(tiles.size).toBeGreaterThanOrEqual(16);
    // The lone pixel at the top-left corner is far from every owned tile.
    for (const key of tiles) {
      const [dx, dy] = key.split(',').map(Number) as [number, number];
      expect(Math.abs(dx - dy)).toBeLessThan(6);
    }
  });

  test('an empty picture owns nothing', () => {
    expect(computeShape(blank(10, 10)).tiles).toEqual([]);
  });

  test('every scenery sprite of the game stands on some ground', () => {
    const shapes = realShapes();
    for (const def of SCENERY) expect(shapes.get(def.sprite)!.tiles.length, def.sprite).toBeGreaterThan(0);
  });
});
