import { ORIGIN_X, TILE_HW, WORLD_H, WORLD_W } from '../game/constants';
import { BUILDINGS, FORESTS, buildingRect, forestRect, forestStage, rectCenterX, rectCenterY, variantOf, type Placement } from '../game/defs';
import { findBuilding, type Game } from '../game/game';
import { frontDepth, tileX, tileY, worldX, worldY } from '../game/iso';
import { SCENERY_BY_SPRITE, type SceneryDef } from '../game/scenery';
import { buildingIssue } from '../game/status';
import type { Building, BuildingKind, Forest, Rect, Villager } from '../game/types';
import type { Camera } from './camera';
import { FieldLooks } from './fields';
import { PALETTE, rgb } from './palette';
import { context, newCanvas, type Sprite, type SpriteSet } from './sprites';

export type Selection = { type: 'building'; id: number } | { type: 'forest'; id: number } | null;

export interface Ghost {
  kind: BuildingKind;
  variant: number;
  x: number;
  y: number;
  ok: boolean;
}

export interface Overlay {
  selection: Selection;
  ghost: Ghost | null;
  /** Paints every footprint over its sprite, to check a new sprite's anchor (`?debug`). */
  debug: boolean;
}

/** A vertical slice of a standing sprite, one lattice column wide, with its own painter's depth. */
interface Strip {
  /** Left edge inside the sprite, and in the world. */
  sx: number;
  wx: number;
  width: number;
  depth: number;
}

/** Something that stands on the ground and can hide a villager: a building or a forest. */
interface Solid {
  rect: Rect;
  /** World pixel of the sprite's top-left corner. */
  wx: number;
  wy: number;
  width: number;
  height: number;
  strips: Strip[];
  // Chosen each frame:
  image: CanvasImageSource | null;
  /** First visible row of the sprite: rows above it are not built yet. */
  top: number;
}

interface Item {
  depth: number;
  solid: Solid | null;
  strip: Strip | null;
  villager: Villager | null;
}

interface Animated {
  def: SceneryDef;
  wx: number;
  wy: number;
}

