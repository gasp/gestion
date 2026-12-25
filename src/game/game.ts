import { BALANCE } from './balance';
import { BUILDINGS, buildingRect, forestRect, rectCenterX, rectCenterY } from './defs';
import { Grid } from './grid';
import { PathFinder } from './path';
import type { SceneryShapes } from './scenery';
import type { Building, BuildingKind, Forest, GameEvent, GameState } from './types';

/** A running game: the saved state plus everything derived from it. */
export interface Game {
  state: GameState;
  grid: Grid;
  paths: PathFinder;
  shapes: SceneryShapes;
  /** What happened since the interface last looked; the interface empties it. */
  events: GameEvent[];
  /** Raised whenever buildings or the population change, so jobs are dealt again on the next step. */
  jobsDirty: boolean;
  jobsTimer: number;
}

export function openGame(state: GameState, shapes: SceneryShapes): Game {
  const grid = new Grid();
  grid.setScenery(state, shapes);
  grid.rebuild(state);
  return { state, grid, paths: new PathFinder(grid), shapes, events: [], jobsDirty: true, jobsTimer: 0 };
}

/**
 * To call whenever a building is laid out or removed: occupancy and regions are rebuilt, every route
 * planned on the old map is forgotten (it could now cut the corner of a wall), and jobs are dealt again.
 */
export function landChanged(game: Game): void {
  game.grid.rebuild(game.state);
  for (const v of game.state.villagers) {
    v.path = [];
    v.pathI = 0;
  }
  game.jobsDirty = true;
}

export function findBuilding(state: GameState, id: number): Building | undefined {
  return state.buildings.find((b) => b.id === id);
}

export function findForest(state: GameState, id: number): Forest | undefined {
  return state.forests.find((f) => f.id === id);
}

export function population(state: GameState): number {
  return state.villagers.length;
}

export function housing(state: GameState): number {
  let beds = 0;
  for (const b of state.buildings) if (b.built) beds += BUILDINGS[b.kind].capacity;
  return beds;
}

/** Food that must be in stock before one more villager settles. */
export function foodToWelcome(state: GameState): number {
  return (state.villagers.length + 1) * BALANCE.arrivalFoodPerHead;
}

/** What keeps newcomers away, or null when the next one is on the way. */
export function arrivalBlock(state: GameState): 'beds' | 'famine' | 'food' | null {
  if (state.villagers.length >= housing(state)) return 'beds';
  if (state.famine > 0) return 'famine';
  if (state.stock.food < foodToWelcome(state)) return 'food';
  return null;
}

export function countBuilt(state: GameState, kind: BuildingKind): number {
  let n = 0;
  for (const b of state.buildings) if (b.built && b.kind === kind) n++;
  return n;
}

export function workersOf(state: GameState, buildingId: number): number {
  let n = 0;
  for (const v of state.villagers) if (v.job.kind !== 'none' && v.job.target === buildingId) n++;
  return n;
}

export function idleCount(state: GameState): number {
  let n = 0;
  for (const v of state.villagers) if (v.job.kind === 'none') n++;
  return n;
}

/** Distance between the centres of two footprints, in tiles: the measure of every work radius. */
export function centreDistance(a: Building, bx: number, by: number): number {
  const r = buildingRect(a);
  return Math.hypot(rectCenterX(r) - bx, rectCenterY(r) - by);
}

export function forestsInRange(state: GameState, sawmill: Building): Forest[] {
  const radius = BUILDINGS[sawmill.kind].radius;
  return state.forests.filter((f) => {
    const r = forestRect(f);
    return centreDistance(sawmill, rectCenterX(r), rectCenterY(r)) <= radius;
  });
}

export function fieldsInRange(state: GameState, farm: Building): Building[] {
  const radius = BUILDINGS[farm.kind].radius;
  return state.buildings.filter((b) => {
    if (b.kind !== 'champ') return false;
    const r = buildingRect(b);
    return centreDistance(farm, rectCenterX(r), rectCenterY(r)) <= radius;
  });
}

/** True when some finished or planned farm can reap a field laid out on this footprint. */
export function fieldHasFarm(state: GameState, field: Pick<Building, 'kind' | 'variant' | 'x' | 'y'>): boolean {
  const r = buildingRect(field);
  const cx = rectCenterX(r);
  const cy = rectCenterY(r);
  return state.buildings.some((b) => b.kind === 'ferme' && centreDistance(b, cx, cy) <= BUILDINGS.ferme.radius);
}
