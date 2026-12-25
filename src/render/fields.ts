import type { Building } from '../game/types';
import { PALETTE, rgb } from './palette';
import { context, newCanvas, type Sprite } from './sprites';

/** 4x4 ordered-dither thresholds: crops come up (and are reaped) pixel by pixel, never by fading. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const LEVELS = 8;

type Look = 'none' | 'soil' | 'green' | 'ripe';

/**
 * The wheat field has a single sprite (ripe). Bare soil and young crop are the same pixels in the
 * soil and grass colours of the other field sprites, and every state in between is a dither of two.
 */
export class FieldLooks {
  private readonly looks = new Map<Look, Uint8ClampedArray>();
  private readonly cache = new Map<string, HTMLCanvasElement>();
  private readonly width: number;
  private readonly height: number;

  constructor(ripe: Sprite) {
    this.width = ripe.width;
    this.height = ripe.height;
    const source = context(ripe.image).getImageData(0, 0, ripe.width, ripe.height).data;
    const light = rgb(PALETTE.sand);
    const recolour = (lightTo: string, darkTo: string): Uint8ClampedArray => {
      const out = new Uint8ClampedArray(source);
      const a = rgb(lightTo);
      const b = rgb(darkTo);
      for (let i = 0; i < out.length; i += 4) {
        if (out[i + 3] === 0) continue;
        // The sprite's dark stripes take the dark colour; the light ones and the pale specks the light.
        const isDark = source[i]! < light[0] - 8;
        const c = isDark ? b : a;
        out[i] = c[0];
        out[i + 1] = c[1];
        out[i + 2] = c[2];
      }
      return out;
    };
    this.looks.set('ripe', source);
    this.looks.set('soil', recolour(PALETTE.soil, PALETTE.soilDark));
    this.looks.set('green', recolour(PALETTE.grassMid, PALETTE.grassDark));
    this.looks.set('none', new Uint8ClampedArray(source.length));
  }

  /** The picture of a field in its current state. */
  of(field: Building, siteProgress: number): HTMLCanvasElement {
    if (!field.built) return this.mix('none', 'soil', siteProgress);
    if (field.harvest > 0) return this.mix('ripe', 'soil', field.harvest);
    if (field.growth < 0.5) return this.mix('soil', 'green', field.growth * 2);
    return this.mix('green', 'ripe', field.growth * 2 - 1);
  }

  private mix(from: Look, to: Look, amount: number): HTMLCanvasElement {
    const level = Math.max(0, Math.min(LEVELS, Math.round(amount * LEVELS)));
    const key = `${from}>${to}@${level}`;
    let canvas = this.cache.get(key);
    if (canvas) return canvas;
    const a = this.looks.get(from)!;
    const b = this.looks.get(to)!;
    const out = new ImageData(this.width, this.height);
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const i = (y * this.width + x) * 4;
        const src = BAYER[(y & 3) * 4 + (x & 3)]! < level * 2 ? b : a;
        out.data[i] = src[i]!;
        out.data[i + 1] = src[i + 1]!;
        out.data[i + 2] = src[i + 2]!;
        out.data[i + 3] = src[i + 3]!;
      }
    }
    canvas = newCanvas(this.width, this.height);
    context(canvas).putImageData(out, 0, 0);
    this.cache.set(key, canvas);
    return canvas;
  }
}
