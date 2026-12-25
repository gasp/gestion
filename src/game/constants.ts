/**
 * The scale contract of the whole game.
 *
 * Everything is measured in ART PIXELS: one pixel of a PNG in assets/sprites is one unit, for every
 * sprite, and the renderer only ever multiplies that unit by a single integer zoom. The ground is a
 * 2:1 isometric lattice whose tile is an 8x4 px diamond (about 2.3 m), which makes a villager 3 px tall.
 */
export const TILE_HW = 4;
export const TILE_HH = 2;

/** The world is a rectangle of art pixels; the tile lattice is the smallest diamond that covers it. */
export const WORLD_W = 1440;
export const WORLD_H = 800;
export const GRID_N = WORLD_W / (2 * TILE_HW) + WORLD_H / (2 * TILE_HH);

/** World-pixel position of the north corner of tile (0, 0). */
export const ORIGIN_X = WORLD_W / 2;
export const ORIGIN_Y = WORLD_H / 2 - GRID_N * TILE_HH;

/** Fixed simulation step, in seconds. */
export const TICK = 1 / 20;
