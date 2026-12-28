import type { MapData, Placement, ZoneInfo } from './donnees';

/** What to do with the assets flagged off-style. */
export type OffStyle = 'montrer' | 'surligner' | 'masquer';

export interface Filter {
  /** Categories left out of the map. */
  hidden: Set<string>;
  offStyle: OffStyle;
}

/** Zone pictures kept in memory at once (512 × 512 × 4 bytes each). */
const MAX_ZONES = 48;
const HIGHLIGHT = 'rgba(235, 25, 60, 0.6)';

/**
 * One canvas per zone, drawn from the zone's placements: the map is only ever shown as assets laid
 * on a zone, never as a ready-made picture. A zone is composed the first time it comes into view.
 */
export class ZoneCanvases {
  private readonly ready = new Map<string, { canvas: HTMLCanvasElement; version: number }>();
  private readonly composing = new Set<string>();
  private readonly failed = new Set<string>();
  private readonly tinted = new Map<string, HTMLCanvasElement>();
  private version = 0;

  constructor(
    private readonly data: MapData,
    readonly filter: Filter,
    private readonly onReady: () => void,
  ) {}

  /** Redraws every zone on its next use; the old pictures stay up until the new ones are ready. */
  invalidate(): void {
    this.version++;
  }

  shows(id: string): boolean {
    const asset = this.data.assets[id]!;
    return !this.filter.hidden.has(asset.categorie) && !(asset.horsStyle && this.filter.offStyle === 'masquer');
  }

  /** The zone's picture, composing it when missing or out of date; null until there is one. */
  get(zone: ZoneInfo): HTMLCanvasElement | null {
    const entry = this.ready.get(zone.zone);
    const stale = !entry || entry.version !== this.version;
    if (stale && !this.composing.has(zone.zone) && !this.failed.has(zone.zone)) void this.compose(zone);
    if (entry) {
      // Most recently used last, so that the first key is the one to drop.
      this.ready.delete(zone.zone);
      this.ready.set(zone.zone, entry);
    }
    return entry?.canvas ?? null;
  }

  private async compose(zone: ZoneInfo): Promise<void> {
    const version = this.version;
    this.composing.add(zone.zone);
    try {
      const placements = await this.data.placements(zone.zone);
      const shown = placements.filter(([, id]) => this.shows(id));
      await Promise.all(shown.map(([, id]) => this.data.image(id)));
      const size = this.data.info.zone;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d')!;
      for (const [, id, x, y] of shown) ctx.drawImage(this.picture(id), x - zone.x, y - zone.y);
      this.ready.delete(zone.zone);
      this.ready.set(zone.zone, { canvas, version });
      while (this.ready.size > MAX_ZONES) this.ready.delete(this.ready.keys().next().value!);
    } catch (error) {
      this.failed.add(zone.zone);
      console.error(`zone ${zone.zone}:`, error);
    } finally {
      this.composing.delete(zone.zone);
    }
    this.onReady();
  }

  private picture(id: string): CanvasImageSource {
    const img = this.data.imageNow(id)!;
    if (this.filter.offStyle !== 'surligner' || !this.data.assets[id]!.horsStyle) return img;
    let tinted = this.tinted.get(id);
    if (!tinted) {
      tinted = document.createElement('canvas');
      tinted.width = img.width;
      tinted.height = img.height;
      const ctx = tinted.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = HIGHLIGHT;
      ctx.fillRect(0, 0, img.width, img.height);
      this.tinted.set(id, tinted);
    }
    return tinted;
  }

  /** The topmost shown placement that paints map pixel (x, y), once its zone is loaded. */
  pick(x: number, y: number): Placement | null {
    const zone = this.data.zoneAt(x, y);
    const placements = zone && this.data.placementsNow(zone.zone);
    if (!placements) return null;
    for (let i = placements.length - 1; i >= 0; i--) {
      const placement = placements[i]!;
      const [, id, px, py] = placement;
      const asset = this.data.assets[id]!;
      if (x < px || y < py || x >= px + asset.l || y >= py + asset.h || !this.shows(id)) continue;
      if (this.data.paints(id, x - px, y - py)) return placement;
    }
    return null;
  }
}
