import { describe, expect, test } from 'vitest';
import { demolish, placeBuilding, setSlots } from '../src/game/actions';
import { BALANCE } from '../src/game/balance';
import { BUILDINGS, FORESTS, forestStage } from '../src/game/defs';
import { idleCount, population, workersOf } from '../src/game/game';
import type { Building } from '../src/game/types';
import { addBuilt, addForest, mairieOf, meadow, run } from './helpers/world';

describe('woodcutting', () => {
  test('woodcutters thin the forest in range and bring the wood home', () => {
    const game = meadow();
    const m = mairieOf(game);
    const saw = addBuilt(game, 'scierie', m.x + 6, m.y - 1);
    const forest = addForest(game, m.x + 16, m.y - 2);
    run(game, 60);
    expect(workersOf(game.state, saw.id)).toBe(3);
    expect(game.state.stock.wood).toBeGreaterThan(BALANCE.startWood + 10);
    expect(forest.wood).toBeLessThan(FORESTS[0]!.wood);
    expect(game.state.totals.woodCut).toBe(game.state.stock.wood - BALANCE.startWood);
  });

  test('a forest out of range is left alone', () => {
    const game = meadow();
    const m = mairieOf(game);
    addBuilt(game, 'scierie', m.x + 6, m.y - 1);
    const far = addForest(game, m.x + 6 + BUILDINGS.scierie.radius + 12, m.y - 2);
    run(game, 60);
    expect(far.wood).toBe(FORESTS[0]!.wood);
    expect(game.state.stock.wood).toBe(BALANCE.startWood);
  });

  test('a clear-cut forest rests until half of it has grown back', () => {
    const game = meadow();
    const m = mairieOf(game);
    addBuilt(game, 'scierie', m.x + 6, m.y - 1);
    const forest = addForest(game, m.x + 16, m.y - 2, 2);
    const max = FORESTS[2]!.wood;
    let cut = 0;
    while (!forest.resting && cut++ < 400) run(game, 1);
    expect(forest.resting).toBe(true);
    expect(forestStage(forest)).toBe(4);

    // While it rests nobody touches it; it comes back into play at half its wood.
    let previous = forest.wood;
    for (let second = 0; forest.resting && second < 600; second++) {
      run(game, 1);
      expect(forest.wood).toBeGreaterThanOrEqual(previous);
      previous = forest.wood;
    }
    expect(forest.resting).toBe(false);
    expect(forest.wood).toBeGreaterThanOrEqual(max * BALANCE.forestRestUntil - BALANCE.chopLoad);
  });
});

describe('farming', () => {
  test('a field ripens, a farmer reaps it, and the cycle starts again', () => {
    const game = meadow();
    const m = mairieOf(game);
    const farm = addBuilt(game, 'ferme', m.x + 6, m.y - 6);
    const field = addBuilt(game, 'champ', m.x + 12, m.y - 6);
    game.state.stock.food = 1000;

    run(game, BALANCE.fieldGrowTime - 5);
    expect(field.growth).toBeGreaterThan(0.9);
    expect(game.state.totals.foodReaped).toBe(0);

    run(game, 40);
    expect(game.state.totals.foodReaped).toBe(BALANCE.fieldYield);
    expect(field.growth).toBeLessThan(0.5);
    expect(field.harvester).toBe(0);
    expect(workersOf(game.state, farm.id)).toBe(2);
  });

  test('a ripe field with no farm in range just waits', () => {
    const game = meadow();
    const m = mairieOf(game);
    addBuilt(game, 'ferme', m.x + 6, m.y - 6);
    const field = addBuilt(game, 'champ', m.x + 6 + BUILDINGS.ferme.radius + 10, m.y - 6);
    game.state.stock.food = 1000;
    run(game, BALANCE.fieldGrowTime + 60);
    expect(field.growth).toBe(1);
    expect(game.state.totals.foodReaped).toBe(0);
  });
});

