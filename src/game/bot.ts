import { placeBuilding, placementError } from './actions';
import { BUILDINGS, buildingRect, forestRect, rectCenterX, rectCenterY } from './defs';
import { centreDistance, fieldHasFarm, housing, population, type Game } from './game';
import type { Building, BuildingKind } from './types';

/**
 * A plain, competent player: it only uses the same actions as the interface. The tests play whole
 * games with it to prove the economy can be won, and `?demo` shows it at work in the browser.
 * Call it about once per second of game time.
 */
export function botTurn(game: Game): void {
  const state = game.state;
  if (state.status !== 'playing') return;
  const mairie = state.buildings.find((b) => b.kind === 'mairie');
  if (!mairie) return;
  if (state.buildings.filter((b) => !b.built).length >= 3) return;

  const home = buildingRect(mairie);
  const hx = rectCenterX(home);
  const hy = rectCenterY(home);
  const people = population(state);
  const beds = housing(state);
  const wood = state.stock.wood;
  const all = (kind: BuildingKind): Building[] => state.buildings.filter((b) => b.kind === kind);

  // Wood: forests grow back slowly, so each sawmill needs a stand of its own; add one as the village grows.
  const sawmills = all('scierie');
  if (sawmills.length < 1 + Math.floor(people / 7)) {
    const candidates = state.forests
      .map((f) => ({ x: rectCenterX(forestRect(f)), y: rectCenterY(forestRect(f)) }))
      .filter((p) => sawmills.every((s) => centreDistance(s, p.x, p.y) > BUILDINGS.scierie.radius))
      .sort((a, b) => Math.hypot(a.x - hx, a.y - hy) - Math.hypot(b.x - hx, b.y - hy));
    const target = candidates[0];
    if (target) {
      // A few tiles short of the forest, on the mairie's side.
      const d = Math.hypot(target.x - hx, target.y - hy) || 1;
      const reach = Math.max(0, d - 7);
      if (place(game, 'scierie', hx + ((target.x - hx) / d) * reach, hy + ((target.y - hy) / d) * reach, 14)) return;
    }
  }

  // Food: one farm, then enough fields for every bed, then another farm when the first is ringed.
  const farms = all('ferme');
  if (farms.length === 0) {
    if (wood >= BUILDINGS.ferme.cost) place(game, 'ferme', hx + 9, hy - 6, 20);
    return;
  }
  const fields = all('champ');
  const fieldsWanted = Math.ceil((beds + 3) / 4);
  if (fields.length < fieldsWanted) {
    if (wood < BUILDINGS.champ.cost) return;
    for (const farm of farms) {
      const r = buildingRect(farm);
      if (place(game, 'champ', rectCenterX(r), rectCenterY(r), BUILDINGS.ferme.radius, true)) return;
    }
    if (wood >= BUILDINGS.ferme.cost) {
      const last = buildingRect(farms[farms.length - 1]!);
      place(game, 'ferme', 2 * hx - rectCenterX(last), 2 * hy - rectCenterY(last), 30);
    }
    return;
  }

  // The goal.
  if (people >= BUILDINGS.eglise.minPop) {
    if (wood >= BUILDINGS.eglise.cost) place(game, 'eglise', hx - 6, hy + 8, 30);
    return;
  }

  // Beds, as long as the granary can welcome newcomers.
  if (beds - people <= 1 && wood >= BUILDINGS.chaumiere.cost && state.stock.food >= people * 3) {
    place(game, 'chaumiere', hx, hy, 30);
  }
}

/** Lays the building on the free spot closest to (cx, cy), keeping a one-tile lane around it. */
function place(game: Game, kind: BuildingKind, cx: number, cy: number, maxRadius: number, needsFarm = false): boolean {
  const def = BUILDINGS[kind];
  const variant = (game.state.nextId * 7) % def.variants.length;
  const { w, h } = def.variants[variant]!;
  const ox = Math.round(cx - w / 2);
  const oy = Math.round(cy - h / 2);
  for (let radius = 0; radius <= maxRadius; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const x = ox + dx;
        const y = oy + dy;
        if (!game.grid.isRectBuildable({ x: x - 1, y: y - 1, w: w + 2, h: h + 2 })) continue;
        if (needsFarm && !fieldHasFarm(game.state, { kind, variant, x, y })) continue;
        if (placementError(game, kind, variant, x, y) === 'unreachable') continue;
        return typeof placeBuilding(game, kind, variant, x, y) === 'object';
      }
    }
  }
  return false;
}