const SURROUND = PALETTE.grassDark;
const SHIRT_IDLE = PALETTE.white;
const SHIRT_BUILDER = PALETTE.orange;
const SHIRT_WOODCUTTER = PALETTE.red;
const SHIRT_FARMER = PALETTE.blue;

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly ground = newCanvas(WORLD_W, WORLD_H);
  private readonly fields: FieldLooks;
  private animated: Animated[] = [];
  private readonly solids = new Map<number, Solid>();
  private solidsVersion = -1;
  private solidsGame: Game | null = null;
  /** Draw list of the frame, and the pool its entries are recycled from. */
  private readonly order: Item[] = [];
  private readonly pool: Item[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly sprites: SpriteSet,
  ) {
    this.ctx = context(canvas);
    this.fields = new FieldLooks(sprites.get(BUILDINGS.champ.variants[0]!.sprite));
  }

  /** Paints the ground of a (new or reopened) game once: grass, flowers and all the still scenery. */
  setGame(game: Game): void {
    const ctx = context(this.ground);
    const image = ctx.createImageData(WORLD_W, WORLD_H);
    const grass = rgb(PALETTE.grass);
    const tuft = rgb(PALETTE.grassMid);
    const flower = rgb(PALETTE.cream);
    const seed = game.state.seed | 0;
    for (let y = 0; y < WORLD_H; y++) {
      for (let x = 0; x < WORLD_W; x++) {
        let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        const roll = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
        const c = roll < 0.003 ? tuft : roll < 0.0038 ? flower : grass;
        const i = (y * WORLD_W + x) * 4;
        image.data[i] = c[0];
        image.data[i + 1] = c[1];
        image.data[i + 2] = c[2];
        image.data[i + 3] = 255;
      }
    }
    ctx.putImageData(image, 0, 0);

    this.animated = [];
    for (const item of game.state.scenery) {
      const def = SCENERY_BY_SPRITE.get(item.sprite);
      const shape = game.shapes.get(item.sprite);
      if (!def || !shape) continue;
      const wx = worldX(item.x, item.y) - shape.ax;
      const wy = worldY(item.x, item.y) - shape.ay;
      if (def.frames) this.animated.push({ def, wx, wy });
      else ctx.drawImage(this.sprites.get(def.sprite).image, wx, wy);
    }
    this.solidsGame = null;
  }

  draw(game: Game, camera: Camera, overlay: Overlay, seconds: number): void {
    const ctx = this.ctx;
    const zoom = camera.zoom;
    const ox = camera.offsetX();
    const oy = camera.offsetY();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = SURROUND;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Visible part of the world, in art pixels.
    const x0 = Math.max(0, Math.floor(-ox / zoom));
    const y0 = Math.max(0, Math.floor(-oy / zoom));
    const x1 = Math.min(WORLD_W, Math.ceil((this.canvas.width - ox) / zoom));
    const y1 = Math.min(WORLD_H, Math.ceil((this.canvas.height - oy) / zoom));
    if (x1 <= x0 || y1 <= y0) return;

    ctx.setTransform(zoom, 0, 0, zoom, ox, oy);
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_W, WORLD_H);
    ctx.clip();

    ctx.drawImage(this.ground, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    for (const a of this.animated) {
      const frames = a.def.frames!;
      const frame = frames[Math.floor(seconds * (a.def.fps ?? 6)) % frames.length]!;
      ctx.drawImage(this.sprites.get(frame).image, a.wx, a.wy);
    }

    this.syncSolids(game);
    this.drawGroundLayer(game, overlay);
    this.drawStanding(game, seconds, x0, y0, x1, y1);
    this.drawTopLayer(game, overlay, seconds);
    ctx.restore();
  }

  // --- Ground layer: fields, foundations, highlights ------------------------------------------------

  private drawGroundLayer(game: Game, overlay: Overlay): void {
    const ctx = this.ctx;
    const state = game.state;
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      const v = variantOf(b);
      const r = buildingRect(b);
      if (def.walkable) {
        const progress = def.buildWork > 0 ? b.work / def.buildWork : 1;
        ctx.drawImage(this.fields.of(b, progress), worldX(r.x + r.w, r.y + r.h) - v.ax, worldY(r.x + r.w, r.y + r.h) - v.ay);
      } else if (!b.built && !v.siteFrames) {
        this.fillRect(r, PALETTE.sand);
      }
    }

    const selected = overlay.selection;
    if (selected?.type === 'building') {
      const b = findBuilding(state, selected.id);
      if (b) {
        this.halo(buildingRect(b));
        if (BUILDINGS[b.kind].radius > 0) this.ring(buildingRect(b), BUILDINGS[b.kind].radius);
        if (b.kind === 'champ') this.farmRings(game);
      }
    } else if (selected?.type === 'forest') {
      const f = state.forests.find((x) => x.id === selected.id);
      if (f) this.halo(forestRect(f));
    }

    const ghost = overlay.ghost;
    if (ghost) {
      const r = buildingRect(ghost);
      for (let y = r.y; y < r.y + r.h; y++) {
        for (let x = r.x; x < r.x + r.w; x++) {
          this.fillTile(x, y, game.grid.isBuildable(x, y) ? 'rgba(255, 255, 255, 0.6)' : 'rgba(237, 28, 36, 0.75)');
        }
      }
      if (BUILDINGS[ghost.kind].radius > 0) this.ring(r, BUILDINGS[ghost.kind].radius);
      if (ghost.kind === 'champ') this.farmRings(game);
    }
  }

  /** Lights the footprint and the tiles around it: enough to show through whatever stands there. */
  private halo(r: Rect): void {
    this.fillRect({ x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2 }, 'rgba(255, 255, 255, 0.5)');
  }

  private farmRings(game: Game): void {
    for (const b of game.state.buildings) if (b.kind === 'ferme') this.ring(buildingRect(b), BUILDINGS.ferme.radius);
  }

  private fillTile(x: number, y: number, colour: string): void {
    const ctx = this.ctx;
    const sx = worldX(x, y);
    const sy = worldY(x, y);
    ctx.fillStyle = colour;
    ctx.fillRect(sx - 1, sy, 2, 1);
    ctx.fillRect(sx - 3, sy + 1, 6, 2);
    ctx.fillRect(sx - 1, sy + 3, 2, 1);
  }

  private fillRect(r: Rect, colour: string): void {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) this.fillTile(x, y, colour);
  }

  /** Dotted circle (an ellipse on screen) at `radius` tiles from the centre of a footprint. */
  private ring(r: Rect, radius: number): void {
    const ctx = this.ctx;
    const cx = rectCenterX(r);
    const cy = rectCenterY(r);
    const dots = Math.ceil(radius * 9);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (let i = 0; i < dots; i++) {
      const a = (i / dots) * Math.PI * 2;
      const tx = cx + Math.cos(a) * radius;
      const ty = cy + Math.sin(a) * radius;
      ctx.fillRect(Math.round(worldX(tx, ty)), Math.round(worldY(tx, ty)), 1, 1);
    }
  }

  // --- Standing objects and villagers, back to front ----------------------------------------------

  private syncSolids(game: Game): void {
    if (this.solidsGame === game && this.solidsVersion === game.grid.version) return;
    this.solidsGame = game;
    this.solidsVersion = game.grid.version;
    this.solids.clear();
    for (const b of game.state.buildings) {
      if (BUILDINGS[b.kind].walkable) continue;
      this.solids.set(b.id, this.solid(buildingRect(b), variantOf(b)));
    }
    for (const f of game.state.forests) this.solids.set(f.id, this.solid(forestRect(f), FORESTS[f.variant]!));
  }

  private solid(rect: Rect, placement: Placement): Solid {
    const sprite = this.sprites.get(placement.sprite);
    const x1 = rect.x + rect.w;
    const y1 = rect.y + rect.h;
    const wx = worldX(x1, y1) - placement.ax;
    const wy = worldY(x1, y1) - placement.ay;
    const strips: Strip[] = [];
    const first = Math.floor((wx - ORIGIN_X) / TILE_HW);
    const last = Math.floor((wx + sprite.width - 1 - ORIGIN_X) / TILE_HW);
    for (let column = first; column <= last; column++) {
      const left = Math.max(wx, ORIGIN_X + column * TILE_HW);
      const right = Math.min(wx + sprite.width, ORIGIN_X + (column + 1) * TILE_HW);
      strips.push({ sx: left - wx, wx: left, width: right - left, depth: frontDepth(x1, y1, column + 0.5) });
    }
    return { rect, wx, wy, width: sprite.width, height: sprite.height, strips, image: null, top: 0 };
  }

  private buildingImage(game: Game, b: Building, solid: Solid, seconds: number): void {
    const def = BUILDINGS[b.kind];
    const v = variantOf(b);
    solid.top = 0;
    if (b.built) {
      const busy = v.workFrames && game.state.villagers.some((w) => w.working && w.job.kind === 'work' && w.job.target === b.id);
      // The saw only turns while someone is cutting: the frames loop at the pace of the wood coming in.
      const key = v.workFrames && (busy || this.anyoneCarryingTo(game, b)) ? v.workFrames[Math.floor(seconds * 8) % v.workFrames.length]! : v.sprite;
      solid.image = this.sprites.get(key).image;
      return;
    }
    const progress = Math.min(1, b.work / def.buildWork);
    if (v.siteFrames) {
      solid.image = this.sprites.get(v.siteFrames[Math.min(v.siteFrames.length - 1, Math.floor(progress * v.siteFrames.length))]!).image;
      return;
    }
    // No drawn construction frames: the walls rise from the ground, one pixel row at a time.
    solid.image = this.sprites.get(v.sprite).image;
    solid.top = solid.height - Math.round(progress * solid.height);
  }

  private anyoneCarryingTo(game: Game, b: Building): boolean {
    return game.state.villagers.some((w) => w.carry > 0 && w.job.kind === 'work' && w.job.target === b.id);
  }

  private push(depth: number, solid: Solid | null, strip: Strip | null, villager: Villager | null): void {
    let item = this.pool[this.order.length];
    if (!item) {
      item = { depth: 0, solid: null, strip: null, villager: null };
      this.pool.push(item);
    }
    item.depth = depth;
    item.solid = solid;
    item.strip = strip;
    item.villager = villager;
    this.order.push(item);
  }

  private drawStanding(game: Game, seconds: number, x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    const state = game.state;
    this.order.length = 0;

    const visible = (s: Solid): boolean => s.wx < x1 && s.wx + s.width > x0 && s.wy < y1 && s.wy + s.height > y0;
    for (const b of state.buildings) {
      const solid = this.solids.get(b.id);
      if (!solid || !visible(solid)) continue;
      this.buildingImage(game, b, solid, seconds);
      for (const strip of solid.strips) this.push(strip.depth, solid, strip, null);
    }
    for (const f of state.forests) {
      const solid = this.solids.get(f.id);
      if (!solid || !visible(solid)) continue;
      solid.image = this.sprites.get(FORESTS[f.variant]!.stages[forestStage(f)]!).image;
      solid.top = 0;
      for (const strip of solid.strips) this.push(strip.depth, solid, strip, null);
    }
    for (const v of state.villagers) this.push(v.x + v.y, null, null, v);

    // At equal depth a villager stands on the front edge: it is painted after the strip.
    this.order.sort((a, b) => a.depth - b.depth || Number(a.villager !== null) - Number(b.villager !== null));

    for (const item of this.order) {
      if (item.villager) {
        this.drawVillager(game, item.villager, seconds);
        continue;
      }
      const solid = item.solid!;
      const strip = item.strip!;
      const rows = solid.height - solid.top;
      if (rows <= 0 || !solid.image) continue;
      ctx.drawImage(solid.image, strip.sx, solid.top, strip.width, rows, strip.wx, solid.wy + solid.top, strip.width, rows);
    }
  }

  /**
   * A villager is the art's own little figure (see the workers painted in scierie/chantier-*.png):
   * one pixel of head on two pixels of clothes, the colour of which tells the job.
   */
  private drawVillager(game: Game, v: Villager, seconds: number): void {
    const ctx = this.ctx;
    const px = Math.round(worldX(v.x, v.y));
    const py = Math.round(worldY(v.x, v.y));
    let shirt: string = SHIRT_IDLE;
    if (v.job.kind === 'build') shirt = SHIRT_BUILDER;
    else if (v.job.kind === 'work') shirt = findBuilding(game.state, v.job.target)?.kind === 'ferme' ? SHIRT_FARMER : SHIRT_WOODCUTTER;

    ctx.fillStyle = shirt;
    ctx.fillRect(px, py - 2, 1, 2);
    ctx.fillStyle = PALETTE.skin;
    ctx.fillRect(px, py - 3, 1, 1);
    const beat = Math.floor(seconds * 6 + v.id) & 1;
    if (v.path.length > 0 && beat) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(px, py - 1, 1, 1);
    }
    if (v.carry > 0) {
      ctx.fillStyle = v.carryKind === 'wood' ? PALETTE.bark : PALETTE.wheat;
      ctx.fillRect(px, py - 4, 1, 1);
    }
    if (v.working) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(px + 1, py - (beat ? 3 : 2), 1, 1);
    }
  }

  // --- Top layer: what must never be hidden --------------------------------------------------------

  private drawTopLayer(game: Game, overlay: Overlay, seconds: number): void {
    const ctx = this.ctx;
    const ghost = overlay.ghost;
    if (ghost) {
      const v = variantOf(ghost);
      const r = buildingRect(ghost);
      ctx.globalAlpha = ghost.ok ? 0.8 : 0.45;
      ctx.drawImage(this.sprites.get(v.sprite).image, worldX(r.x + r.w, r.y + r.h) - v.ax, worldY(r.x + r.w, r.y + r.h) - v.ay);
      ctx.globalAlpha = 1;
    }
    this.markReach(game, overlay);
    if (overlay.debug) {
      for (const b of game.state.buildings) this.fillRect(buildingRect(b), 'rgba(255, 0, 255, 0.4)');
      for (const f of game.state.forests) this.fillRect(forestRect(f), 'rgba(255, 0, 255, 0.4)');
    }
    if (Math.floor(seconds * 2) % 4 === 3) return;
    for (const b of game.state.buildings) {
      if (!buildingIssue(game, b)?.urgent) continue;
      const v = variantOf(b);
      const r = buildingRect(b);
      const top = BUILDINGS[b.kind].walkable ? worldY(rectCenterX(r), rectCenterY(r)) - 9 : worldY(r.x + r.w, r.y + r.h) - v.ay - 8;
      this.alert(Math.round(worldX(rectCenterX(r), rectCenterY(r))) - 2, Math.round(top));
    }
  }

  /** Points at the forests a sawmill reaches, or the fields a farm reaches (placed or about to be). */
  private markReach(game: Game, overlay: Overlay): void {
    const state = game.state;
    const selected = overlay.selection?.type === 'building' ? findBuilding(state, overlay.selection.id) : undefined;
    const source = overlay.ghost ?? selected;
    if (!source || (source.kind !== 'scierie' && source.kind !== 'ferme')) return;
    const origin = buildingRect(source);
    const radius = BUILDINGS[source.kind].radius;
    const reaches = (r: Rect): boolean => Math.hypot(rectCenterX(r) - rectCenterX(origin), rectCenterY(r) - rectCenterY(origin)) <= radius;
    const ctx = this.ctx;
    ctx.fillStyle = PALETTE.white;
    const mark = (r: Rect, top: number): void => {
      const x = Math.round(worldX(rectCenterX(r), rectCenterY(r)));
      ctx.fillRect(x - 2, top - 4, 5, 1);
      ctx.fillRect(x - 1, top - 3, 3, 1);
      ctx.fillRect(x, top - 2, 1, 1);
    };
    if (source.kind === 'scierie') {
      for (const f of state.forests) {
        const r = forestRect(f);
        if (reaches(r)) mark(r, worldY(r.x + r.w, r.y + r.h) - FORESTS[f.variant]!.ay + 6);
      }
    } else {
      for (const b of state.buildings) {
        const r = buildingRect(b);
        if (b.kind === 'champ' && reaches(r)) mark(r, Math.round(worldY(rectCenterX(r), rectCenterY(r))));
      }
    }
  }

  /** A 5x7 warning sign. */
  private alert(x: number, y: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = PALETTE.red;
    ctx.fillRect(x + 1, y, 3, 7);
    ctx.fillRect(x, y + 1, 5, 5);
    ctx.fillStyle = PALETTE.white;
    ctx.fillRect(x + 2, y + 1, 1, 3);
    ctx.fillRect(x + 2, y + 5, 1, 1);
  }

  // --- Picking -------------------------------------------------------------------------------------

  /** What is drawn under a world pixel: the front-most building or forest whose own pixels are hit. */
  pick(game: Game, wx: number, wy: number): Selection {
    this.syncSolids(game);
    const state = game.state;
    const px = Math.floor(wx);
    const py = Math.floor(wy);
    const column = (wx - ORIGIN_X) / TILE_HW;
    let best: Selection = null;
    let bestDepth = -Infinity;
    const hit = (solid: Solid | undefined, sprite: Sprite): number => {
      if (!solid) return -Infinity;
      const lx = px - solid.wx;
      const ly = py - solid.wy;
      if (lx < 0 || ly < 0 || lx >= sprite.width || ly >= sprite.height || sprite.alpha[ly * sprite.width + lx] === 0) return -Infinity;
      return frontDepth(solid.rect.x + solid.rect.w, solid.rect.y + solid.rect.h, column);
    };
    for (const b of state.buildings) {
      if (BUILDINGS[b.kind].walkable) continue;
      const depth = hit(this.solids.get(b.id), this.sprites.get(variantOf(b).sprite));
      if (depth > bestDepth) {
        bestDepth = depth;
        best = { type: 'building', id: b.id };
      }
    }
    for (const f of state.forests) {
      const depth = hit(this.solids.get(f.id), this.sprites.get(this.forestSprite(f)));
      if (depth > bestDepth) {
        bestDepth = depth;
        best = { type: 'forest', id: f.id };
      }
    }
    if (best) return best;

    // Nothing standing there: maybe a field, or the bare footprint of a site.
    const tx = Math.floor(tileX(wx, wy));
    const ty = Math.floor(tileY(wx, wy));
    for (const b of state.buildings) {
      const r = buildingRect(b);
      if (tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h) return { type: 'building', id: b.id };
    }
    return null;
  }

  private forestSprite(f: Forest): string {
    return FORESTS[f.variant]!.stages[forestStage(f)]!;
  }
}
