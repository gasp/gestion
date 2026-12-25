import { describe, expect, test } from 'vitest';
import { GRID_N, WORLD_H, WORLD_W } from '../src/game/constants';
import { Grid, VOID } from '../src/game/grid';
import { frontDepth, tileX, tileY, worldX, worldY } from '../src/game/iso';

describe('isometric lattice', () => {
  test('tile and world coordinates are inverse of each other', () => {
    for (const [x, y] of [[0, 0], [190, 190], [12.5, 300.25], [379, 1]] as const) {
      expect(tileX(worldX(x, y), worldY(x, y))).toBeCloseTo(x, 9);
      expect(tileY(worldX(x, y), worldY(x, y))).toBeCloseTo(y, 9);
    }
  });

  test('tile corners fall on whole art pixels, a tile being 8 px wide and 4 px tall', () => {
    expect(worldX(11, 10) - worldX(10, 10)).toBe(4);
    expect(worldY(11, 10) - worldY(10, 10)).toBe(2);
    expect(worldX(10, 11) - worldX(10, 10)).toBe(-4);
    expect(Number.isInteger(worldX(123, 45))).toBe(true);
    expect(Number.isInteger(worldY(123, 45))).toBe(true);
  });

  test('every pixel of the world belongs to a tile of the grid', () => {
    for (const [wx, wy] of [[0.5, 0.5], [WORLD_W - 0.5, 0.5], [0.5, WORLD_H - 0.5], [WORLD_W - 0.5, WORLD_H - 0.5]] as const) {
      const x = Math.floor(tileX(wx, wy));
      const y = Math.floor(tileY(wx, wy));
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(GRID_N);
      expect(y).toBeLessThan(GRID_N);
    }
  });

  test('the playable tiles are exactly those entirely inside the world rectangle', () => {
    const grid = new Grid();
    let inside = 0;
    for (let i = 0; i < grid.cells.length; i++) if ((grid.cells[i]! & VOID) === 0) inside++;
    // The world holds WORLD_W * WORLD_H / 16 tiles' worth of pixels; the border tiles are cut off.
    expect(inside).toBeGreaterThan((WORLD_W * WORLD_H) / 16 - 2 * (WORLD_W / 8 + WORLD_H / 4));
    expect(inside).toBeLessThanOrEqual((WORLD_W * WORLD_H) / 16);
    expect(grid.isWalkable(GRID_N / 2, GRID_N / 2)).toBe(true);
    expect(grid.isWalkable(0, 0)).toBe(false);
  });

  test('a point is in front of a footprint exactly when its depth exceeds the front edge', () => {
    // Footprint [10, 14] x [10, 13].
    const depthAt = (x: number, y: number): number => frontDepth(14, 13, x - y);
    const infront: [number, number][] = [[14.5, 11], [12, 13.5], [15, 9], [9.5, 13.5], [14.5, 13.5]];
    const behind: [number, number][] = [[12, 9.5], [9.5, 11], [13.5, 9], [9, 12.5]];
    for (const [x, y] of infront) expect(x + y).toBeGreaterThan(depthAt(x, y));
    for (const [x, y] of behind) expect(x + y).toBeLessThan(depthAt(x, y));
  });
});
