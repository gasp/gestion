import { PALETTE } from '../render/palette';
import { context, newCanvas } from '../render/sprites';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Writes text only when it changed, so the interface can be refreshed every frame for free. */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export function setClass(node: HTMLElement, name: string, on: boolean): void {
  if (node.classList.contains(name) !== on) node.classList.toggle(name, on);
}

/**
 * Shows a pixel-art canvas at about `cssScale` CSS pixels per art pixel, rounded so that one art
 * pixel is a whole number of device pixels (the interface follows the same rule as the map).
 */
export function pixelSize(canvas: HTMLCanvasElement, cssScale: number): void {
  const ratio = window.devicePixelRatio || 1;
  const scale = Math.max(1, Math.round(cssScale * ratio)) / ratio;
  canvas.style.width = `${canvas.width * scale}px`;
  canvas.style.height = `${canvas.height * scale}px`;
  canvas.classList.add('pixel');
}

export function copyOf(image: HTMLCanvasElement, cssScale: number): HTMLCanvasElement {
  const canvas = newCanvas(image.width, image.height);
  context(canvas).drawImage(image, 0, 0);
  pixelSize(canvas, cssScale);
  return canvas;
}

const ICONS = {
  wood: {
    colours: { a: PALETTE.bark, b: PALETTE.soilDark, c: PALETTE.soil },
    rows: ['..aaaaa.', '.acbbbba', '.cacbbba', '.acbbbba', '..aaaaa.'],
  },
  food: {
    colours: { a: PALETTE.soilDark, b: PALETTE.soil, c: PALETTE.cream },
    rows: ['..aaaa..', '.abbbba.', 'abcbcbba', 'abbbbbba', '.aaaaaa.'],
  },
  people: {
    colours: { s: PALETTE.skin, b: PALETTE.blue },
    rows: ['..ss..', '..ss..', '.bbbb.', '.bbbb.', '.bbbb.'],
  },
  day: {
    colours: { y: PALETTE.wheat, o: PALETTE.orange },
    rows: ['..o..', '.yyy.', 'oyyyo', '.yyy.', '..o..'],
  },
} as const;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName, cssScale = 3): HTMLCanvasElement {
  const { rows, colours } = ICONS[name];
  const canvas = newCanvas(rows[0].length, rows.length);
  const ctx = context(canvas);
  rows.forEach((row, y) => {
    [...row].forEach((letter, x) => {
      const colour = (colours as Record<string, string>)[letter];
      if (!colour) return;
      ctx.fillStyle = colour;
      ctx.fillRect(x, y, 1, 1);
    });
  });
  pixelSize(canvas, cssScale);
  return canvas;
}

/** A square of one colour, used as the legend of the villagers' clothes. */
export function swatch(colour: string): HTMLSpanElement {
  const node = el('span', 'swatch');
  node.style.background = colour;
  return node;
}
