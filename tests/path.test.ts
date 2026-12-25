import { describe, expect, test } from 'vitest';
import { GRID_N } from '../src/game/constants';
import { addBuilt, mairieOf, meadow } from './helpers/world';

const at = (x: number, y: number): number => y * GRID_N + x;

describe('pathfinding', () => {
  test('walks straight across open ground', () => {
    const game = meadow();
    const path = game.paths.find(150, 150, [at(160, 150)])!;
    expect(path).toHaveLength(10);
    expect(path[path.length - 1]).toBe(at(160, 150));
  });

  test('answers an empty path when already on a goal', () => {
    const game = meadow();
    expect(game.paths.find(150, 150, [at(150, 150)])).toEqual([]);
  });

  test('goes around a building and never through it', () => {
    const game = meadow();
    const church = addBuilt(game, 'eglise', 155, 148);
    const path = game.paths.find(150, 150, [at(165, 150)])!;
    expect(path.some((tile) => Math.floor(tile / GRID_N) !== 150)).toBe(true);
    for (const tile of path) {
      const x = tile % GRID_N;
      const y = Math.floor(tile / GRID_N);
      expect(x >= church.x && x < church.x + 6 && y >= church.y && y < church.y + 3).toBe(false);
      expect(game.grid.isWalkable(x, y)).toBe(true);
    }
  });

  test('never squeezes diagonally between two blocked corners', () => {
    const game = meadow();
    addBuilt(game, 'chaumiere', 160, 150, 7); // 2x2 at (160..161, 150..151)
    addBuilt(game, 'chaumiere', 162, 152, 7); // touching corner to corner
    const path = game.paths.find(161, 153, [at(163, 150)])!;
    let x = 161;
    let y = 153;
    for (const tile of path) {
      const nx = tile % GRID_N;
      const ny = Math.floor(tile / GRID_N);
      if (nx !== x && ny !== y) {
        expect(game.grid.isWalkable(nx, y)).toBe(true);
        expect(game.grid.isWalkable(x, ny)).toBe(true);
      }
      x = nx;
      y = ny;
    }
  });

  test('answers null when the goal is walled in', () => {
    const game = meadow();
    const m = mairieOf(game);
    // A ring of cottages around one free tile.
    const cx = m.x + 20;
    const cy = m.y + 20;
    for (const [dx, dy] of [[-2, -2], [0, -2], [2, -2], [-2, 0], [2, 0], [-2, 2], [0, 2], [2, 2]] as const) {
      addBuilt(game, 'chaumiere', cx + dx - 1, cy + dy - 1, 7);
    }
    expect(game.grid.isWalkable(cx, cy)).toBe(true);
    expect(game.paths.find(m.x - 3, m.y, [at(cx, cy)])).toBeNull();
  });
});
