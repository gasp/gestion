import { BALANCE } from './balance';
import { GRID_N, TICK } from './constants';
import { BUILDINGS, FORESTS, buildingRect, forestRect, rectCenterX, rectCenterY } from './defs';
import { arrivalBlock, centreDistance, findBuilding, findForest, type Game } from './game';
import { random, randomInt, randomRange } from './rng';
import type { Building, Forest, Job, Rect, Villager } from './types';
import { newVillager } from './worldgen';

/** Advances the game by one fixed tick. */
export function step(game: Game): void {
  const state = game.state;
  if (state.status === 'lost') return;
  state.time += TICK;

  growFields(game);
  regrowForests(game);

  // Jobs are dealt again when the player changed something, and once a second as a safety net.
  game.jobsTimer -= TICK;
  if (game.jobsDirty || game.jobsTimer <= 0) {
    assignJobs(game);
    game.jobsTimer = 1;
  }
  for (const villager of state.villagers) updateVillager(game, villager);

  finishSites(game);
  feed(game);
  welcomeNewcomers(game);
  // A site finished, someone arrived or died: nobody ends the tick on a job that no longer exists.
  if (game.jobsDirty) assignJobs(game);

  if (state.villagers.length === 0) {
    state.status = 'lost';
    game.events.push({ type: 'lost' });
  }
}

function growFields(game: Game): void {
  for (const b of game.state.buildings) {
    if (b.kind === 'champ' && b.built && b.growth < 1) b.growth = Math.min(1, b.growth + TICK / BALANCE.fieldGrowTime);
  }
}

function regrowForests(game: Game): void {
  for (const f of game.state.forests) {
    const max = FORESTS[f.variant]!.wood;
    if (f.wood >= max) continue;
    f.regrow += TICK;
    if (f.regrow >= BALANCE.forestRegrowInterval) {
      f.regrow -= BALANCE.forestRegrowInterval;
      f.wood++;
      if (f.wood >= max * BALANCE.forestRestUntil) f.resting = false;
    }
  }
}

// --- Jobs -----------------------------------------------------------------------------------------

function sameJob(a: Job, b: Job): boolean {
  return a.kind === b.kind && (a.kind === 'none' || a.target === (b as { target: number }).target);
}

/**
 * Deals the jobs. Demand is listed by priority (construction sites first, within half the
 * population; then farms and sawmills, one worker each before a second) and cut to the number of
 * villagers; whoever already holds a listed job keeps it, the nearest free villager takes the rest.
 */
export function assignJobs(game: Game): void {
  const state = game.state;
  game.jobsDirty = false;
  repairReservations(game);

  const demand: Job[] = [];
  // A building no walk leads to asks for nobody: its hands are better used elsewhere.
  const reachable = (b: Building): boolean => game.grid.isReachable(buildingRect(b));
  const sites = state.buildings.filter((b) => !b.built && reachable(b));
  let builders = Math.max(1, Math.floor(state.villagers.length * BALANCE.buildersShare));
  for (let round = 0; builders > 0; round++) {
    let asked = false;
    for (const site of sites) {
      if (builders > 0 && round < BUILDINGS[site.kind].maxBuilders) {
        demand.push({ kind: 'build', target: site.id });
        builders--;
        asked = true;
      }
    }
    if (!asked) break;
  }
  const workplaces = state.buildings
    .filter((b) => b.built && BUILDINGS[b.kind].slots > 0 && reachable(b))
    .sort((a, b) => Number(b.kind === 'ferme') - Number(a.kind === 'ferme') || a.id - b.id);
  for (let round = 0; ; round++) {
    let asked = false;
    for (const place of workplaces) {
      if (round < Math.min(place.slots, BUILDINGS[place.kind].slots)) {
        demand.push({ kind: 'work', target: place.id });
        asked = true;
      }
    }
    if (!asked) break;
  }
  demand.length = Math.min(demand.length, state.villagers.length);

  const free: Villager[] = [];
  for (const v of state.villagers) {
    const kept = v.job.kind === 'none' ? -1 : demand.findIndex((job) => sameJob(job, v.job));
    if (kept >= 0) demand.splice(kept, 1);
    else free.push(v);
  }
  for (const job of demand) {
    const place = findBuilding(state, (job as { target: number }).target)!;
    const r = buildingRect(place);
    let best = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < free.length; i++) {
      const d = Math.hypot(free[i]!.x - rectCenterX(r), free[i]!.y - rectCenterY(r));
      if (d < bestDistance) {
        bestDistance = d;
        best = i;
      }
    }
    const v = free.splice(best, 1)[0]!;
    dropTask(game, v);
    v.job = job;
  }
  for (const v of free) {
    if (v.job.kind === 'none') continue;
    dropTask(game, v);
    v.job = { kind: 'none' };
  }
}

