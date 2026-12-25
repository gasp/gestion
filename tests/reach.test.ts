import { describe, expect, test } from 'vitest';
import { placeBuilding, placementError } from '../src/game/actions';
import { BALANCE } from '../src/game/balance';
import { BUILDINGS } from '../src/game/defs';
import { population, workersOf } from '../src/game/game';
import { newGame } from '../src/game/save';
import { buildingIssue } from '../src/game/status';
import type { Building } from '../src/game/types';
import { realShapes } from './helpers/png';
import { playWithBot } from './helpers/play';
import { addBuilt, addForest, mairieOf, meadow, run } from './helpers/world';

/** Eight 2x2 cottages around the free tile (cx, cy): a pocket no walk leads to. */
function wallIn(game: ReturnType<typeof meadow>, cx: number, cy: number): void {
  for (const [dx, dy] of [[-2, -2], [0, -2], [2, -2], [-2, 0], [2, 0], [-2, 2], [0, 2], [2, 2]] as const) {
    addBuilt(game, 'chaumiere', cx + dx - 1, cy + dy - 1, 7);
  }
}

describe('ground no walk leads to', () => {
  test('nothing can be laid out in a walled-in courtyard', () => {
    const game = meadow();
    const m = mairieOf(game);
    game.state.stock.wood = 100;
    // A 4x4 courtyard closed by twelve cottages.
    const cx = m.x + 20;
    const cy = m.y + 20;
    for (let x = cx - 2; x <= cx + 4; x += 2) {
      addBuilt(game, 'chaumiere', x, cy - 2, 7);
      addBuilt(game, 'chaumiere', x, cy + 4, 7);
    }
    for (let y = cy; y <= cy + 2; y += 2) {
      addBuilt(game, 'chaumiere', cx - 2, y, 7);
      addBuilt(game, 'chaumiere', cx + 4, y, 7);
    }
    expect(game.grid.isWalkable(cx + 1, cy + 1)).toBe(true);
    expect(game.grid.isOpen(cx + 1, cy + 1)).toBe(false);
    expect(placementError(game, 'chaumiere', 7, cx + 1, cy + 1)).toBe('unreachable');
    expect(placementError(game, 'chaumiere', 7, cx + 20, cy + 20)).toBeNull();
  });

  test('a villager walled in by new houses is brought back to the open country', () => {
    const game = meadow();
    const m = mairieOf(game);
    const v = game.state.villagers[0]!;
    v.x = m.x + 20.5;
    v.y = m.y + 20.5;
    wallIn(game, m.x + 20, m.y + 20);
    run(game, 0.1);
    for (const w of game.state.villagers) expect(game.grid.isOpen(Math.floor(w.x), Math.floor(w.y))).toBe(true);
  });

  test('a building sealed off afterwards says so, and stops asking for workers', () => {
    const game = meadow();
    const m = mairieOf(game);
    // A sawmill in a courtyard, then the courtyard's only gap is closed.
    const saw = addBuilt(game, 'scierie', m.x + 20, m.y + 20);
    addForest(game, m.x + 20, m.y + 30);
    run(game, 3);
    expect(workersOf(game.state, saw.id)).toBe(3);
    expect(buildingIssue(game, saw)).toBeNull();
    // Fields are walkable, so the wall is made of houses all around the sawmill's ring.
    for (let x = saw.x - 3; x < saw.x + 9; x += 2) {
      addBuilt(game, 'chaumiere', x, saw.y - 3, 7);
      addBuilt(game, 'chaumiere', x, saw.y + 4, 7);
    }
    for (let y = saw.y - 1; y < saw.y + 4; y += 2) {
      addBuilt(game, 'chaumiere', saw.x - 3, y, 7);
      addBuilt(game, 'chaumiere', saw.x + 7, y, 7);
    }
    run(game, 3);
    expect(game.grid.isReachable({ x: saw.x, y: saw.y, w: 6, h: 3 })).toBe(false);
    expect(buildingIssue(game, saw)?.urgent).toBe(true);
    expect(workersOf(game.state, saw.id)).toBe(0);
    for (const w of game.state.villagers) expect(game.grid.isOpen(Math.floor(w.x), Math.floor(w.y))).toBe(true);
  });

  test('newcomers still arrive when houses crowd the mairie on every side', () => {
    const game = meadow();
    const m = mairieOf(game);
    game.state.stock.food = 1000;
    for (let x = m.x - 2; x < m.x + 5; x += 2) {
      addBuilt(game, 'chaumiere', x, m.y - 2, 7);
      addBuilt(game, 'chaumiere', x, m.y + 2, 7);
    }
    addBuilt(game, 'chaumiere', m.x - 2, m.y, 7);
    addBuilt(game, 'chaumiere', m.x + 3, m.y, 7);
    expect(game.grid.isReachable({ x: m.x, y: m.y, w: 3, h: 2 })).toBe(false);
    run(game, BALANCE.arrivalInterval * 3);
    expect(population(game.state)).toBeGreaterThan(BALANCE.startVillagers);
    for (const w of game.state.villagers) expect(game.grid.isOpen(Math.floor(w.x), Math.floor(w.y))).toBe(true);
  });

  test.each([3, 4])('walling in a corner of the mairie does not stall the village (seed %i)', (seed) => {
    const game = newGame(seed, realShapes());
    const m = game.state.buildings[0]!;
    game.state.stock.wood += 3 * BUILDINGS.chaumiere.cost;
    // Three cottages that seal the two tiles east of the mairie, founders standing there included.
    for (const [dx, dy] of [[4, 0], [3, -2], [3, 2]] as const) {
      expect(typeof placeBuilding(game, 'chaumiere', 7, m.x + dx, m.y + dy)).toBe('object');
    }
    playWithBot(game, 20 * 60);
    expect(game.state.status).toBe('won');
    expect(game.state.wonAt).toBeLessThan(15 * 60);
  });

  test('a path planned before a house is laid across it is planned again', () => {
    const game = meadow();
    const m = mairieOf(game);
    const saw = addBuilt(game, 'scierie', m.x + 6, m.y - 1);
    addForest(game, m.x + 24, m.y - 2);
    run(game, 4);
    // Woodcutters are on their way east: drop houses right across their road.
    game.state.stock.wood = 1000;
    const laid: Building[] = [];
    for (let i = 0; i < 6; i++) {
      const site = placeBuilding(game, 'chaumiere', 7, m.x + 17, m.y - 8 + i * 2);
      if (typeof site === 'object') laid.push(site);
    }
    expect(laid.length).toBeGreaterThan(3);
    for (let tick = 0; tick < 600; tick++) {
      run(game, 0.05);
      for (const w of game.state.villagers) expect(game.grid.isOpen(Math.floor(w.x), Math.floor(w.y))).toBe(true);
    }
    expect(workersOf(game.state, saw.id)).toBeGreaterThan(0);
    expect(game.state.totals.woodCut).toBeGreaterThan(0);
  });
});
