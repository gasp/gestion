import type { Building, BuildingKind, Forest, Rect } from './types';

/**
 * Where a sprite sits on the ground. `ax, ay` is the position, in the PNG, of the SOUTH corner of the
 * footprint (the bottom tip of the building's base), and `w x h` is the footprint in tiles. These are
 * calibrated on the art, so a building's walls line up with the lattice pixel for pixel.
 */
export interface Placement {
  sprite: string;
  ax: number;
  ay: number;
  w: number;
  h: number;
}

export interface BuildingVariant extends Placement {
  /** Looping frames shown while the building is at work (`sprite` is the still frame). */
  workFrames?: string[];
  /** Hand-drawn construction frames, first to last; without them they are made from the sprite (`siteStages`). */
  siteFrames?: string[];
}

export interface BuildingDef {
  kind: BuildingKind;
  name: string;
  blurb: string;
  /** Wood paid when the site is laid out. */
  cost: number;
  /** Builder-seconds needed to finish the site. */
  buildWork: number;
  /** Scaffolded stages shown while it is built, when a variant has no hand-drawn `siteFrames`. */
  siteStages: number;
  maxBuilders: number;
  /** Villagers housed once built. */
  capacity: number;
  /** Worker slots (0: not a workplace). */
  slots: number;
  /** Distance, in tiles, at which workers look for forests or fields. */
  radius: number;
  /** Population needed before the building can be laid out. */
  minPop: number;
  unique: boolean;
  /** Fields: flat on the ground, villagers walk across. */
  walkable: boolean;
  variants: BuildingVariant[];
}

const house = (n: number, ax: number, ay: number, w: number, h: number): BuildingVariant => ({
  sprite: `house/H${n}`,
  ax,
  ay,
  w,
  h,
});