/** Recounts who is committed to which forest or field, so a reservation can never leak. */
function repairReservations(game: Game): void {
  const state = game.state;
  for (const f of state.forests) f.choppers = 0;
  for (const v of state.villagers) {
    if (v.target === 0 || v.job.kind !== 'work') continue;
    const forest = findForest(state, v.target);
    if (forest && (v.step === 1 || v.step === 2)) forest.choppers++;
  }
  for (const b of state.buildings) {
    if (b.kind !== 'champ' || b.harvester === 0) continue;
    const owner = state.villagers.find((v) => v.id === b.harvester);
    if (!owner || owner.target !== b.id) {
      b.harvester = 0;
      b.harvest = 0;
    }
  }
}

/** Ends whatever a villager was doing: frees the forest or field, and banks what was being carried. */
function dropTask(game: Game, v: Villager): void {
  const state = game.state;
  if (v.target !== 0) {
    const forest = findForest(state, v.target);
    if (forest && (v.step === 1 || v.step === 2)) forest.choppers = Math.max(0, forest.choppers - 1);
    const field = findBuilding(state, v.target);
    if (field && field.harvester === v.id) {
      field.harvester = 0;
      field.harvest = 0;
    }
  }
  if (v.carry > 0 && v.carryKind) {
    state.stock[v.carryKind] += v.carry;
    if (v.carryKind === 'wood') state.totals.woodCut += v.carry;
    else state.totals.foodReaped += v.carry;
  }
  v.carry = 0;
  v.carryKind = null;
  v.target = 0;
  v.step = 0;
  v.timer = 0;
  v.wait = 0;
  v.path = [];
  v.pathI = 0;
  v.working = false;
}

// --- Villagers ------------------------------------------------------------------------------------

function updateVillager(game: Game, v: Villager): void {
  const grid = game.grid;
  v.working = false;

  // Built over, or walled into a pocket by new houses: back to the open country, where the village is.
  if (!grid.isOpen(Math.floor(v.x), Math.floor(v.y))) {
    const exit = grid.nearestOpen(Math.floor(v.x), Math.floor(v.y));
    if (exit >= 0) {
      v.x = (exit % GRID_N) + 0.5;
      v.y = Math.floor(exit / GRID_N) + 0.5;
    }
    v.path = [];
    v.pathI = 0;
  }

  if (v.job.kind === 'none') return stroll(game, v);
  const place = findBuilding(game.state, v.job.target);
  if (!place) return;
  if (v.job.kind === 'build') return construct(game, v, place);
  if (place.kind === 'scierie') return chopWood(game, v, place);
  if (place.kind === 'ferme') return reapFields(game, v, place);
}

/**
 * A tiny, stable offset per villager so that several of them on one tile do not merge into one. Kept
 * under a quarter of a tile: whoever stands at the foot of a wall stays clearly in front of it.
 */
export function standX(id: number): number {
  return (((id * 37) % 7) - 3) * 0.08;
}

export function standY(id: number): number {
  return (((id * 53) % 7) - 3) * 0.08;
}

type Walk = 'moving' | 'arrived' | 'blocked';

