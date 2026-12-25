import { describe, expect, test } from 'vitest';
import { BUILDINGS, FORESTS, type Placement } from '../src/game/defs';
import { worldX } from '../src/game/iso';
import { standX, standY } from '../src/game/sim';
import { stripsFor } from '../src/render/strips';
import { decodePng, spriteFile } from './helpers/png';

/** Every sprite that stands on the ground and can hide a villager. */
const standing: Placement[] = [
  ...Object.values(BUILDINGS)
    .filter((def) => !def.walkable)
    .flatMap((def) => def.variants),
  ...FORESTS,
];

describe('painter order of villagers and standing sprites', () => {
  test.each(standing.map((p) => [p.sprite, p] as const))('%s: whoever stands around it is drawn on the right side', (_name, placement) => {
    const rect = { x: 100, y: 120, w: placement.w, h: placement.h };
    const strips = stripsFor(rect, placement, decodePng(spriteFile(placement.sprite)).width);
    const x1 = rect.x + rect.w;
    const y1 = rect.y + rect.h;

    // The tiles around the footprint, corners included: where villagers stand and walk.
    const wrong: string[] = [];
    for (let ty = rect.y - 1; ty <= y1; ty++) {
      for (let tx = rect.x - 1; tx <= x1; tx++) {
        const inside = tx >= rect.x && tx < x1 && ty >= rect.y && ty < y1;
        if (inside) continue;
        const inFront = tx >= x1 || ty >= y1;
        // Standing spots of the seven kinds of villagers, plus the tile's centre (walking through).
        const spots: [number, number][] = [[0, 0]];
        for (let id = 0; id < 7; id++) spots.push([standX(id), standY(id)]);
        for (const [ox, oy] of spots) {
          const x = tx + 0.5 + ox;
          const y = ty + 0.5 + oy;
          const pixel = Math.round(worldX(x, y));
          const strip = strips.find((s) => pixel >= s.wx && pixel < s.wx + s.width);
          if (!strip) continue;
          // Villagers are painted after a strip of the same depth.
          const drawnInFront = x + y >= strip.depth;
          if (drawnInFront !== inFront) wrong.push(`tile ${tx - rect.x},${ty - rect.y} offset ${ox.toFixed(2)},${oy.toFixed(2)}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  test('strips tile the sprite exactly, without gap or overlap', () => {
    for (const placement of standing) {
      const width = decodePng(spriteFile(placement.sprite)).width;
      const strips = stripsFor({ x: 37, y: 91, w: placement.w, h: placement.h }, placement, width);
      let next = 0;
      for (const strip of strips) {
        expect(strip.sx).toBe(next);
        expect(Number.isInteger(strip.wx) && Number.isInteger(strip.width) && strip.width > 0).toBe(true);
        next += strip.width;
      }
      expect(next).toBe(width);
    }
  });
});
