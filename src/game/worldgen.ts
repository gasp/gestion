import { BALANCE } from './balance';
import { GRID_N, WORLD_H, WORLD_W } from './constants';
import { BUILDINGS, FORESTS } from './defs';
import { Grid, VOID } from './grid';
import { tileX, tileY, worldX, worldY } from './iso';
import { random, randomInt, randomRange, shuffle } from './rng';
import { SCENERY, type SceneryDef, type SceneryGroup, type SceneryShapes } from './scenery';
import type { GameState, Villager } from './types';

export const SAVE_VERSION = 1;

export function newVillager(id: number, x: number, y: number): Villager {
  return {
    id,
    x,
    y,
    job: { kind: 'none' },
    step: 0,
    timer: 0,
    wait: 0,
    path: [],
    pathI: 0,
    target: 0,
    carry: 0,
    carryKind: null,
    working: false,
  };
}

/** How far a world pixel is from the centre, 0 at the mairie and 1 on the ellipse touching the borders. */
function remoteness(wx: number, wy: number): number {
  return Math.hypot((wx - WORLD_W / 2) / (WORLD_W / 2), (wy - WORLD_H / 2) / (WORLD_H / 2));
}

/**
 * Lays out a fresh map: the mairie in a clearing at the centre, woods within walking distance, and
 * the rest of the Perche (bourgs, fields, a lake, a mountain) pushed towards the borders so the
 * middle of the map stays free to build on.
 */