function walk(game: Game, v: Villager, speed: number): Walk {
  let budget = speed * TICK;
  while (v.pathI < v.path.length) {
    const tile = v.path[v.pathI]!;
    const tx = tile % GRID_N;
    const ty = (tile - tx) / GRID_N;
    if (!game.grid.isWalkable(tx, ty)) {
      v.path = [];
      v.pathI = 0;
      return 'blocked';
    }
    const last = v.pathI === v.path.length - 1;
    const gx = tx + 0.5 + (last ? standX(v.id) : 0);
    const gy = ty + 0.5 + (last ? standY(v.id) : 0);
    const dx = gx - v.x;
    const dy = gy - v.y;
    const distance = Math.hypot(dx, dy);
    if (distance > budget) {
      v.x += (dx / distance) * budget;
      v.y += (dy / distance) * budget;
      return 'moving';
    }
    v.x = gx;
    v.y = gy;
    budget -= distance;
    v.pathI++;
  }
  v.path = [];
  v.pathI = 0;
  return 'arrived';
}

type Travel = 'moving' | 'arrived' | 'unreachable';

/**
 * Walks towards one of `goals`, planning a path when there is none. Re-entrant: call it every tick
 * until it answers 'arrived'. 'unreachable' is answered once per failed search; the villager then
 * waits a little before trying again.
 */
function travel(game: Game, v: Villager, arrived: boolean, goals: () => number[], speed: number = BALANCE.walkSpeed): Travel {
  if (v.path.length === 0) {
    if (arrived) return 'arrived';
    if (v.wait > 0) {
      v.wait -= TICK;
      return 'moving';
    }
    const path = game.paths.find(Math.floor(v.x), Math.floor(v.y), goals());
    if (!path) {
      v.wait = 2;
      return 'unreachable';
    }
    if (path.length === 0) return 'arrived';
    v.path = path;
    v.pathI = 0;
  }
  return walk(game, v, speed) === 'arrived' ? 'arrived' : 'moving';
}

function isBeside(v: Villager, r: Rect): boolean {
  const x = Math.floor(v.x);
  const y = Math.floor(v.y);
  return x >= r.x - 1 && x <= r.x + r.w && y >= r.y - 1 && y <= r.y + r.h;
}

function isOnTile(v: Villager, tile: number): boolean {
  return Math.floor(v.y) * GRID_N + Math.floor(v.x) === tile;
}

/** Out of work: wander around the mairie. */
function stroll(game: Game, v: Villager): void {
  const state = game.state;
  if (v.path.length === 0) {
    if (v.wait > 0) {
      v.wait -= TICK;
      return;
    }
    const mairie = state.buildings.find((b) => b.kind === 'mairie');
    const home = mairie ? buildingRect(mairie) : { x: Math.floor(v.x), y: Math.floor(v.y), w: 1, h: 1 };
    const tx = Math.round(rectCenterX(home) + randomRange(state, -9, 9));
    const ty = Math.round(rectCenterY(home) + randomRange(state, -9, 9));
    v.wait = randomRange(state, 2, 6);
    if (!game.grid.isWalkable(tx, ty)) return;
    const path = game.paths.find(Math.floor(v.x), Math.floor(v.y), [ty * GRID_N + tx], 4000);
    if (!path || path.length === 0) return;
    v.path = path;
    v.pathI = 0;
  }
  walk(game, v, BALANCE.strollSpeed);
}

function construct(game: Game, v: Villager, site: Building): void {
  if (site.built) return;
  const r = buildingRect(site);
  // Step 0 aims at a tile of its own around the site so builders spread out; step 1 settles for any.
  const result = travel(game, v, isBeside(v, r), () => {
    const ring = game.grid.ring(r);
    return v.step === 0 && ring.length > 0 ? [ring[(v.id * 7) % ring.length]!] : ring;
  });
  if (result === 'unreachable') v.step = 1;
  if (result !== 'arrived') return;
  v.working = true;
  site.work += TICK;
}