describe('work and people', () => {
  test('sites take at most half of the village; the rest keeps the workplaces running', () => {
    const game = meadow();
    const m = mairieOf(game);
    const saw = addBuilt(game, 'scierie', m.x + 6, m.y - 1);
    addForest(game, m.x + 16, m.y - 2);
    game.state.stock.wood = 500;
    for (let i = 0; i < 4; i++) placeBuilding(game, 'chaumiere', 7, m.x - 6 - i * 4, m.y + 4);
    run(game, 2);
    const builders = game.state.villagers.filter((v) => v.job.kind === 'build').length;
    expect(builders).toBe(Math.floor(BALANCE.startVillagers * BALANCE.buildersShare));
    expect(workersOf(game.state, saw.id)).toBe(BALANCE.startVillagers - builders);
  });

  test('lowering the slots of a workplace frees its workers', () => {
    const game = meadow();
    const m = mairieOf(game);
    const saw = addBuilt(game, 'scierie', m.x + 6, m.y - 1);
    addForest(game, m.x + 16, m.y - 2);
    run(game, 2);
    expect(idleCount(game.state)).toBe(2);
    setSlots(game, saw.id, 1);
    run(game, 2);
    expect(workersOf(game.state, saw.id)).toBe(1);
    expect(idleCount(game.state)).toBe(4);
  });

  test('demolishing a workplace mid-task loses neither the workers nor what they carried', () => {
    const game = meadow();
    const m = mairieOf(game);
    const saw = addBuilt(game, 'scierie', m.x + 6, m.y - 1);
    const forest = addForest(game, m.x + 16, m.y - 2);
    let guard = 0;
    while (!game.state.villagers.some((v) => v.carry > 0) && guard++ < 600) run(game, 0.05);
    const carried = game.state.villagers.reduce((sum, v) => sum + v.carry, 0);
    expect(carried).toBeGreaterThan(0);
    const before = game.state.stock.wood;
    demolish(game, saw.id);
    run(game, 2);
    expect(game.state.stock.wood).toBe(before + carried);
    expect(idleCount(game.state)).toBe(BALANCE.startVillagers);
    expect(forest.choppers).toBe(0);
  });

  test('newcomers need a free bed and a stocked granary', () => {
    const game = meadow();
    const m = mairieOf(game);
    game.state.stock.food = 1000;
    run(game, BALANCE.arrivalInterval * 3);
    expect(population(game.state)).toBe(BALANCE.startVillagers);

    addBuilt(game, 'chaumiere', m.x + 6, m.y);
    game.state.stock.food = 5;
    run(game, BALANCE.arrivalInterval * 2);
    expect(population(game.state)).toBe(BALANCE.startVillagers);

    game.state.stock.food = 1000;
    run(game, BALANCE.arrivalInterval * 4);
    expect(population(game.state)).toBe(BALANCE.startVillagers + BUILDINGS.chaumiere.capacity);
  });

  test('empty granaries starve the village, one villager at a time, until it is lost', () => {
    const game = meadow();
    game.state.stock.food = 0;
    run(game, BALANCE.eatInterval / BALANCE.startVillagers + BALANCE.starveDelay + 2);
    expect(population(game.state)).toBe(BALANCE.startVillagers - 1);
    expect(game.events.some((e) => e.type === 'famine')).toBe(true);
    expect(game.state.status).toBe('playing');
    run(game, 600);
    expect(population(game.state)).toBe(0);
    expect(game.state.status).toBe('lost');
    const time = game.state.time;
    run(game, 5);
    expect(game.state.time).toBe(time);
  });

  test('a villager caught under a new building steps aside', () => {
    const game = meadow();
    const v = game.state.villagers[0]!;
    const site = placeBuilding(game, 'chaumiere', 7, Math.floor(v.x), Math.floor(v.y)) as Building;
    expect(site.built).toBe(false);
    run(game, 0.1);
    for (const w of game.state.villagers) expect(game.grid.isWalkable(Math.floor(w.x), Math.floor(w.y))).toBe(true);
  });

  test('finishing the church wins the game once, and the village lives on', () => {
    const game = meadow();
    const m = mairieOf(game);
    const church = addBuilt(game, 'eglise', m.x - 12, m.y);
    church.built = false;
    church.work = BUILDINGS.eglise.buildWork - 1;
    game.jobsDirty = true;
    run(game, 30);
    expect(church.built).toBe(true);
    expect(game.state.status).toBe('won');
    expect(game.events.filter((e) => e.type === 'won')).toHaveLength(1);
    const time = game.state.time;
    run(game, 5);
    expect(game.state.time).toBeGreaterThan(time);
  });
});

describe('objectives', () => {
  test('they are met in order, and a later milestone keeps the earlier ones met', async () => {
    const { objectives } = await import('../src/game/objectives');
    const game = meadow();
    const m = mairieOf(game);
    expect(objectives(game.state).map((o) => o.done)).toEqual([false, false, false, false, false]);
    const saw = addBuilt(game, 'scierie', m.x + 6, m.y - 1);
    expect(objectives(game.state).map((o) => o.done)).toEqual([true, false, false, false, false]);
    addBuilt(game, 'ferme', m.x + 6, m.y + 8);
    addBuilt(game, 'champ', m.x + 12, m.y + 8);
    demolish(game, saw.id);
    expect(objectives(game.state).map((o) => o.done)).toEqual([true, true, false, false, false]);
    game.state.status = 'won';
    expect(objectives(game.state).every((o) => o.done)).toBe(true);
  });
});
