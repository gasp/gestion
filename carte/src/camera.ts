/**
 * The view on the map. `zoom` is the number of DEVICE pixels per map pixel. From one CSS pixel per
 * map pixel up it is a whole number, as in the game, so every pixel stays square and sharp; below
 * that, two overview levels shrink the map to find one's way around it.
 */
export class Camera {
  /** Map pixel shown at the centre of the screen. */
  cx: number;
  cy: number;
  zoom = 1;
  /** Size of the canvas in device pixels. */
  width = 1;
  height = 1;
  private levels: number[] = [1];
  private dpr = 1;

  constructor(
    private readonly bounds: [number, number, number, number],
  ) {
    this.cx = (bounds[0] + bounds[2]) / 2;
    this.cy = (bounds[1] + bounds[3]) / 2;
  }

  resize(width: number, height: number, devicePixelRatio: number): void {
    const hadSize = this.width > 1;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.dpr = devicePixelRatio;
    // 1 to 8 CSS pixels per map pixel, snapped to whole device pixels, as in the game.
    const steps = [1, 1.5, 2, 3, 4, 6, 8].map((s) => Math.max(1, Math.round(s * devicePixelRatio)));
    const overview = [0.25, 0.5].map((s) => s * devicePixelRatio).filter((z) => z < steps[0]!);
    this.levels = [...new Set([...overview, ...steps])].sort((a, b) => a - b);
    if (!hadSize || !this.levels.includes(this.zoom)) this.zoom = this.nearestLevel(2 * devicePixelRatio);
    this.clamp();
  }

  /** CSS pixels per map pixel, for display. */
  cssZoom(): number {
    return this.zoom / this.dpr;
  }

  /** True when one map pixel covers a whole number of device pixels. */
  sharp(): boolean {
    return Number.isInteger(this.zoom);
  }

  private nearestLevel(zoom: number): number {
    return this.levels.reduce((best, level) => (Math.abs(level - zoom) < Math.abs(best - zoom) ? level : best));
  }

  /** Device-pixel offset of the map origin, whole when the zoom is. */
  offsetX(): number {
    return Math.round(this.width / 2 - this.cx * this.zoom);
  }

  offsetY(): number {
    return Math.round(this.height / 2 - this.cy * this.zoom);
  }

  /** Device pixel to map pixel. */
  mapX(screenX: number): number {
    return (screenX - this.offsetX()) / this.zoom;
  }

  mapY(screenY: number): number {
    return (screenY - this.offsetY()) / this.zoom;
  }

  pan(dxDevice: number, dyDevice: number): void {
    this.cx -= dxDevice / this.zoom;
    this.cy -= dyDevice / this.zoom;
    this.clamp();
  }

  centreOn(x: number, y: number): void {
    this.cx = x;
    this.cy = y;
    this.clamp();
  }

  /** One zoom level in or out, keeping the map point under (screenX, screenY) where it is. */
  zoomBy(direction: number, screenX = this.width / 2, screenY = this.height / 2): void {
    const i = this.levels.indexOf(this.zoom);
    const next = this.levels[Math.max(0, Math.min(this.levels.length - 1, i + Math.sign(direction)))]!;
    if (next === this.zoom) return;
    const x = this.mapX(screenX);
    const y = this.mapY(screenY);
    this.zoom = next;
    this.cx = x - (screenX - this.width / 2) / next;
    this.cy = y - (screenY - this.height / 2) / next;
    this.clamp();
  }

  /** Jumps to the level closest to `cssZoom` CSS pixels per map pixel. */
  zoomTo(cssZoom: number): void {
    this.zoom = this.nearestLevel(cssZoom * this.dpr);
    this.clamp();
  }

  /** The centre stays over the map's footprint, so the map can never be lost off screen. */
  private clamp(): void {
    const [x0, y0, x1, y1] = this.bounds;
    this.cx = Math.max(x0, Math.min(x1, this.cx));
    this.cy = Math.max(y0, Math.min(y1, this.cy));
  }
}
