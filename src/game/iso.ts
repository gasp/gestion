import { ORIGIN_X, ORIGIN_Y, TILE_HH, TILE_HW } from './constants';

/**
 * Tile coordinates are continuous: integers are tile corners (the north corner of tile (x, y) is the
 * point (x, y)), so a tile's centre is (x + 0.5, y + 0.5). +x runs down-right on screen, +y down-left.
 */
export function worldX(tx: number, ty: number): number {
  return ORIGIN_X + (tx - ty) * TILE_HW;
}

export function worldY(tx: number, ty: number): number {
  return ORIGIN_Y + (tx + ty) * TILE_HH;
}

export function tileX(wx: number, wy: number): number {
  return ((wx - ORIGIN_X) / TILE_HW + (wy - ORIGIN_Y) / TILE_HH) / 2;
}

export function tileY(wx: number, wy: number): number {
  return ((wy - ORIGIN_Y) / TILE_HH - (wx - ORIGIN_X) / TILE_HW) / 2;
}

/**
 * Painter's-algorithm key of an object standing on the rectangle [x0, x1] x [y0, y1], for the screen
 * column `c` (c = x - y). It is the x + y of the front edge of the rectangle in that column, so a
 * point is in front of the object exactly when its own x + y is larger.
 */
export function frontDepth(x1: number, y1: number, c: number): number {
  return Math.min(2 * x1 - c, 2 * y1 + c);
}
