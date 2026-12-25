import { describe, expect, test } from 'vitest';
import { buildError, demolish, placeBuilding, placementError, refundOf, setSlots } from '../src/game/actions';
import { BUILDINGS } from '../src/game/defs';
import { housing } from '../src/game/game';
import { newVillager } from '../src/game/worldgen';
import type { Building } from '../src/game/types';
import { addBuilt, addForest, mairieOf, meadow, run } from './helpers/world';

describe('laying out buildings', () => {
  test('a site costs its wood, blocks its ground, and is refunded in full while unfinished', () => {
    const game = meadow();
    const m = mairieOf(game);
    const site = placeBuilding(game, 'ferme', 0, m.x + 8, m.y) as Building;
    expect(site.built).toBe(false);
    expect(game.state.stock.wood).toBe(30 - BUILDINGS.ferme.cost);
    expect(game.grid.isWalkable(m.x + 8, m.y)).toBe(false);
    expect(placementError(game, 'scierie', 0, m.x + 8, m.y)).toBe('ground');

    expect(demolish(game, site.id)).toBe(true);
    expect(game.state.stock.wood).toBe(30);
    expect(game.grid.isWalkable(m.x + 8, m.y)).toBe(true);
  });

  test('a finished building gives back half its cost', () => {
    const game = meadow();
    const farm = addBuilt(game, 'ferme', mairieOf(game).x + 8, mairieOf(game).y);
    expect(refundOf(farm)).toBe(BUILDINGS.ferme.cost / 2);
  });

  test('refuses what the village cannot afford, has not unlocked, or already owns', () => {
    const game = meadow();
    const m = mairieOf(game);
    expect(buildError(game.state, 'maison')).toBe('locked');
    expect(buildError(game.state, 'eglise')).toBe('locked');
    game.state.stock.wood = 3;
    expect(buildError(game.state, 'champ')).toBe('wood');
    expect(buildError(game.state, 'scierie')).toBeNull();

    while (game.state.villagers.length < 20) game.state.villagers.push(newVillager(game.state.nextId++, m.x - 2.5, m.y + 0.5));
    game.state.stock.wood = 1000;
    expect(buildError(game.state, 'maison')).toBeNull();
    expect(typeof placeBuilding(game, 'eglise', 0, m.x - 12, m.y)).toBe('object');
    expect(buildError(game.state, 'eglise')).toBe('unique');
  });

  test('nothing can be built on a forest, on a building, or outside the map', () => {
    const game = meadow();
    const m = mairieOf(game);
    addForest(game, m.x + 10, m.y + 10);
    expect(placementError(game, 'scierie', 0, m.x + 9, m.y + 9)).toBe('ground');
    expect(placementError(game, 'scierie', 0, m.x - 1, m.y)).toBe('ground');
    expect(placementError(game, 'scierie', 0, 0, 0)).toBe('ground');
    expect(placementError(game, 'scierie', 0, m.x + 20, m.y + 9)).toBeNull();
  });

  test('fields stay walkable; the mairie cannot be demolished', () => {
    const game = meadow();
    const m = mairieOf(game);
    const field = addBuilt(game, 'champ', m.x + 6, m.y + 6);
    expect(game.grid.isWalkable(field.x + 3, field.y + 3)).toBe(true);
    expect(game.grid.isBuildable(field.x + 3, field.y + 3)).toBe(false);
    expect(demolish(game, m.id)).toBe(false);
  });

  test('worker slots stay between zero and what the building offers', () => {
    const game = meadow();
    const saw = addBuilt(game, 'scierie', mairieOf(game).x + 8, mairieOf(game).y);
    setSlots(game, saw.id, 99);
    expect(saw.slots).toBe(BUILDINGS.scierie.slots);
    setSlots(game, saw.id, -4);
    expect(saw.slots).toBe(0);
  });

  test('beds only count once the house is built', () => {
    const game = meadow();
    const m = mairieOf(game);
    const site = placeBuilding(game, 'chaumiere', 0, m.x + 6, m.y) as Building;
    expect(housing(game.state)).toBe(BUILDINGS.mairie.capacity);
    run(game, 40);
    expect(site.built).toBe(true);
    expect(housing(game.state)).toBe(BUILDINGS.mairie.capacity + BUILDINGS.chaumiere.capacity);
  });
});
