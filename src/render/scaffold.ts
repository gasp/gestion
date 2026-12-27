import { TILE_HH, TILE_HW } from '../game/constants';
import { BUILDINGS, siteFramesOf, type Placement } from '../game/defs';
import type { Pixels } from '../game/scenery';
import { PALETTE, rgb } from './palette';

export interface Image {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

const POLE = rgb(PALETTE.bark);
const PLANK = rgb(PALETTE.soilDark);
const SAWN = rgb(PALETTE.soil);
/** Horizontal spacing of the poles along a wall, in art pixels. */
const POLE_STEP = 6;
/** Height between two floors of planks: a villager (3 px) stands under each. */
const LEVEL = 4;
const RAFTER_STEP = 3;

/**
 * The construction stages of a building that has no hand-drawn ones, made from its finished sprite:
 * the walls rise from the ground, course by course, inside a timber scaffolding that climbs with them.
 * Stage 0 is the footings and a pile of timber; the last stage has the roof timbers up. `count`
 * stages in all, each the size of the sprite, so they slot in wherever the sprite does.
 */
export function scaffoldStages(sprite: Pixels, placement: Placement, count: number): Image[] {
  const { width, height } = sprite;
  const geometry = new Geometry(sprite, placement);
  const stages: Image[] = [];
  for (let stage = 0; stage < count; stage++) {
    const out: Image = { width, height, data: new Uint8ClampedArray(width * height * 4) };
    if (stage === 0) {
      // The footings, and the timber waiting on the plot.
      geometry.copyBelow(out, 1.5);
      geometry.timberPile(out);
    } else {
      // The walls climb evenly, the scaffolding a little ahead of them, to just short of the top.
      const cut = (geometry.top * stage) / count;
      const poles = geometry.poles(cut + 2);
      geometry.copyBelow(out, cut);
      if (stage === count - 1) geometry.frameAbove(out, cut);
      for (const pole of poles) drawPole(out, pole);
      drawPlanks(out, poles);
    }
    stages.push(out);
  }
  return stages;
}

/** The stages of every building variant that has no hand-drawn ones, under their `siteFramesOf` names. */
export function allScaffoldStages(read: (sprite: string) => Pixels | undefined): Map<string, Image> {
  const images = new Map<string, Image>();
  for (const def of Object.values(BUILDINGS)) {
    for (const v of def.variants) {
      if (v.siteFrames || def.siteStages === 0) continue;
      const sprite = read(v.sprite);
      if (!sprite) continue;
      const keys = siteFramesOf(def.kind, v);
      scaffoldStages(sprite, v, keys.length).forEach((image, i) => images.set(keys[i]!, image));
    }
  }
  return images;
}

interface Pole {
  x: number;
  /** Row of the pole's foot. */
  foot: number;
  /** Pixels from foot to top. */
  length: number;
}

class Geometry {
  /** Columns of the west, south and east corners of the footprint. */
  readonly west: number;
  readonly south: number;
  readonly east: number;
  /** Height above the ground of the highest pixel of the sprite. */
  readonly top: number;
  /** Height of the highest pixel in each column. */
  private readonly columnTop: Float64Array;

  constructor(
    private readonly sprite: Pixels,
    private readonly placement: Placement,
  ) {
    this.south = placement.ax;
    this.west = placement.ax - placement.w * TILE_HW;
    this.east = placement.ax + placement.h * TILE_HW;
    this.columnTop = new Float64Array(sprite.width);
    let top = 0;
    for (let x = 0; x < sprite.width; x++) {
      for (let y = 0; y < sprite.height; y++) {
        if (!this.opaque(x, y)) continue;
        this.columnTop[x] = Math.max(0, this.heightOf(x, y));
        top = Math.max(top, this.columnTop[x]!);
        break;
      }
    }
    this.top = top;
  }

  /** Row, as a fraction, of the front edge of the footprint in the middle of column `x`. */
  ground(x: number): number {
    const c = Math.min(this.east, Math.max(this.west, x + 0.5));
    return this.placement.ay - (Math.abs(c - this.south) * TILE_HH) / TILE_HW;
  }

  heightOf(x: number, y: number): number {
    return this.ground(x) - (y + 0.5);
  }