export function generateWorld(seed: number, shapes: SceneryShapes): GameState {
  const state: GameState = {
    version: SAVE_VERSION,
    seed,
    rng: seed | 0,
    time: 0,
    status: 'playing',
    wonAt: 0,
    stock: { wood: BALANCE.startWood, food: BALANCE.startFood },
    nextId: 1,
    buildings: [],
    forests: [],
    scenery: [],
    villagers: [],
    eatDebt: 0,
    famine: 0,
    arrivalTimer: 0,
    deaths: 0,
    totals: { woodCut: 0, foodReaped: 0, foodEaten: 0 },
  };

  // 1 where something already stands (or would be too close), tile by tile.
  const taken = new Uint8Array(GRID_N * GRID_N);
  const bounds = new Grid();
  for (let i = 0; i < taken.length; i++) if (bounds.cells[i]! & VOID) taken[i] = 1;

  const isFree = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < GRID_N && y < GRID_N && taken[y * GRID_N + x] === 0;
  const claim = (x: number, y: number, margin: number): void => {
    for (let dy = -margin; dy <= margin; dy++) {
      for (let dx = -margin; dx <= margin; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        if (cx >= 0 && cy >= 0 && cx < GRID_N && cy < GRID_N) taken[cy * GRID_N + cx] = 1;
      }
    }
  };
  const rectFree = (x: number, y: number, w: number, h: number): boolean => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!isFree(x + i, y + j)) return false;
    return true;
  };
  const claimRect = (x: number, y: number, w: number, h: number, margin: number): void => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) claim(x + i, y + j, margin);
  };

  // The mairie, dead centre.
  const centre = GRID_N / 2;
  const mairie = BUILDINGS.mairie.variants[0]!;
  const mx = centre - 1;
  const my = centre - 1;
  state.buildings.push({
    id: state.nextId++,
    kind: 'mairie',
    variant: 0,
    x: mx,
    y: my,
    work: 0,
    built: true,
    slots: 0,
    growth: 0,
    harvest: 0,
    harvester: 0,
  });
  claimRect(mx, my, mairie.w, mairie.h, 3);

  const tryForest = (x: number, y: number): boolean => {
    const variant = randomInt(state, FORESTS.length);
    const def = FORESTS[variant]!;
    const fx = Math.round(x - def.w / 2);
    const fy = Math.round(y - def.h / 2);
    if (!rectFree(fx, fy, def.w, def.h)) return false;
    state.forests.push({ id: state.nextId++, variant, x: fx, y: fy, wood: def.wood, regrow: 0, choppers: 0, resting: false, skipUntil: 0 });
    claimRect(fx, fy, def.w, def.h, 1);
    return true;
  };
  const grove = (cx: number, cy: number, count: number, spread: number): void => {
    let planted = 0;
    for (let attempt = 0; attempt < count * 12 && planted < count; attempt++) {
      if (tryForest(cx + randomRange(state, -spread, spread), cy + randomRange(state, -spread, spread))) planted++;
    }
  };

  // Two groves within reach of the first sawmill, on opposite sides of the mairie.
  const bearing = random(state) * Math.PI * 2;
  grove(centre + Math.cos(bearing) * 17, centre + Math.sin(bearing) * 17, 4, 7);
  const opposite = bearing + Math.PI + randomRange(state, -0.9, 0.9);
  grove(centre + Math.cos(opposite) * 26, centre + Math.sin(opposite) * 26, 4, 8);

  // The rest of the countryside, largest pieces first, each kept at its own distance from the mairie.
  const scatter = (def: SceneryDef, minRemoteness: number, margin: number, attempts: number): boolean => {
    const shape = shapes.get(def.sprite);
    if (!shape || shape.tiles.length === 0) return false;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const wx = random(state) * WORLD_W;
      const wy = random(state) * WORLD_H;
      if (remoteness(wx, wy) < minRemoteness) continue;
      const ax = Math.round(tileX(wx, wy));
      const ay = Math.round(tileY(wx, wy));
      // Judge the distance on the sprite's middle, not on its bottom anchor.
      if (remoteness(worldX(ax, ay), worldY(ax, ay) - shape.ay / 2) < minRemoteness) continue;
      let fits = true;
      for (let i = 0; i < shape.tiles.length && fits; i += 2) fits = isFree(ax + shape.tiles[i]!, ay + shape.tiles[i + 1]!);
      if (!fits) continue;
      for (let i = 0; i < shape.tiles.length; i += 2) claim(ax + shape.tiles[i]!, ay + shape.tiles[i + 1]!, margin);
      state.scenery.push({ sprite: def.sprite, x: ax, y: ay });
      return true;
    }
    return false;
  };
  const scatterGroup = (group: SceneryGroup, count: number, minRemoteness: number, margin: number): void => {
    const defs = shuffle(state, SCENERY.filter((d) => d.group === group));
    let placed = 0;
    for (const def of defs) {
      if (placed >= count) break;
      if (scatter(def, minRemoteness, margin, 160)) placed++;
    }
  };

  scatterGroup('bourg', 2, 0.9, 3);
  scatterGroup('landmark', 6, 0.72, 3);
  scatterGroup('hameau', 7, 0.6, 2);
  scatterGroup('champ', 13, 0.55, 2);

  // Woods: clumps of a few forests, anywhere outside the clearing.
  for (let cluster = 0; cluster < 20; cluster++) {
    for (let attempt = 0; attempt < 40; attempt++) {
      const wx = random(state) * WORLD_W;
      const wy = random(state) * WORLD_H;
      if (remoteness(wx, wy) < 0.36) continue;
      grove(tileX(wx, wy), tileY(wx, wy), 4 + randomInt(state, 5), 10);
      break;
    }
  }

  const bushes = SCENERY.filter((d) => d.group === 'detail');
  for (let i = 0; i < 26; i++) scatter(bushes[randomInt(state, bushes.length)]!, 0.2, 1, 20);

  // Back to front, so overlapping grass fringes paint in a stable order.
  state.scenery.sort((a, b) => a.x + a.y - (b.x + b.y) || a.x - b.x);

  // The founders wait in front of the mairie.
  const door: [number, number][] = [];
  for (let i = -1; i <= mairie.w; i++) door.push([mx + i, my + mairie.h]);
  for (let j = 0; j < mairie.h; j++) door.push([mx + mairie.w, my + j]);
  for (let i = 0; i < BALANCE.startVillagers; i++) {
    const [x, y] = door[i % door.length]!;
    state.villagers.push(newVillager(state.nextId++, x + 0.5, y + 0.5));
  }
  return state;
}
