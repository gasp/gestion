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
  /**
   * Which stretch of connected walkable ground each tile belongs to (-1: not walkable). Two tiles can
   * be joined by a walk exactly when they share a region, so an impossible path costs nothing to refuse.
   */
  readonly region = new Int32Array(GRID_N * GRID_N);
  /**
   * The largest region: the open country. The village lives there. A pocket walled off from it (by
   * buildings, or by scenery against the map's edge) can be neither reached nor left, so nothing is
   * built in one and no villager is left in one.
   */
  mainRegion = -1;
  /** Bumped on every rebuild. */
  version = 0;
  private readonly stack = new Int32Array(GRID_N * GRID_N);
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
    this.labelRegions();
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

  /** True for a tile of the open country (walkable, and connected to the rest of the village). */
  isOpen(x: number, y: number): boolean {
    return this.inGrid(x, y) && this.region[y * GRID_N + x] === this.mainRegion;
  }

  /**
   * Tiles of the open country sharing an edge with the rectangle: where villagers stand to work on
   * it. Empty when no walk leads to the rectangle.
   */
  ring(r: Rect): number[] {
    const out: number[] = [];
    const push = (x: number, y: number): void => {
      if (this.isOpen(x, y)) out.push(y * GRID_N + x);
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

  /** True when a villager can walk up to the rectangle. */
  isReachable(r: Rect): boolean {
    for (let x = r.x; x < r.x + r.w; x++) if (this.isOpen(x, r.y - 1) || this.isOpen(x, r.y + r.h)) return true;
    for (let y = r.y; y < r.y + r.h; y++) if (this.isOpen(r.x - 1, y) || this.isOpen(r.x + r.w, y)) return true;
    return false;
  }

  /** Closest tile of the open country to (x, y), searched in growing squares; -1 when the map has none. */
  nearestOpen(x: number, y: number): number {
    if (this.isOpen(x, y)) return y * GRID_N + x;
    for (let r = 1; r < GRID_N; r++) {
      let best = -1;
      let bestD = Infinity;
      const consider = (dx: number, dy: number): void => {
        if (!this.isOpen(x + dx, y + dy)) return;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = (y + dy) * GRID_N + (x + dx);
        }
      };
      // The four sides of the square of half-width r, each corner once.
      for (let i = -r; i <= r; i++) {
        consider(i, -r);
        consider(i, r);
      }
      for (let i = -r + 1; i < r; i++) {
        consider(-r, i);
        consider(r, i);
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
    this.labelRegions();
    this.version++;
  }

  /**
   * Flood-fills the walkable tiles through their edges. Villagers also step diagonally, but never
   * across a blocked corner, so a diagonal step always has an edge-to-edge detour: the regions match.
   */
  private labelRegions(): void {
    const { cells, region, stack } = this;
    region.fill(-1);
    this.mainRegion = -1;
    let label = 0;
    let largest = 0;
    for (let seed = 0; seed < cells.length; seed++) {
      if (region[seed] !== -1 || (cells[seed]! & NO_WALK) !== 0) continue;
      let top = 0;
      let size = 0;
      stack[top++] = seed;
      region[seed] = label;
      while (top > 0) {
        const tile = stack[--top]!;
        size++;
        const x = tile % GRID_N;
        // Left and right neighbours must stay on the same row; up and down are bounds-checked by index.
        if (x > 0) top = this.visit(tile - 1, label, top);
        if (x < GRID_N - 1) top = this.visit(tile + 1, label, top);
        if (tile >= GRID_N) top = this.visit(tile - GRID_N, label, top);
        if (tile < cells.length - GRID_N) top = this.visit(tile + GRID_N, label, top);
      }
      if (size > largest) {
        largest = size;
        this.mainRegion = label;
      }
      label++;
    }
  }

  private visit(tile: number, label: number, top: number): number {
    if (this.region[tile] !== -1 || (this.cells[tile]! & NO_WALK) !== 0) return top;
    this.region[tile] = label;
    this.stack[top] = tile;
    return top + 1;
  }

  private stamp(r: Rect, flags: number): void {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (this.inGrid(x, y)) this.cells[y * GRID_N + x]! |= flags;
      }
    }
  }
}
