import { WORLD_H, WORLD_W } from '../game/constants';

/**
 * The view on the world. `zoom` is the number of DEVICE pixels per art pixel and is always an
 * integer: together with integer offsets, that is what keeps every sprite on one pixel grid.
 */
export class Camera {
  /** World pixel shown at the centre of the screen. */
  cx = WORLD_W / 2;
  cy = WORLD_H / 2;
  zoom = 1;
  /** Size of the canvas in device pixels. */
  width = 1;
  height = 1;
  private levels: number[] = [1];

  resize(width: number, height: number, devicePixelRatio: number): void {
    const hadSize = this.width > 1;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    // 1 to 8 CSS pixels per art pixel, snapped to whole device pixels.
    const steps = [1, 1.5, 2, 3, 4, 6, 8].map((s) => Math.max(1, Math.round(s * devicePixelRatio)));
    this.levels = [...new Set(steps)].sort((a, b) => a - b);
    if (!hadSize || !this.levels.includes(this.zoom)) this.zoom = this.nearestLevel(3 * devicePixelRatio);
    this.clamp();
  }

  private nearestLevel(zoom: number): number {
    return this.levels.reduce((best, level) => (Math.abs(level - zoom) < Math.abs(best - zoom) ? level : best));
  }

  /** Device-pixel offset of the world origin, always whole. */
  offsetX(): number {
    return Math.round(this.width / 2 - this.cx * this.zoom);
  }

  offsetY(): number {
    return Math.round(this.height / 2 - this.cy * this.zoom);
  }

  /** Device pixel to world pixel. */
  worldX(screenX: number): number {
    return (screenX - this.offsetX()) / this.zoom;
  }

  worldY(screenY: number): number {
    return (screenY - this.offsetY()) / this.zoom;
  }

  pan(dxDevice: number, dyDevice: number): void {
    this.cx -= dxDevice / this.zoom;
    this.cy -= dyDevice / this.zoom;
    this.clamp();
  }

  centreOn(wx: number, wy: number): void {
    this.cx = wx;
    this.cy = wy;
    this.clamp();
  }

  /** One zoom level in or out, keeping the world point under (screenX, screenY) where it is. */
  zoomBy(direction: number, screenX: number = this.width / 2, screenY: number = this.height / 2): void {
    const i = this.levels.indexOf(this.zoom);
    const next = this.levels[Math.max(0, Math.min(this.levels.length - 1, i + Math.sign(direction)))]!;
    if (next === this.zoom) return;
    const wx = this.worldX(screenX);
    const wy = this.worldY(screenY);
    this.zoom = next;
    this.cx = wx - (screenX - this.width / 2) / next;
    this.cy = wy - (screenY - this.height / 2) / next;
    this.clamp();
  }

  /** Jumps to the available level closest to `zoom` device pixels per art pixel. */
  zoomTo(zoom: number): void {
    this.zoom = this.nearestLevel(zoom);
    this.clamp();
  }

  /** The view may run past the map's edge by a third of a screen, so the interface never hides a corner. */
  private clamp(): void {
    const halfW = this.width / this.zoom / 2;
    const halfH = this.height / this.zoom / 2;
    const slackX = halfW * 0.66;
    const slackY = halfH * 0.66;
    this.cx = halfW - slackX >= WORLD_W / 2 ? WORLD_W / 2 : Math.max(halfW - slackX, Math.min(WORLD_W - halfW + slackX, this.cx));
    this.cy = halfH - slackY >= WORLD_H / 2 ? WORLD_H / 2 : Math.max(halfH - slackY, Math.min(WORLD_H - halfH + slackY, this.cy));
  }
}
