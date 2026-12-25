import { TICK } from '../../src/game/constants';
import { BUILDINGS, FORESTS } from '../../src/game/defs';
import type { Game } from '../../src/game/game';
import { newGame } from '../../src/game/save';
import { step } from '../../src/game/sim';
import type { Building, BuildingKind, Forest } from '../../src/game/types';

/** A game on an empty meadow: the mairie, the five founders, and nothing else. */
export function meadow(seed = 1): Game {
  const game = newGame(seed, new Map());
  game.state.forests.length = 0;
  game.grid.rebuild(game.state);
  return game;
}

export function mairieOf(game: Game): Building {
  return game.state.buildings.find((b) => b.kind === 'mairie')!;
}

/** Drops a finished building on the map, free of charge. */
export function addBuilt(game: Game, kind: BuildingKind, x: number, y: number, variant = 0): Building {
  const state = game.state;
  const b: Building = {
    id: state.nextId++,
    kind,
    variant,
    x,
    y,
    work: BUILDINGS[kind].buildWork,
    built: true,
    slots: BUILDINGS[kind].slots,
    growth: 0,
    harvest: 0,
    harvester: 0,
  };
  state.buildings.push(b);
  game.grid.rebuild(state);
  game.jobsDirty = true;
  return b;
}

export function addForest(game: Game, x: number, y: number, variant = 0): Forest {
  const state = game.state;
  const f: Forest = { id: state.nextId++, variant, x, y, wood: FORESTS[variant]!.wood, regrow: 0, choppers: 0, resting: false, skipUntil: 0 };
  state.forests.push(f);
  game.grid.rebuild(state);
  return f;
}

export function run(game: Game, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / TICK); i++) step(game);
}