  opaque(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.sprite.width && y < this.sprite.height && this.sprite.data[(y * this.sprite.width + x) * 4 + 3]! > 0;
  }

  copyBelow(out: Image, cut: number): void {
    const { width, height, data } = this.sprite;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!this.opaque(x, y) || this.heightOf(x, y) >= cut) continue;
        const i = (y * width + x) * 4;
        out.data[i] = data[i]!;
        out.data[i + 1] = data[i + 1]!;
        out.data[i + 2] = data[i + 2]!;
        out.data[i + 3] = 255;
      }
    }
  }

  /**
   * What is still to build, in bare timber: rafters every third column and the ridge along the top
   * of the silhouette, the frame of the roof before it is covered.
   */
  frameAbove(out: Image, cut: number): void {
    const { width, height } = this.sprite;
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        if (!this.opaque(x, y) || this.heightOf(x, y) < cut) continue;
        if (x % RAFTER_STEP === 0 || !this.opaque(x, y - 1)) put(out, x, y, POLE);
      }
    }
  }

  /** A stack of beams in the middle of the plot. */
  timberPile(out: Image): void {
    const x = Math.round(this.south + ((this.placement.h - this.placement.w) * TILE_HW) / 2);
    const y = Math.round(this.placement.ay - (this.placement.w + this.placement.h) * (TILE_HH / 2));
    for (let dx = -2; dx <= 1; dx++) put(out, x + dx, y - 2, SAWN);
    for (let dx = -3; dx <= 2; dx++) put(out, x + dx, y - 1, dx === -3 || dx === 2 ? POLE : PLANK);
    for (let dx = -3; dx <= 2; dx++) put(out, x + dx, y, POLE);
  }

  /** Highest pixel near column `x`: a pole by a wall climbs as high as the wall, not higher. */
  private localTop(x: number): number {
    let top = 0;
    for (let dx = -2; dx <= 2; dx++) {
      const c = x + dx;
      if (c >= this.west && c < this.east) top = Math.max(top, this.columnTop[c]!);
    }
    return top;
  }

  /** The poles of a scaffolding `reach` pixels high, standing one pixel out from the walls. */
  poles(reach: number): Pole[] {
    const poles: Pole[] = [];
    const add = (x: number): void => {
      if (x < 0 || x >= this.sprite.width) return;
      const length = Math.round(Math.min(reach, this.localTop(x) + 1));
      if (length >= 2) poles.push({ x, foot: Math.floor(this.ground(x)) + 1, length });
    };
    const along = (from: number, to: number): void => {
      const n = Math.max(1, Math.round(Math.abs(to - from) / POLE_STEP));
      for (let i = 1; i < n; i++) add(Math.round(from + ((to - from) * i) / n));
    };
    add(this.west - 1);
    along(this.south - 1, this.west - 1);
    add(this.south - 1);
    add(this.south);
    along(this.south, this.east);
    add(this.east);
    return poles;
  }
}

function put(out: Image, x: number, y: number, [r, g, b]: [number, number, number]): void {
  if (x < 0 || y < 0 || x >= out.width || y >= out.height) return;
  const i = (y * out.width + x) * 4;
  out.data[i] = r;
  out.data[i + 1] = g;
  out.data[i + 2] = b;
  out.data[i + 3] = 255;
}

function drawPole(out: Image, pole: Pole): void {
  for (let h = 0; h < pole.length; h++) put(out, pole.x, pole.foot - h, POLE);
}

/** Floors of planks between neighbouring poles of the same wall, every LEVEL pixels. */
function drawPlanks(out: Image, poles: Pole[]): void {
  const front = [...poles].sort((a, b) => a.x - b.x);
  for (let i = 0; i + 1 < front.length; i++) {
    const a = front[i]!;
    const b = front[i + 1]!;
    if (b.x - a.x <= 1) continue;
    const reach = Math.min(a.length, b.length);
    for (let level = LEVEL - 1; level < reach - 1; level += LEVEL) {
      for (let x = a.x + 1; x < b.x; x++) {
        const t = (x - a.x) / (b.x - a.x);
        const foot = Math.round(a.foot + (b.foot - a.foot) * t);
        put(out, x, foot - level, PLANK);
      }
    }
  }
}
