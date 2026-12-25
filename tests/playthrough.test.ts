import { describe, expect, test } from 'vitest';
import { population } from '../src/game/game';
import { deserialize, newGame, serialize } from '../src/game/save';
import { realShapes } from './helpers/png';
import { playWithBot } from './helpers/play';
import { run } from './helpers/world';

describe('a whole game on a generated map', () => {
  test.each([1, 2, 3, 4, 5, 6])('a sensible player builds the church without anyone starving (seed %i)', (seed) => {
    const game = newGame(seed, realShapes());
    playWithBot(game, 20 * 60);
    expect(game.state.status).toBe('won');
    expect(game.state.deaths).toBe(0);
    // Long enough to be a game, short enough for one sitting.
    expect(game.state.wonAt).toBeGreaterThan(6 * 60);
    expect(game.state.wonAt).toBeLessThan(15 * 60);
  });

  test('a village left to itself eats its stores and dies out', () => {
    const game = newGame(1, realShapes());
    run(game, 12 * 60);
    expect(population(game.state)).toBe(0);
    expect(game.state.status).toBe('lost');
  });

  test('the same seed gives the same map and the same game', () => {
    const a = newGame(42, realShapes());
    const b = newGame(42, realShapes());
    expect(serialize(a.state)).toBe(serialize(b.state));
    playWithBot(a, 240);
    playWithBot(b, 240);
    expect(serialize(a.state)).toBe(serialize(b.state));
    expect(serialize(newGame(43, realShapes()).state)).not.toBe(serialize(newGame(42, realShapes()).state));
  });

  test('a saved game resumes exactly where it stopped', () => {
    const original = newGame(7, realShapes());
    playWithBot(original, 200);
    const resumed = deserialize(serialize(original.state), realShapes())!;
    expect(resumed).not.toBeNull();
    playWithBot(original, 200);
    playWithBot(resumed, 200);
    expect(serialize(resumed.state)).toBe(serialize(original.state));
  });

  test('what is not a save is refused', () => {
    expect(deserialize('', realShapes())).toBeNull();
    expect(deserialize('{"version":0}', realShapes())).toBeNull();
    expect(deserialize('not json', realShapes())).toBeNull();
  });
});

describe('the generated map', () => {
  test.each([1, 2, 3, 4, 5, 6])('offers wood near the mairie and a countryside around (seed %i)', (seed) => {
    const game = newGame(seed, realShapes());
    const { state, grid } = game;
    const mairie = state.buildings[0]!;
    expect(mairie.kind).toBe('mairie');
    const near = state.forests.filter((f) => Math.hypot(f.x - mairie.x, f.y - mairie.y) < 30);
    expect(near.length).toBeGreaterThanOrEqual(3);
    expect(state.forests.length).toBeGreaterThan(40);
    expect(state.scenery.length).toBeGreaterThan(30);
    // Open ground to build on all around the mairie.
    let free = 0;
    for (let dy = -14; dy <= 14; dy++) for (let dx = -14; dx <= 14; dx++) if (grid.isBuildable(mairie.x + dx, mairie.y + dy)) free++;
    expect(free).toBeGreaterThan(29 * 29 * 0.75);
    // Every forest can be walked to from the mairie.
    const door = grid.ring({ x: mairie.x, y: mairie.y, w: 3, h: 2 })[0]!;
    for (const f of state.forests) {
      const ring = grid.ring({ x: f.x, y: f.y, w: 6, h: 6 });
      expect(game.paths.find(door % grid.n, Math.floor(door / grid.n), ring)).not.toBeNull();
    }
  });
});
