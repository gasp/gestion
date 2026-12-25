import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { computeShapes, type Pixels, type SceneryShape } from '../../src/game/scenery';

/** Minimal PNG reader (8-bit, non-interlaced), enough for the game's sprites; always answers RGBA. */
export function decodePng(file: string): Pixels {
  const buf = readFileSync(file);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  let palette: Buffer | undefined;
  let alpha: Buffer | undefined;
  const chunks: Buffer[] = [];
  while (pos < buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      colorType = body[9]!;
      if (body[8] !== 8 || body[12] !== 0) throw new Error(`${file}: only 8-bit non-interlaced PNG is supported`);
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') alpha = body;
    else if (type === 'IDAT') chunks.push(body);
    else if (type === 'IEND') break;
    pos += 12 + length;
  }
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colorType];
  if (!channels) throw new Error(`${file}: unsupported colour type ${colorType}`);

  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = y * (stride + 1) + 1;
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? rows[y * stride + i - channels]! : 0;
      const up = y > 0 ? rows[(y - 1) * stride + i]! : 0;
      const upLeft = y > 0 && i >= channels ? rows[(y - 1) * stride + i - channels]! : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      rows[y * stride + i] = (raw[line + i]! + predicted) & 255;
    }
  }

  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    let r = rows[s]!;
    let g = r;
    let b = r;
    let a = 255;
    if (colorType === 2 || colorType === 6) {
      g = rows[s + 1]!;
      b = rows[s + 2]!;
      if (colorType === 6) a = rows[s + 3]!;
    } else if (colorType === 4) a = rows[s + 1]!;
    else if (colorType === 3) {
      const index = r;
      r = palette![index * 3]!;
      g = palette![index * 3 + 1]!;
      b = palette![index * 3 + 2]!;
      a = alpha && index < alpha.length ? alpha[index]! : 255;
    }
    data.set([r, g, b, a], i * 4);
  }
  return { width, height, data };
}

export function spriteFile(key: string): string {
  return `assets/sprites/${key}.png`;
}

let cached: Map<string, SceneryShape> | undefined;

/** The scenery footprints measured on the real PNGs, exactly as the browser computes them. */
export function realShapes(): Map<string, SceneryShape> {
  cached ??= computeShapes((key) => decodePng(spriteFile(key)));
  return cached;
}