function chopWood(game: Game, v: Villager, sawmill: Building): void {
  const state = game.state;
  const home = buildingRect(sawmill);
  switch (v.step) {
    case 0: {
      // Nothing was worth the walk a moment ago: stand a little before looking again.
      if (v.wait > 0 && v.path.length === 0) {
        v.wait -= TICK;
        return;
      }
      const forest = pickForest(game, sawmill);
      if (!forest) {
        if (travel(game, v, isBeside(v, home), () => game.grid.ring(home)) === 'arrived') v.wait = 2;
        return;
      }
      forest.choppers++;
      v.target = forest.id;
      v.step = 1;
      v.wait = 0;
      v.path = [];
      v.pathI = 0;
      return;
    }
    case 1: {
      const forest = findForest(state, v.target);
      if (!forest || forest.wood <= 0) return void dropTask(game, v);
      const r = forestRect(forest);
      const result = travel(game, v, isBeside(v, r), () => game.grid.ring(r));
      if (result === 'unreachable') {
        dropTask(game, v);
        v.wait = 3;
      } else if (result === 'arrived') {
        v.step = 2;
        v.timer = BALANCE.chopTime;
      }
      return;
    }
    case 2: {
      const forest = findForest(state, v.target);
      if (!forest || forest.wood <= 0) return void dropTask(game, v);
      v.working = true;
      v.timer -= TICK;
      if (v.timer > 0) return;
      const load = Math.min(BALANCE.chopLoad, forest.wood);
      forest.wood -= load;
      if (forest.wood <= 0) forest.resting = true;
      forest.choppers = Math.max(0, forest.choppers - 1);
      v.carry = load;
      v.carryKind = 'wood';
      v.target = 0;
      v.step = 3;
      return;
    }
    default: {
      if (travel(game, v, isBeside(v, home), () => game.grid.ring(home)) !== 'arrived') return;
      state.stock.wood += v.carry;
      state.totals.woodCut += v.carry;
      v.carry = 0;
      v.carryKind = null;
      v.step = 0;
    }
  }
}

function pickForest(game: Game, sawmill: Building): Forest | undefined {
  const state = game.state;
  const radius = BUILDINGS.scierie.radius;
  let best: Forest | undefined;
  let bestDistance = Infinity;
  for (const f of state.forests) {
    if (f.wood <= 0 || f.resting || f.choppers >= BALANCE.maxChoppersPerForest) continue;
    const r = forestRect(f);
    const d = centreDistance(sawmill, rectCenterX(r), rectCenterY(r));
    if (d <= radius && d < bestDistance && game.grid.isReachable(r)) {
      bestDistance = d;
      best = f;
    }
  }
  return best;
}

function reapFields(game: Game, v: Villager, farm: Building): void {
  const state = game.state;
  const home = buildingRect(farm);
  switch (v.step) {
    case 0: {
      if (v.wait > 0 && v.path.length === 0) {
        v.wait -= TICK;
        return;
      }
      const field = pickField(game, farm);
      if (!field) {
        if (travel(game, v, isBeside(v, home), () => game.grid.ring(home)) === 'arrived') v.wait = 2;
        return;
      }
      field.harvester = v.id;
      v.target = field.id;
      v.step = 1;
      v.wait = 0;
      v.path = [];
      v.pathI = 0;
      return;
    }
    case 1: {
      const field = findBuilding(state, v.target);
      if (!field || field.harvester !== v.id) return void dropTask(game, v);
      // Each farmer reaps from a spot of the plot of its own.
      const plot = buildingRect(field);
      const pick = (v.id * 31 + field.id * 17) % (plot.w * plot.h);
      const spot = (plot.y + Math.floor(pick / plot.w)) * GRID_N + plot.x + (pick % plot.w);
      const result = travel(game, v, isOnTile(v, spot), () => [spot]);
      if (result === 'unreachable') {
        dropTask(game, v);
        v.wait = 3;
      } else if (result === 'arrived') {
        v.step = 2;
        v.timer = BALANCE.harvestTime;
      }
      return;
    }
    case 2: {
      const field = findBuilding(state, v.target);
      if (!field || field.harvester !== v.id) return void dropTask(game, v);
      v.working = true;
      v.timer -= TICK;
      field.harvest = Math.min(1, 1 - v.timer / BALANCE.harvestTime);
      if (v.timer > 0) return;
      field.growth = 0;
      field.harvest = 0;
      field.harvester = 0;
      v.carry = BALANCE.fieldYield;
      v.carryKind = 'food';
      v.target = 0;
      v.step = 3;
      return;
    }
    default: {
      if (travel(game, v, isBeside(v, home), () => game.grid.ring(home)) !== 'arrived') return;
      state.stock.food += v.carry;
      state.totals.foodReaped += v.carry;
      v.carry = 0;
      v.carryKind = null;
      v.step = 0;
    }
  }
}

