/** What `tools/decompose.py` writes into `public/`, and how the viewer reads it. */

export interface Asset {
  fichier: string;
  categorie: string;
  /** Width and height in map pixels. */
  l: number;
  h: number;
  /** Painted pixels. */
  pixels: number;
  occurrences: number;
  /** Top-left corner of each placement. */
  positions: [number, number][];
  /** Share of loud colours and black, what the automatic off-style flag looks at. */
  insolite: number;
  titre?: string;
  /** The game sprite this asset was found as, relative to the repository. */
  jeu?: string;
  ressemblance?: number;
  /** True when the map shows the game sprite pixel for pixel: the asset is that very file. */
  exact?: boolean;
  /** Why the asset does not match the map's style. */
  horsStyle?: string;
  /** Set when a point of horsstyle.json decided the flag: what the automatic flag said (null: nothing). */
  horsStyleAuto?: string | null;
}

export interface ZoneInfo {
  zone: string;
  x: number;
  y: number;
  /** Placements whose centre lies in the zone. */
  placements: number;
  /** Bounding box of everything drawn in the zone, overhangs included. */
  emprise: [number, number, number, number];
}

export interface MapInfo {
  source: string;
  largeur: number;
  hauteur: number;
  emprise: [number, number, number, number];
  zone: number;
  apercu: { fichier: string; echelle: number };
  calques: string[];
  categories: Record<string, number>;
  zones: ZoneInfo[];
  placements: number;
  assets: number;
  /** sha1 of the horsstyle.json the map was cut with. */
  etiquettes?: string;
}

/** Placement number, asset id, x, y. A zone lists every placement that overlaps it. */
export type Placement = [number, string, number, number];

async function json<T>(path: string): Promise<T> {
  // Revalidated each time: a rebuild rewrites these files under the same names.
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return (await response.json()) as T;
}

export class MapData {
  private readonly zoneFiles = new Map<string, Promise<Placement[]>>();
  private readonly loadedZones = new Map<string, Placement[]>();
  private readonly images = new Map<string, Promise<HTMLImageElement>>();
  private readonly loadedImages = new Map<string, HTMLImageElement>();
  private readonly alphas = new Map<string, Uint8Array>();
  readonly zonesByName = new Map<string, ZoneInfo>();

  private constructor(
    readonly info: MapInfo,
    readonly assets: Record<string, Asset>,
  ) {
    for (const z of info.zones) this.zonesByName.set(z.zone, z);
  }

  static async load(): Promise<MapData> {
    const [info, catalogue] = await Promise.all([
      json<MapInfo>('carte.json'),
      json<{ assets: Record<string, Asset> }>('catalogue.json'),
    ]);
    return new MapData(info, catalogue.assets);
  }

  zoneAt(x: number, y: number): ZoneInfo | undefined {
    const size = this.info.zone;
    const name = `${String.fromCharCode(65 + Math.floor(x / size))}${Math.floor(y / size) + 1}`;
    return this.zonesByName.get(name);
  }

  placements(zone: string): Promise<Placement[]> {
    let file = this.zoneFiles.get(zone);
    if (!file) {
      file = json<{ placements: Placement[] }>(`zones/${zone}.json`).then((data) => {
        this.loadedZones.set(zone, data.placements);
        return data.placements;
      });
      this.zoneFiles.set(zone, file);
    }
    return file;
  }

  placementsNow(zone: string): Placement[] | undefined {
    return this.loadedZones.get(zone);
  }

  image(id: string): Promise<HTMLImageElement> {
    let image = this.images.get(id);
    if (!image) {
      const img = new Image();
      img.src = this.assets[id]!.fichier;
      image = img.decode().then(() => {
        this.loadedImages.set(id, img);
        return img;
      });
      this.images.set(id, image);
    }
    return image;
  }

  imageNow(id: string): HTMLImageElement | undefined {
    return this.loadedImages.get(id);
  }

  /** Whether the asset paints pixel (x, y) of its own image; false until its image is loaded. */
  paints(id: string, x: number, y: number): boolean {
    let alpha = this.alphas.get(id);
    if (!alpha) {
      const img = this.loadedImages.get(id);
      if (!img) return false;
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      const rgba = ctx.getImageData(0, 0, img.width, img.height).data;
      alpha = new Uint8Array(img.width * img.height);
      for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3]!;
      this.alphas.set(id, alpha);
    }
    const asset = this.assets[id]!;
    return x >= 0 && y >= 0 && x < asset.l && y < asset.h && alpha[y * asset.l + x]! > 0;
  }
}
