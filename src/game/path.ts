import { GRID_N } from './constants';
import { NO_WALK, type Grid } from './grid';

const DIAGONAL = Math.SQRT2;
const NEIGHBOUR_DX = [1, -1, 0, 0, 1, 1, -1, -1];
const NEIGHBOUR_DY = [0, 0, 1, -1, 1, -1, 1, -1];

/**
 * A* over the tile lattice, 8 directions, never cutting the corner of a blocked tile. It keeps its
 * work arrays between calls (stamped with a generation number) so a search allocates only its result.
 */
export class PathFinder {
  private readonly cost = new Float32Array(GRID_N * GRID_N);
  private readonly parent = new Int32Array(GRID_N * GRID_N);
  private readonly opened = new Uint32Array(GRID_N * GRID_N);
  private readonly closed = new Uint32Array(GRID_N * GRID_N);
  private readonly isGoal = new Uint32Array(GRID_N * GRID_N);
  private generation = 0;
  /** Binary min-heap of (node, priority) entries; a node re-opened with a better cost gets a new entry. */
  private heapNode = new Int32Array(4096);
  private heapKey = new Float32Array(4096);
  private heapSize = 0;

  constructor(private readonly grid: Grid) {}

  /**
   * Shortest walk from tile (sx, sy) to any of `goals` (grid indices). Returns the tiles to step on,
   * start excluded ([] when already on a goal), or null when no goal can be reached.
   */
  find(sx: number, sy: number, goals: readonly number[], maxExpansions = 60000): number[] | null {
    if (goals.length === 0 || !this.grid.inGrid(sx, sy)) return null;
    const gen = ++this.generation;
    const cells = this.grid.cells;

    let gx0 = GRID_N;
    let gy0 = GRID_N;
    let gx1 = -1;
    let gy1 = -1;
    for (const goal of goals) {
      this.isGoal[goal] = gen;
      const x = goal % GRID_N;
      const y = (goal - x) / GRID_N;
      if (x < gx0) gx0 = x;
      if (x > gx1) gx1 = x;
      if (y < gy0) gy0 = y;
      if (y > gy1) gy1 = y;
    }
    // Octile distance to the goals' bounding box never overestimates the distance to a goal.
    const estimate = (x: number, y: number): number => {
      const dx = x < gx0 ? gx0 - x : x > gx1 ? x - gx1 : 0;
      const dy = y < gy0 ? gy0 - y : y > gy1 ? y - gy1 : 0;
      return dx + dy + (DIAGONAL - 2) * Math.min(dx, dy);
    };

    const start = sy * GRID_N + sx;
    if (this.isGoal[start] === gen) return [];
    // Standing on walkable ground, only goals of the same region can be reached: skip a doomed search.
    const region = this.grid.region[start]!;
    if (region >= 0 && !goals.some((goal) => this.grid.region[goal] === region)) return null;
    this.heapSize = 0;
    this.cost[start] = 0;
    this.parent[start] = -1;
    this.opened[start] = gen;
    this.push(start, estimate(sx, sy));

    let expansions = 0;
    while (this.heapSize > 0) {
      const current = this.pop();
      if (this.closed[current] === gen) continue;
      this.closed[current] = gen;
      if (this.isGoal[current] === gen) return this.trace(current, start);
      if (++expansions > maxExpansions) return null;

      const cx = current % GRID_N;
      const cy = (current - cx) / GRID_N;
      const base = this.cost[current]!;
      for (let i = 0; i < 8; i++) {
        const nx = cx + NEIGHBOUR_DX[i]!;
        const ny = cy + NEIGHBOUR_DY[i]!;
        if (nx < 0 || ny < 0 || nx >= GRID_N || ny >= GRID_N) continue;
        const next = ny * GRID_N + nx;
        if ((cells[next]! & NO_WALK) !== 0 || this.closed[next] === gen) continue;
        if (i >= 4 && ((cells[cy * GRID_N + nx]! & NO_WALK) !== 0 || (cells[ny * GRID_N + cx]! & NO_WALK) !== 0)) continue;
        const reached = base + (i >= 4 ? DIAGONAL : 1);
        if (this.opened[next] === gen && reached >= this.cost[next]!) continue;
        this.opened[next] = gen;
        this.cost[next] = reached;
        this.parent[next] = current;
        this.push(next, reached + estimate(nx, ny));
      }
    }
    return null;
  }

  private trace(end: number, start: number): number[] {
    const path: number[] = [];
    for (let node = end; node !== start && node >= 0; node = this.parent[node]!) path.push(node);
    return path.reverse();
  }

  private push(node: number, key: number): void {
    if (this.heapSize === this.heapNode.length) {
      const nodes = new Int32Array(this.heapNode.length * 2);
      nodes.set(this.heapNode);
      this.heapNode = nodes;
      const keys = new Float32Array(this.heapKey.length * 2);
      keys.set(this.heapKey);
      this.heapKey = keys;
    }
    const nodes = this.heapNode;
    const keys = this.heapKey;
    let i = this.heapSize++;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (keys[up]! <= key) break;
      nodes[i] = nodes[up]!;
      keys[i] = keys[up]!;
      i = up;
    }
    nodes[i] = node;
    keys[i] = key;
  }

  private pop(): number {
    const nodes = this.heapNode;
    const keys = this.heapKey;
    const top = nodes[0]!;
    const size = --this.heapSize;
    const lastNode = nodes[size]!;
    const lastKey = keys[size]!;
    let i = 0;
    for (;;) {
      let child = 2 * i + 1;
      if (child >= size) break;
      if (child + 1 < size && keys[child + 1]! < keys[child]!) child++;
      if (lastKey <= keys[child]!) break;
      nodes[i] = nodes[child]!;
      keys[i] = keys[child]!;
      i = child;
    }
    nodes[i] = lastNode;
    keys[i] = lastKey;
    return top;
  }
}