const frames = (prefix: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${prefix}-${i}`);

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  mairie: {
    kind: 'mairie',
    name: 'Mairie',
    blurb: 'Le cœur du village : les nouveaux habitants s’y présentent.',
    cost: 0,
    buildWork: 0,
    siteStages: 0,
    maxBuilders: 0,
    capacity: 5,
    slots: 0,
    radius: 0,
    minPop: 0,
    unique: true,
    walkable: false,
    variants: [{ sprite: 'building/mairie', ax: 15, ay: 29, w: 3, h: 2 }],
  },
  scierie: {
    kind: 'scierie',
    name: 'Scierie',
    blurb: 'Ses bûcherons coupent les forêts alentour et rapportent le bois.',
    cost: 0,
    buildWork: 20,
    siteStages: 0,
    maxBuilders: 2,
    capacity: 0,
    slots: 3,
    radius: 22,
    minPop: 0,
    unique: false,
    walkable: false,
    variants: [
      {
        sprite: 'scierie/idle-0',
        ax: 28,
        ay: 28,
        w: 6,
        h: 3,
        workFrames: frames('scierie/idle', 16),
        siteFrames: frames('scierie/chantier', 9),
      },
    ],
  },
  ferme: {
    kind: 'ferme',
    name: 'Ferme',
    blurb: 'Ses fermiers moissonnent les champs mûrs alentour.',
    cost: 20,
    buildWork: 24,
    siteStages: 4,
    maxBuilders: 2,
    capacity: 0,
    slots: 2,
    radius: 16,
    minPop: 0,
    unique: false,
    walkable: false,
    variants: [{ sprite: 'elementdecord/bloquant/LE BOULAY', ax: 14, ay: 35, w: 3, h: 6 }],
  },
  champ: {
    kind: 'champ',
    name: 'Champ de blé',
    blurb: 'Le blé pousse seul ; il faut une ferme à portée pour le moissonner.',
    cost: 5,
    buildWork: 8,
    siteStages: 0,
    maxBuilders: 1,
    capacity: 0,
    slots: 0,
    radius: 0,
    minPop: 0,
    unique: false,
    walkable: true,
    variants: [{ sprite: 'elementdecord/nonbloquant/CHAMP BLE', ax: 36, ay: 36, w: 8, h: 8 }],
  },
  chaumiere: {
    kind: 'chaumiere',
    name: 'Chaumière',
    blurb: 'Loge trois habitants.',
    cost: 12,
    buildWork: 16,
    siteStages: 3,
    maxBuilders: 2,
    capacity: 3,
    slots: 0,
    radius: 0,
    minPop: 0,
    unique: false,
    walkable: false,
    variants: [
      house(1, 18, 26, 4, 2),
      house(2, 12, 23, 2, 3),
      house(5, 9, 20, 2, 3),
      house(6, 16, 22, 4, 2),
      house(13, 8, 24, 2, 3),
      house(15, 10, 20, 2, 4),
      house(16, 8, 23, 2, 4),
      house(18, 8, 22, 2, 2),
    ],
  },
  maison: {
    kind: 'maison',
    name: 'Maison de bourg',
    blurb: 'Loge six habitants sur la même emprise qu’une chaumière.',
    cost: 30,
    buildWork: 30,
    siteStages: 3,
    maxBuilders: 2,
    capacity: 6,
    slots: 0,
    radius: 0,
    minPop: 10,
    unique: false,
    walkable: false,
    variants: [
      house(4, 13, 24, 3, 2),
      house(9, 7, 28, 2, 4),
      house(10, 15, 28, 4, 2),
      house(11, 14, 29, 3, 2),
      house(12, 15, 28, 4, 2),
      house(14, 13, 28, 3, 2),
      house(17, 13, 30, 3, 2),
    ],
  },
  eglise: {
    kind: 'eglise',
    name: 'Église',
    blurb: 'Le clocher qui fait du hameau un village. La bâtir, c’est gagner.',
    cost: 300,
    buildWork: 360,
    siteStages: 6,
    maxBuilders: 4,
    capacity: 0,
    slots: 0,
    radius: 0,
    minPop: 20,
    unique: true,
    walkable: false,
    variants: [{ sprite: 'church/church', ax: 28, ay: 56, w: 6, h: 3 }],
  },
};

/** Order of the build bar. */
export const BUILD_MENU: BuildingKind[] = ['scierie', 'ferme', 'champ', 'chaumiere', 'maison', 'eglise'];

export interface ForestDef extends Placement {
  /** Sprites from untouched (index 0) to clear-cut (last). `sprite` is the first of them. */
  stages: string[];
  wood: number;
}

const forest = (n: number, ax: number, ay: number, w: number, h: number, wood: number): ForestDef => {
  const stages = Array.from({ length: 5 }, (_, i) => `tree/foret${n}s${i}`);
  return { sprite: stages[0]!, stages, ax, ay, w, h, wood };
};

export const FORESTS: ForestDef[] = [forest(1, 26, 36, 4, 6, 32), forest(2, 20, 30, 5, 4, 26), forest(3, 16, 27, 4, 4, 20)];

export function variantOf(b: Pick<Building, 'kind' | 'variant'>): BuildingVariant {
  return BUILDINGS[b.kind].variants[b.variant]!;
}

/**
 * The construction frames of a variant, first to last: the hand-drawn ones, or the names under which
 * the renderer files the stages it makes from the sprite (none for buildings never under construction).
 */
export function siteFramesOf(kind: BuildingKind, v: BuildingVariant): string[] {
  if (v.siteFrames) return v.siteFrames;
  return Array.from({ length: BUILDINGS[kind].siteStages }, (_, i) => `${v.sprite}#chantier-${i}`);
}

export function buildingRect(b: Pick<Building, 'kind' | 'variant' | 'x' | 'y'>): Rect {
  const v = variantOf(b);
  return { x: b.x, y: b.y, w: v.w, h: v.h };
}

export function forestRect(f: Pick<Forest, 'variant' | 'x' | 'y'>): Rect {
  const d = FORESTS[f.variant]!;
  return { x: f.x, y: f.y, w: d.w, h: d.h };
}

/** 0 (untouched) to 4 (clear-cut), following the wood left. */
export function forestStage(f: Pick<Forest, 'variant' | 'wood'>): number {
  const max = FORESTS[f.variant]!.wood;
  if (f.wood <= 0) return 4;
  return Math.min(3, Math.floor((1 - f.wood / max) * 4));
}

export function rectCenterX(r: Rect): number {
  return r.x + r.w / 2;
}

export function rectCenterY(r: Rect): number {
  return r.y + r.h / 2;
}

/** Every sprite the simulation's objects can show (the scenery list lives in scenery.ts). */
export function objectSpriteKeys(): string[] {
  const keys = new Set<string>();
  for (const def of Object.values(BUILDINGS)) {
    for (const v of def.variants) {
      keys.add(v.sprite);
      for (const k of v.workFrames ?? []) keys.add(k);
      for (const k of v.siteFrames ?? []) keys.add(k);
    }
  }
  for (const f of FORESTS) for (const k of f.stages) keys.add(k);
  return [...keys];
}
