import { describe, expect, test } from 'vitest';
import { BUILDINGS, BUILD_MENU, siteFramesOf } from '../src/game/defs';
import { PALETTE, rgb } from '../src/render/palette';
import { allScaffoldStages } from '../src/render/scaffold';
import { decodePng, spriteFile } from './helpers/png';

const stages = allScaffoldStages((key) => decodePng(spriteFile(key)));
const timber = new Set([PALETTE.bark, PALETTE.soilDark, PALETTE.soil].map((hex) => rgb(hex).join(',')));

describe('construction stages', () => {
  test('every building the player lays out shows its construction, the church in more steps than a house', () => {
    for (const kind of BUILD_MENU) {
      const def = BUILDINGS[kind];
      if (def.walkable) continue;
      for (const v of def.variants) {
        const frames = siteFramesOf(kind, v);
        expect(frames.length, v.sprite).toBeGreaterThanOrEqual(2);
        // Drawn by hand (a file) or made from the sprite (filed by allScaffoldStages): never missing.
        for (const key of frames) expect(v.siteFrames?.includes(key) || stages.has(key), key).toBe(true);
      }
    }
    expect(BUILDINGS.eglise.siteStages).toBeGreaterThan(BUILDINGS.chaumiere.siteStages);
  });

  test.each([...stages.keys()])('%s: the sprite, cut lower, behind timber only', (key) => {
    const image = stages.get(key)!;
    const sprite = decodePng(spriteFile(key.split('#')[0]!));
    expect([image.width, image.height]).toEqual([sprite.width, sprite.height]);
    for (let i = 0; i < image.width * image.height; i++) {
      if (image.data[i * 4 + 3] === 0) continue;
      const colour = [...image.data.subarray(i * 4, i * 4 + 3)];
      const own = sprite.data[i * 4 + 3]! > 0 && colour.every((c, j) => c === sprite.data[i * 4 + j]);
      expect(own || timber.has(colour.join(',')), `${key} pixel ${i % image.width},${Math.floor(i / image.width)}`).toBe(true);
    }
  });

  test('each stage shows more of the building than the one before, and none shows it whole', () => {
    for (const def of Object.values(BUILDINGS)) {
      for (const v of def.variants) {
        if (v.siteFrames || def.siteStages === 0) continue;
        const sprite = decodePng(spriteFile(v.sprite));
        const shown = siteFramesOf(def.kind, v).map((key) => {
          const image = stages.get(key)!;
          let n = 0;
          for (let i = 0; i < image.width * image.height; i++) {
            const same = [0, 1, 2, 3].every((j) => image.data[i * 4 + j] === sprite.data[i * 4 + j]);
            if (sprite.data[i * 4 + 3]! > 0 && same) n++;
          }
          return n;
        });
        let opaque = 0;
        for (let i = 0; i < sprite.width * sprite.height; i++) if (sprite.data[i * 4 + 3]! > 0) opaque++;
        for (let i = 1; i < shown.length; i++) expect(shown[i], `${v.sprite} stage ${i}`).toBeGreaterThan(shown[i - 1]!);
        expect(shown.at(-1)!, v.sprite).toBeLessThan(opaque);
      }
    }
  });
});
