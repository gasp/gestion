import { expect, test } from 'vitest';
import { demolish, placeBuilding, setSlots } from '../src/game/actions';
import { BALANCE } from '../src/game/balance';
import { GRID_N } from '../src/game/constants';
import { BUILDINGS, FORESTS, buildingRect } from '../src/game/defs';
import type { Game } from '../src/game/game';
import { random, randomInt } from '../src/game/rng';
import { deserialize, newGame, serialize } from '../src/game/save';
import type { BuildingKind } from '../src/game/types';
import { realShapes } from './helpers/png';
import { run } from './helpers/world';

const KINDS: BuildingKind[] = ['scierie', 'ferme', 'champ', 'chaumiere', 'maison', 'eglise'];

/** Everything that must hold between two ticks, whatever the player does. Answers what does not. */
function brokenInvariants(game: Game): string[] {
  const { state, grid } = game;
  const broken: string[] = [];
  const must = (ok: boolean, what: string): void => {
    if (!ok) broken.push(what);
  };
  must(Number.isInteger(state.stock.wood) && state.stock.wood >= 0, `wood stock is ${state.stock.wood}`);
  must(Number.isInteger(state.stock.food) && state.stock.food >= 0, `food stock is ${state.stock.food}`);

  must(new Set(state.villagers.map((v) => v.id)).size === state.villagers.length, 'two villagers share an id');
  for (const v of state.villagers) {
    must(Number.isFinite(v.x) && Number.isFinite(v.y), `villager ${v.id} is nowhere`);
    must(grid.isOpen(Math.floor(v.x), Math.floor(v.y)), `villager ${v.id} stands on a blocked tile or in a walled-in pocket`);
    must(v.carry >= 0, `villager ${v.id} carries ${v.carry}`);
    if (v.job.kind === 'none') continue;
    const target = v.job.target;
    const place = state.buildings.find((b) => b.id === target);
    must(place !== undefined, `villager ${v.id} works for a building that is gone`);
    must(place?.built === (v.job.kind === 'work'), `villager ${v.id} has the wrong kind of job for building ${target}`);
  }

  for (const f of state.forests) {
    must(f.wood >= 0 && f.wood <= FORESTS[f.variant]!.wood, `forest ${f.id} holds ${f.wood} wood`);
    must(f.choppers >= 0 && f.choppers <= BALANCE.maxChoppersPerForest, `forest ${f.id} has ${f.choppers} woodcutters`);
  }

  const owned = new Set<number>();
  for (const b of state.buildings) {
    const r = buildingRect(b);
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        must(!owned.has(y * GRID_N + x), `two buildings share tile ${x},${y}`);
        owned.add(y * GRID_N + x);
        must(!grid.isBuildable(x, y), `tile ${x},${y} of building ${b.id} is still buildable`);
      }
    }
    must(b.slots >= 0 && b.slots <= BUILDINGS[b.kind].slots, `building ${b.id} wants ${b.slots} workers`);
    must(b.growth >= 0 && b.growth <= 1, `field ${b.id} is grown to ${b.growth}`);
    if (b.harvester !== 0) must(state.villagers.find((v) => v.id === b.harvester)?.target === b.id, `field ${b.id} is reserved by nobody`);
  }
  return broken;
}

test.each([11, 12, 13, 14, 58])('a player clicking at random never corrupts the game (seed %i)', (seed) => {
  const game = newGame(seed, realShapes());
  const state = game.state;
  const dice = { rng: seed * 7919 };
  const mairie = state.buildings[0]!;

  for (let second = 0; second < 20 * 60 && state.status !== 'lost'; second++) {
    const roll = random(dice);
    if (roll < 0.3) {
      const kind = KINDS[randomInt(dice, KINDS.length)]!;
      const variant = randomInt(dice, BUILDINGS[kind].variants.length);
      placeBuilding(game, kind, variant, mairie.x + randomInt(dice, 70) - 35, mairie.y + randomInt(dice, 70) - 35);
    } else if (roll < 0.36 && state.buildings.length > 1) {
      demolish(game, state.buildings[randomInt(dice, state.buildings.length)]!.id);
    } else if (roll < 0.42) {
      setSlots(game, state.buildings[randomInt(dice, state.buildings.length)]!.id, randomInt(dice, 5));
    }
    // A generous patron, so that the random village lives long enough to exercise everything.
    if (second % 60 === 0) {
      state.stock.wood += 60;
      state.stock.food += 40;
    }
    run(game, 1);
    expect(brokenInvariants(game), `after ${second} s`).toEqual([]);
  }

  expect(state.time).toBeGreaterThan(60);
  expect(state.buildings.length).toBeGreaterThan(5);
  const reopened = deserialize(serialize(state), realShapes())!;
  expect(brokenInvariants(reopened)).toEqual([]);
  expect(serialize(reopened.state)).toBe(serialize(state));
});
