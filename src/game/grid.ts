import { GRID_N, TILE_HH, TILE_HW, WORLD_H, WORLD_W } from './constants';
import { BUILDINGS, buildingRect, forestRect } from './defs';
import { worldX, worldY } from './iso';
import { SCENERY_BY_SPRITE, type SceneryShapes } from './scenery';
import type { GameState, Rect } from './types';

/** Outside the world rectangle. */
export const VOID = 1;
export const NO_WALK = 2;
export const NO_BUILD = 4;

/** Per-tile occupancy, entirely derived from the game state (never saved). */
export class Grid {
  readonly n = GRID_N;
  readonly cells = new Uint8Array(GRID_N * GRID_N);
  /** Bumped on every rebuild, so cached paths know when to be re-checked. */
  version = 0;
  /** The world rectangle alone, then the same with the scenery stamped in. */
  private readonly bounds = new Uint8Array(GRID_N * GRID_N);
  private readonly ground = new Uint8Array(GRID_N * GRID_N);

  constructor() {
    for (let y = 0; y < GRID_N; y++) {
      for (let x = 0; x < GRID_N; x++) {
        const sx = worldX(x, y);
        const sy = worldY(x, y);
        const inside = sx - TILE_HW >= 0 && sx + TILE_HW <= WORLD_W && sy >= 0 && sy + 2 * TILE_HH <= WORLD_H;
        if (!inside) this.bounds[y * GRID_N + x] = VOID | NO_WALK | NO_BUILD;
      }
    }
    this.ground.set(this.bounds);
    this.cells.set(this.bounds);
  }

  index(x: number, y: number): number {
    return y * GRID_N + x;
  }

  inGrid(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < GRID_N && y < GRID_N;
  }

  flags(x: number, y: number): number {
    return this.inGrid(x, y) ? this.cells[y * GRID_N + x]! : VOID | NO_WALK | NO_BUILD;
  }

  isWalkable(x: number, y: number): boolean {
    return (this.flags(x, y) & NO_WALK) === 0;
  }

  isBuildable(x: number, y: number): boolean {
    return (this.flags(x, y) & NO_BUILD) === 0;
  }

  isRectBuildable(r: Rect): boolean {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (!this.isBuildable(x, y)) return false;
      }
    }
    return true;
  }

  /** Walkable tiles sharing an edge with the rectangle: where villagers stand to work on it. */
  ring(r: Rect): number[] {
    const out: number[] = [];
    const push = (x: number, y: number): void => {
      if (this.isWalkable(x, y)) out.push(y * GRID_N + x);
    };
    for (let x = r.x; x < r.x + r.w; x++) {
      push(x, r.y - 1);
      push(x, r.y + r.h);
    }
    for (let y = r.y; y < r.y + r.h; y++) {
      push(r.x - 1, y);
      push(r.x + r.w, y);
    }
    return out;
  }

  /** Closest walkable tile to (x, y), searched in growing squares; -1 when there is none nearby. */
  nearestWalkable(x: number, y: number, maxRadius = 24): number {
    if (this.isWalkable(x, y)) return y * GRID_N + x;
    for (let r = 1; r <= maxRadius; r++) {
      let best = -1;
      let bestD = Infinity;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (!this.isWalkable(x + dx, y + dy)) continue;
          const d = dx * dx + dy * dy;
          if (d < bestD) {
            bestD = d;
            best = (y + dy) * GRID_N + (x + dx);
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** Scenery never changes during a game: it is stamped once into the ground layer. */
  setScenery(state: GameState, shapes: SceneryShapes): void {
    this.ground.set(this.bounds);
    for (const item of state.scenery) {
      const shape = shapes.get(item.sprite);
      if (!shape) continue;
      const flags = SCENERY_BY_SPRITE.get(item.sprite)?.walkable ? NO_BUILD : NO_BUILD | NO_WALK;
      for (let i = 0; i < shape.tiles.length; i += 2) {
        const x = item.x + shape.tiles[i]!;
        const y = item.y + shape.tiles[i + 1]!;
        if (this.inGrid(x, y)) this.ground[y * GRID_N + x]! |= flags;
      }
    }
  }

  rebuild(state: GameState): void {
    this.cells.set(this.ground);
    for (const f of state.forests) this.stamp(forestRect(f), NO_WALK | NO_BUILD);
    for (const b of state.buildings) {
      this.stamp(buildingRect(b), BUILDINGS[b.kind].walkable ? NO_BUILD : NO_WALK | NO_BUILD);
    }
    this.version++;
  }

  private stamp(r: Rect, flags: number): void {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (this.inGrid(x, y)) this.cells[y * GRID_N + x]! |= flags;
      }
    }
  }
}