function pickField(game: Game, farm: Building): Building | undefined {
  const radius = BUILDINGS.ferme.radius;
  let best: Building | undefined;
  let bestDistance = Infinity;
  for (const b of game.state.buildings) {
    if (b.kind !== 'champ' || !b.built || b.growth < 1 || b.harvester !== 0) continue;
    const r = buildingRect(b);
    const d = centreDistance(farm, rectCenterX(r), rectCenterY(r));
    if (d <= radius && d < bestDistance && game.grid.isReachable(r)) {
      bestDistance = d;
      best = b;
    }
  }
  return best;
}

// --- Village life ---------------------------------------------------------------------------------

function finishSites(game: Game): void {
  const state = game.state;
  for (const b of state.buildings) {
    if (b.built || b.work < BUILDINGS[b.kind].buildWork) continue;
    b.built = true;
    game.jobsDirty = true;
    game.events.push({ type: 'built', kind: b.kind, id: b.id });
    if (b.kind === 'eglise' && state.status === 'playing') {
      state.status = 'won';
      state.wonAt = state.time;
      game.events.push({ type: 'won' });
    }
  }
}

function feed(game: Game): void {
  const state = game.state;
  const mouths = state.villagers.length;
  state.eatDebt = Math.min(mouths, state.eatDebt + (mouths * TICK) / BALANCE.eatInterval);
  while (state.eatDebt >= 1 && state.stock.food > 0) {
    state.stock.food--;
    state.totals.foodEaten++;
    state.eatDebt--;
  }
  if (state.eatDebt < 1 || mouths === 0) {
    state.famine = 0;
    return;
  }
  if (state.famine === 0) game.events.push({ type: 'famine' });
  state.famine += TICK;
  if (state.famine < BALANCE.starveDelay) return;
  // The famine goes on (the counter restarts just above zero), one death per delay until food comes in.
  state.famine = TICK;
  const victim = state.villagers[randomInt(state, state.villagers.length)]!;
  dropTask(game, victim);
  state.villagers.splice(state.villagers.indexOf(victim), 1);
  state.deaths++;
  game.jobsDirty = true;
  game.events.push({ type: 'death', population: state.villagers.length });
}

function welcomeNewcomers(game: Game): void {
  const state = game.state;
  state.arrivalTimer += TICK;
  if (state.arrivalTimer < BALANCE.arrivalInterval) return;
  state.arrivalTimer = 0;
  if (state.status === 'lost' || arrivalBlock(state)) return;
  const mairie = state.buildings.find((b) => b.kind === 'mairie');
  if (!mairie) return;
  // At the mairie's door; or, when houses crowd it on every side, as close to it as the open country comes.
  const home = buildingRect(mairie);
  const door = game.grid.ring(home);
  const tile = door.length > 0 ? door[Math.floor(random(state) * door.length)]! : game.grid.nearestOpen(home.x, home.y);
  if (tile < 0) return;
  state.villagers.push(newVillager(state.nextId++, (tile % GRID_N) + 0.5, Math.floor(tile / GRID_N) + 0.5));
  game.jobsDirty = true;
  game.events.push({ type: 'arrival', population: state.villagers.length });
}
