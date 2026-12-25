import { BALANCE } from './balance';
import { BUILDINGS, buildingRect } from './defs';
import { findBuilding, landChanged, population, type Game } from './game';
import type { Building, BuildingKind, GameState } from './types';

/** Why a building cannot be laid out, most fundamental reason first. */
export type PlacementError = 'over' | 'locked' | 'unique' | 'wood' | 'ground' | 'unreachable';

export function isUnlocked(state: GameState, kind: BuildingKind): boolean {
  return population(state) >= BUILDINGS[kind].minPop;
}

/** Reasons that do not depend on where the building goes. */
export function buildError(state: GameState, kind: BuildingKind): PlacementError | null {
  const def = BUILDINGS[kind];
  if (state.status === 'lost') return 'over';
  if (!isUnlocked(state, kind)) return 'locked';
  if (def.unique && state.buildings.some((b) => b.kind === kind)) return 'unique';
  if (state.stock.wood < def.cost) return 'wood';
  return null;
}

export function placementError(game: Game, kind: BuildingKind, variant: number, x: number, y: number): PlacementError | null {
  const error = buildError(game.state, kind);
  if (error) return error;
  const rect = buildingRect({ kind, variant, x, y });
  if (!game.grid.isRectBuildable(rect)) return 'ground';
  // Free ground that no walk leads to (a pocket behind scenery or houses): nobody could come and build.
  return game.grid.isReachable(rect) ? null : 'unreachable';
}

/** Lays out a construction site and pays for it. Returns the site, or why it was refused. */
export function placeBuilding(game: Game, kind: BuildingKind, variant: number, x: number, y: number): Building | PlacementError {
  const error = placementError(game, kind, variant, x, y);
  if (error) return error;
  const state = game.state;
  const def = BUILDINGS[kind];
  state.stock.wood -= def.cost;
  const site: Building = {
    id: state.nextId++,
    kind,
    variant,
    x,
    y,
    work: 0,
    built: false,
    slots: def.slots,
    growth: 0,
    harvest: 0,
    harvester: 0,
  };
  state.buildings.push(site);
  landChanged(game);
  return site;
}

/** Wood handed back by `demolish`: everything for a site still under construction, a share otherwise. */
export function refundOf(b: Building): number {
  const cost = BUILDINGS[b.kind].cost;
  return b.built ? Math.floor(cost * BALANCE.demolishRefund) : cost;
}

export function canDemolish(b: Building): boolean {
  return b.kind !== 'mairie';
}

export function demolish(game: Game, id: number): boolean {
  const state = game.state;
  const b = findBuilding(state, id);
  if (!b || !canDemolish(b) || state.status === 'lost') return false;
  state.stock.wood += refundOf(b);
  state.buildings.splice(state.buildings.indexOf(b), 1);
  landChanged(game);
  return true;
}

export function setSlots(game: Game, id: number, slots: number): void {
  const b = findBuilding(game.state, id);
  if (!b) return;
  b.slots = Math.max(0, Math.min(BUILDINGS[b.kind].slots, Math.round(slots)));
  game.jobsDirty = true;
}
