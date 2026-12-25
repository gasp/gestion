export type Resource = 'wood' | 'food';

export type BuildingKind = 'mairie' | 'chaumiere' | 'maison' | 'scierie' | 'ferme' | 'champ' | 'eglise';

export interface Building {
  id: number;
  kind: BuildingKind;
  /** Index into the definition's variants (which sprite, hence which footprint). */
  variant: number;
  /** North corner tile of the footprint. */
  x: number;
  y: number;
  /** Builder-seconds already spent on the construction site. */
  work: number;
  built: boolean;
  /** Worker slots the player wants filled (workplaces only). */
  slots: number;
  /** Fields: 0 (bare soil) to 1 (ripe). */
  growth: number;
  /** Fields: progress of the harvest in course, 0 when nobody is reaping. */
  harvest: number;
  /** Fields: id of the farmer who reserved the plot, 0 when free. */
  harvester: number;
}

export interface Forest {
  id: number;
  variant: number;
  x: number;
  y: number;
  wood: number;
  /** Seconds accumulated towards the next regrown unit of wood. */
  regrow: number;
  /** Woodcutters currently walking to it or chopping it. */
  choppers: number;
  /** Clear-cut: woodcutters leave it alone until half of it has grown back. */
  resting: boolean;
  /** Game time until which woodcutters ignore it (set when no path leads to it). */
  skipUntil: number;
}

export interface SceneryItem {
  sprite: string;
  /** Tile whose north corner carries the sprite's anchor. */
  x: number;
  y: number;
}

export type Job = { kind: 'none' } | { kind: 'build'; target: number } | { kind: 'work'; target: number };

export interface Villager {
  id: number;
  x: number;
  y: number;
  job: Job;
  /** Stage of the current job's routine. */
  step: number;
  /** Seconds left in the current stage (chopping, reaping). */
  timer: number;
  /** Seconds to wait before looking for a path or a target again. */
  wait: number;
  /** Tiles still to walk, as grid indices. */
  path: number[];
  pathI: number;
  /** Forest or field the villager is committed to, 0 when none. */
  target: number;
  carry: number;
  carryKind: Resource | null;
  /** True while chopping, reaping or building: the renderer shows the tool. */
  working: boolean;
}

export type GameStatus = 'playing' | 'won' | 'lost';

export interface GameState {
  version: number;
  seed: number;
  rng: number;
  time: number;
  status: GameStatus;
  /** Game time at which the church was completed. */
  wonAt: number;
  stock: Record<Resource, number>;
  nextId: number;
  buildings: Building[];
  forests: Forest[];
  scenery: SceneryItem[];
  villagers: Villager[];
  /** Fractional food owed to the villagers' appetite. */
  eatDebt: number;
  /** Seconds spent with empty granaries since the last death. */
  famine: number;
  arrivalTimer: number;
  deaths: number;
  /** Running totals since the founding: the interface derives per-minute flows from them. */
  totals: { woodCut: number; foodReaped: number; foodEaten: number };
}

export type GameEvent =
  | { type: 'arrival'; population: number }
  | { type: 'death'; population: number }
  | { type: 'built'; kind: BuildingKind; id: number }
  | { type: 'famine' }
  | { type: 'won' }
  | { type: 'lost' };

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
