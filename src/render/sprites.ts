import type { Image } from './scaffold';
import type { Pixels } from '../game/scenery';

// Only what the game shows is bundled; the fan-art towns and the collision masks stay in the repo.
const urls = import.meta.glob<string>(
  [
    '/assets/sprites/building/*.png',
    '/assets/sprites/church/*.png',
    '/assets/sprites/house/*.png',
    '/assets/sprites/scierie/*.png',
    '/assets/sprites/tree/*.png',
    '/assets/sprites/elementdecord/**/*.png',
    '/assets/sprites/marche/*.png',
    '/assets/sprites/universite/*.png',
    '/assets/sprites/ville/{est,saintdenisdauthou,montligeon,motte}/*.png',
    '!**/ville_mask.png',
  ],
  { eager: true, query: '?url', import: 'default' },
);

export interface Sprite {
  key: string;
  /** The PNG, pixel for pixel. */
  image: HTMLCanvasElement;
  width: number;
  height: number;
  /** Opacity of each pixel, row by row: used to click on what is actually drawn. */
  alpha: Uint8Array;
}

export class SpriteSet {
  private readonly sprites = new Map<string, Sprite>();
  private readonly pixels = new Map<string, Pixels>();

  add(sprite: Sprite, pixels: Pixels): void {
    this.sprites.set(sprite.key, sprite);
    this.pixels.set(sprite.key, pixels);
  }

  /** Files a picture made by the game itself (a construction stage) next to the loaded ones. */
  addImage(key: string, pixels: Image): void {
    const image = newCanvas(pixels.width, pixels.height);
    context(image).putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0);
    const alpha = new Uint8Array(pixels.width * pixels.height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = pixels.data[i * 4 + 3]!;
    this.sprites.set(key, { key, image, width: pixels.width, height: pixels.height, alpha });
  }

  get(key: string): Sprite {
    const sprite = this.sprites.get(key);
    if (!sprite) throw new Error(`Sprite inconnu : ${key}`);
    return sprite;
  }

  /** Raw RGBA of a loaded sprite (kept only until the scenery footprints are measured). */
  rgba(key: string): Pixels | undefined {
    return this.pixels.get(key);
  }

  forgetPixels(): void {
    this.pixels.clear();
  }
}

export function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('Canvas 2D indisponible');
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

async function loadOne(key: string): Promise<{ sprite: Sprite; pixels: Pixels }> {
  const url = urls[`/assets/sprites/${key}.png`];
  if (!url) throw new Error(`Image absente du jeu : assets/sprites/${key}.png`);
  const img = new Image();
  img.src = url;
  await img.decode();
  const image = newCanvas(img.naturalWidth, img.naturalHeight);
  const ctx = context(image);
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, image.width, image.height);
  const alpha = new Uint8Array(image.width * image.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data.data[i * 4 + 3]!;
  return { sprite: { key, image, width: image.width, height: image.height, alpha }, pixels: data };
}

export async function loadSprites(keys: readonly string[]): Promise<SpriteSet> {
  const set = new SpriteSet();
  const loaded = await Promise.all([...new Set(keys)].map(loadOne));
  for (const { sprite, pixels } of loaded) set.add(sprite, pixels);
  return set;
}
