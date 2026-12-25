import { ORIGIN_X, TILE_HW } from '../game/constants';
import type { Placement } from '../game/defs';
import { frontDepth, worldX, worldY } from '../game/iso';
import type { Rect } from '../game/types';

/** A vertical slice of a standing sprite, with the painter's depth of the ground under it. */
export interface Strip {
  /** Left edge inside the sprite, and in the world. */
  sx: number;
  wx: number;
  width: number;
  depth: number;
}

/**
 * Width of a slice, in art pixels. Half a tile's half-width: the depth of a slice is then never more
 * than a quarter of a tile off, well under the half tile that separates a wall from whoever stands
 * at its foot.
 */
export const STRIP_WIDTH = TILE_HW / 2;

/** World pixel of the top-left corner of a sprite whose footprint is `rect`. */
export function spriteOrigin(rect: Rect, placement: Placement): { wx: number; wy: number } {
  const x1 = rect.x + rect.w;
  const y1 = rect.y + rect.h;
  return { wx: worldX(x1, y1) - placement.ax, wy: worldY(x1, y1) - placement.ay };
}

/**
 * Cuts a sprite standing on `rect` into slices sorted like the ground they stand on. A villager is in
 * front of the object exactly when its own x + y exceeds the depth of the slice it overlaps, which is
 * what lets a single sort of slices and villagers paint every occlusion right.
 */
export function stripsFor(rect: Rect, placement: Placement, spriteWidth: number): Strip[] {
  const { wx } = spriteOrigin(rect, placement);
  const x1 = rect.x + rect.w;
  const y1 = rect.y + rect.h;
  const strips: Strip[] = [];
  const first = Math.floor((wx - ORIGIN_X) / STRIP_WIDTH);
  const last = Math.floor((wx + spriteWidth - 1 - ORIGIN_X) / STRIP_WIDTH);
  for (let column = first; column <= last; column++) {
    const left = Math.max(wx, ORIGIN_X + column * STRIP_WIDTH);
    const right = Math.min(wx + spriteWidth, ORIGIN_X + (column + 1) * STRIP_WIDTH);
    // Screen column of the slice's middle, in tiles (x - y).
    const c = ((column + 0.5) * STRIP_WIDTH) / TILE_HW;
    strips.push({ sx: left - wx, wx: left, width: right - left, depth: frontDepth(x1, y1, c) });
  }
  return strips;
}
