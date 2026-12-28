import { Camera } from './camera';
import { el, setText } from './dom';
import { MapData, type Asset, type Placement } from './donnees';
import { Editor, type Host } from './edition';
import './style.css';
import { ZoneCanvases, type OffStyle } from './zones';

const SURROUND = '#4a6b3a';
const DRAG_THRESHOLD = 5;
const WHEEL_STEP = 60;
const CATEGORIES: Record<string, string> = {
  sol: 'Sol',
  eau: 'Eau',
  route: 'Routes',
  champ: 'Champs',
  vegetation: 'Végétation',
  detail: 'Détails épars',
  paysage: 'Paysages mêlés',
  bati: 'Bâti',
  pierre: 'Pierre',
  maison: 'Maisons',
  decor: 'Décors',
  ville: 'Villes',
  divers: 'Divers',
  figure: 'Figures',
  panneau: 'Panneaux',
  ciel: 'Ciel',
  rempart: 'Rempart',
  train: 'Train',
  special: 'Lieux spéciaux',
};
const OFF_STYLE: [OffStyle, string][] = [
  ['montrer', 'montrer'],
  ['surligner', 'surligner'],
  ['masquer', 'masquer'],
];
const PAN_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  KeyA: [-1, 0],
  ArrowRight: [1, 0],
  KeyD: [1, 0],
  ArrowUp: [0, -1],
  KeyW: [0, -1],
  ArrowDown: [0, 1],
  KeyS: [0, 1],
};

const number = new Intl.NumberFormat('fr-FR');

class Viewer {
  private readonly canvas = el('canvas', 'map');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly camera: Camera;
  private readonly zones: ZoneCanvases;
  private dpr = 1;
  private dirty = true;
  private grid = false;
  private hover: Placement | null = null;
  private selected: string | null = null;
  private occurrence = 0;
  /** Pointer over the canvas, in device pixels. */
  private pointer: { x: number; y: number } | null = null;
  private drag: { id: number; x: number; y: number; moved: boolean } | null = null;
  private wheel = 0;
  private hashTimer = 0;
  private editor: Editor | null = null;
  /** The map pixel clicked to select the asset, where the editor puts its tag. */
  private pixel: [number, number] | null = null;

  private readonly where = el('div', 'where');
  private readonly tip = el('div', 'tip');
  private readonly panel = el('aside', 'card panel');
  private readonly minimap = el('canvas', 'minimap');
  private readonly overview = new Image();
  private readonly offButtons = new Map<OffStyle, HTMLButtonElement>();
  private readonly top = el('div', 'top');
  private readonly options = el('div', 'row');

  constructor(
    root: HTMLElement,
    private readonly data: MapData,
  ) {
    this.ctx = this.canvas.getContext('2d')!;
    this.camera = new Camera(data.info.emprise);
    this.zones = new ZoneCanvases(data, { hidden: new Set(), offStyle: 'montrer' }, () => this.refresh());
    root.append(this.canvas, this.tip, this.buildHud());
    this.panel.hidden = true;
    this.overview.src = data.info.apercu.fichier;
    void this.overview.decode().then(() => this.refresh());
    this.listen();
    this.resize();
    this.readHash();
    requestAnimationFrame(() => this.frame());
    void Editor.open(this.host()).then((editor) => this.mountEditor(editor));
  }

  // --- Editor ------------------------------------------------------------------------------------

  private host(): Host {
    return {
      data: this.data,
      camera: this.camera,
      zones: this.zones,
      dpr: () => this.dpr,
      refresh: () => this.refresh(),
      showPanel: () => this.showPanel(),
      selection: () => (this.selected ? { id: this.selected, occurrence: this.occurrence, pixel: this.pixel } : null),
      select: (id, occurrence, centre) => this.select(id, occurrence, centre),
      pointer: () => this.pointer,
      setDrawing: (on) => {
        this.canvas.classList.toggle('drawing', on);
      },
    };
  }

  /** Only `npm run carte` serves the editor's endpoints; a build stays a plain viewer. */
  private mountEditor(editor: Editor | null): void {
    if (!editor) return;
    this.editor = editor;
    this.options.insertBefore(editor.toggle, this.options.querySelector('.spacer'));
    this.top.append(el('div', 'break'), editor.card);
    this.showPanel();
    this.refresh();
  }

  // --- Interface ---------------------------------------------------------------------------------

  private buildHud(): HTMLElement {
    const hud = el('div', 'hud');
    const info = this.data.info;
    const head = el('header', 'card head');
    head.append(
      el('h1', '', 'Carte de Perche Pixel'),
      el('p', 'dim', `Reconstruite en ${number.format(info.assets)} assets, posés ${number.format(info.placements)} fois sur ${info.zones.length} zones de ${info.zone} px.`),
      this.where,
    );

    const tools = el('div', 'card tools');
    const off = el('div', 'row');
    off.append(el('span', 'label', 'Hors style'));
    const group = el('div', 'segmented');
    for (const [mode, label] of OFF_STYLE) {
      const button = el('button', '', label);
      button.type = 'button';
      button.addEventListener('click', () => this.setOffStyle(mode));
      this.offButtons.set(mode, button);
      group.append(button);
    }
    off.append(group);

    const options = this.options;
    const gridBox = el('label', 'check');
    const gridInput = el('input');
    gridInput.type = 'checkbox';
    gridInput.addEventListener('change', () => {
      this.grid = gridInput.checked;
      this.refresh();
    });
    gridBox.append(gridInput, document.createTextNode(' grille des zones'));
    const zoomOut = el('button', 'icon', '−');
    const zoomIn = el('button', 'icon', '+');
    zoomOut.title = 'Dézoomer (−)';
    zoomIn.title = 'Zoomer (+)';
    zoomOut.addEventListener('click', () => this.zoom(-1));
    zoomIn.addEventListener('click', () => this.zoom(1));
    options.append(gridBox, el('span', 'spacer'), zoomOut, zoomIn);

    const search = el('input', 'search');
    search.placeholder = 'Chercher un asset (ex. ville/minas)';
    search.setAttribute('list', 'assets');
    const list = el('datalist');
    list.id = 'assets';
    for (const id of Object.keys(this.data.assets).sort()) {
      const option = el('option');
      option.value = id;
      list.append(option);
    }
    search.addEventListener('change', () => {
      if (this.data.assets[search.value]) {
        this.select(search.value, 0, true);
        search.blur();
      }
    });

    const categories = el('details', 'categories');
    categories.append(el('summary', '', 'Catégories'));
    const counts = info.categories;
    for (const key of info.calques) {
      if (!counts[key]) continue;
      const box = el('label', 'check');
      const input = el('input');
      input.type = 'checkbox';
      input.checked = true;
      input.addEventListener('change', () => {
        if (input.checked) this.zones.filter.hidden.delete(key);
        else this.zones.filter.hidden.add(key);
        this.zones.invalidate();
        this.refresh();
      });
      box.append(input, document.createTextNode(` ${CATEGORIES[key] ?? key}`), el('span', 'dim', ` ${counts[key]}`));
      categories.append(box);
    }
    tools.append(off, options, search, list, categories);

    const top = this.top;
    top.append(head, tools);
    const bottom = el('div', 'bottom');
    const mini = el('div', 'card mini');
    mini.append(this.minimap);
    bottom.append(mini);
    hud.append(top, this.panel, bottom);
    this.setOffStyle('montrer');
    return hud;
  }

  private setOffStyle(mode: OffStyle): void {
    for (const [key, button] of this.offButtons) button.classList.toggle('on', key === mode);
    if (this.zones.filter.offStyle === mode) return;
    this.zones.filter.offStyle = mode;
    this.zones.invalidate();
    this.refresh();
  }

  private showPanel(): void {
    const id = this.selected;
    this.panel.replaceChildren();
    this.panel.hidden = !id;
    if (!id) return;
    const asset = this.data.assets[id]!;
    const close = el('button', 'icon close', '×');
    close.title = 'Fermer (Échap)';
    close.addEventListener('click', () => this.select(null));
    const title = el('h2', '', id);
    this.panel.append(close, title);
    if (asset.titre) this.panel.append(el('p', '', asset.titre));

    const preview = el('div', 'preview');
    const img = new Image();
    img.src = asset.fichier;
    img.className = 'pixel';
    const fit = Math.min(260 / asset.l, 180 / asset.h);
    const scale = fit >= 1 ? Math.min(6, Math.floor(fit)) : fit;
    img.style.width = `${asset.l * scale}px`;
    img.style.height = `${asset.h * scale}px`;
    preview.append(img);
    this.panel.append(preview);

    const facts = el('dl');
    const fact = (term: string, value: string | HTMLElement, className = '') => {
      const dd = el('dd', className);
      if (typeof value === 'string') dd.textContent = value;
      else dd.append(value);
      facts.append(el('dt', '', term), dd);
    };
    fact('Catégorie', CATEGORIES[asset.categorie] ?? asset.categorie);
    fact('Taille', `${asset.l} × ${asset.h} px, ${number.format(asset.pixels)} pixels peints`);
    if (asset.jeu) {
      const match = asset.exact ? 'identique, pixel pour pixel' : `ressemblance ${Math.round((asset.ressemblance ?? 0) * 100)} %, découpé dans la carte`;
      fact('Sprite du jeu', `${asset.jeu.replace(/^assets\//, '')} (${match})`);
    }
    if (asset.horsStyle) fact('Hors style', asset.horsStyle, 'warn');
    const [x, y] = asset.positions[this.occurrence] ?? asset.positions[0]!;
    const zone = this.data.zoneAt(x + asset.l / 2, y + asset.h / 2)?.zone ?? '?';
    const where = el('span');
    where.textContent = `x ${x}, y ${y}, zone ${zone}`;
    fact(asset.occurrences > 1 ? `Occurrence ${this.occurrence + 1} sur ${asset.occurrences}` : 'Position', where);
    this.panel.append(facts);

    if (asset.occurrences > 1) {
      const nav = el('div', 'row');
      const previous = el('button', '', '◀ précédente');
      const next = el('button', '', 'suivante ▶');
      previous.addEventListener('click', () => this.select(id, (this.occurrence + asset.occurrences - 1) % asset.occurrences, true));
      next.addEventListener('click', () => this.select(id, (this.occurrence + 1) % asset.occurrences, true));
      nav.append(previous, next);
      this.panel.append(nav);
    }
    const tagging = this.editor?.panelSection(id);
    if (tagging) this.panel.append(tagging);
  }

  private select(id: string | null, occurrence = 0, centre = false, pixel: [number, number] | null = null): void {
    this.selected = id;
    this.occurrence = occurrence;
    this.pixel = pixel;
    if (id && centre) {
      const asset = this.data.assets[id]!;
      const [x, y] = asset.positions[occurrence]!;
      this.camera.centreOn(x + asset.l / 2, y + asset.h / 2);
    }
    this.showPanel();
    this.refresh();
    this.writeHash();
  }

  // --- Input -------------------------------------------------------------------------------------

  private listen(): void {
    new ResizeObserver(() => this.resize()).observe(this.canvas);
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    });
    c.addEventListener('pointermove', (e) => {
      this.pointer = { x: e.offsetX * this.dpr, y: e.offsetY * this.dpr };
      const drag = this.drag;
      if (drag && drag.id === e.pointerId) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (drag.moved || Math.hypot(dx, dy) > DRAG_THRESHOLD) {
          drag.moved = true;
          this.camera.pan(dx * this.dpr, dy * this.dpr);
          drag.x = e.clientX;
          drag.y = e.clientY;
          this.writeHash();
        }
      }
      this.refresh();
    });
    c.addEventListener('pointerup', (e) => {
      const drag = this.drag;
      this.drag = null;
      if (drag && !drag.moved && e.button === 0) {
        const x = Math.floor(this.camera.mapX(e.offsetX * this.dpr));
        const y = Math.floor(this.camera.mapY(e.offsetY * this.dpr));
        if (this.editor?.click(x, y)) return;
        const p = this.zones.pick(x, y);
        this.select(p ? p[1] : null, p ? this.occurrenceOf(p) : 0, false, p ? [x, y] : null);
      }
    });
    c.addEventListener('dblclick', () => this.editor?.finish());
    c.addEventListener('pointerleave', () => {
      this.pointer = null;
      this.refresh();
    });
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.wheel += e.deltaMode === 1 ? e.deltaY * 20 : e.deltaY;
        if (Math.abs(this.wheel) >= WHEEL_STEP) {
          this.zoom(-Math.sign(this.wheel), e.offsetX * this.dpr, e.offsetY * this.dpr);
          this.wheel = 0;
        }
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      if (this.editor?.key(e)) {
        e.preventDefault();
        return;
      }
      const pan = PAN_KEYS[e.code];
      if (pan) {
        e.preventDefault();
        const step = Math.round(this.camera.width / 6);
        this.camera.pan(-pan[0] * step, -pan[1] * step);
        this.writeHash();
        this.refresh();
      } else if (e.key === '+' || e.key === '=') this.zoom(1);
      else if (e.key === '-' || e.key === '_') this.zoom(-1);
      else if (e.key === 'Escape') this.select(null);
      else if (e.key === 'g') {
        this.grid = !this.grid;
        (this.canvas.parentElement!.querySelector('.check input') as HTMLInputElement).checked = this.grid;
        this.refresh();
      } else if (e.key === 'h') {
        const modes = OFF_STYLE.map(([m]) => m);
        this.setOffStyle(modes[(modes.indexOf(this.zones.filter.offStyle) + 1) % modes.length]!);
      }
    });
    const onMini = (e: PointerEvent) => {
      if (e.buttons !== 1 && e.type !== 'pointerdown') return;
      const scale = this.data.info.apercu.echelle * (this.overview.width / this.minimap.clientWidth || 1);
      const [x0, y0] = this.data.info.emprise;
      this.camera.centreOn(x0 + e.offsetX * scale, y0 + e.offsetY * scale);
      this.writeHash();
      this.refresh();
    };
    this.minimap.addEventListener('pointerdown', onMini);
    this.minimap.addEventListener('pointermove', onMini);
    window.addEventListener('hashchange', () => this.readHash());
  }

  private zoom(direction: number, x?: number, y?: number): void {
    this.camera.zoomBy(direction, x, y);
    this.writeHash();
    this.refresh();
  }

  private pickAt(screenX: number, screenY: number): Placement | null {
    return this.zones.pick(Math.floor(this.camera.mapX(screenX)), Math.floor(this.camera.mapY(screenY)));
  }

  private occurrenceOf([, id, x, y]: Placement): number {
    return Math.max(0, this.data.assets[id]!.positions.findIndex(([px, py]) => px === x && py === y));
  }

  private resize(): void {
    this.dpr = window.devicePixelRatio || 1;
    const width = Math.round(this.canvas.clientWidth * this.dpr);
    const height = Math.round(this.canvas.clientHeight * this.dpr);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.camera.resize(width, height, this.dpr);
    this.refresh();
  }

  /** #x=…&y=…&z=…&a=… : the view and the selected asset, so that a place can be shared. */
  private readHash(): void {
    const params = new URLSearchParams(location.hash.slice(1));
    const x = Number(params.get('x'));
    const y = Number(params.get('y'));
    if (params.has('x') && params.has('y') && Number.isFinite(x) && Number.isFinite(y)) this.camera.centreOn(x, y);
    const z = Number(params.get('z'));
    if (params.has('z') && z > 0) this.camera.zoomTo(z);
    const id = params.get('a');
    if (id && this.data.assets[id] && id !== this.selected) this.select(id, Number(params.get('n')) || 0);
    this.refresh();
  }

  private writeHash(): void {
    clearTimeout(this.hashTimer);
    this.hashTimer = window.setTimeout(() => {
      const params = new URLSearchParams({
        x: String(Math.round(this.camera.cx)),
        y: String(Math.round(this.camera.cy)),
        z: String(this.camera.cssZoom()),
      });
      if (this.selected) {
        params.set('a', this.selected);
        if (this.occurrence) params.set('n', String(this.occurrence));
      }
      history.replaceState(null, '', `#${params}`);
    }, 250);
  }

  // --- Drawing -----------------------------------------------------------------------------------

  private refresh(): void {
    this.dirty = true;
  }

  private frame(): void {
    if (this.dirty) {
      this.dirty = false;
      this.render();
    }
    requestAnimationFrame(() => this.frame());
  }

  private render(): void {
    const { ctx, camera } = this;
    const size = this.data.info.zone;
    const z = camera.zoom;
    const ox = camera.offsetX();
    const oy = camera.offsetY();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = SURROUND;
    ctx.fillRect(0, 0, camera.width, camera.height);
    ctx.imageSmoothingEnabled = !camera.sharp();
    const x0 = camera.mapX(0);
    const y0 = camera.mapY(0);
    const x1 = camera.mapX(camera.width);
    const y1 = camera.mapY(camera.height);
    for (const zone of this.data.info.zones) {
      if (zone.x + size <= x0 || zone.y + size <= y0 || zone.x >= x1 || zone.y >= y1) continue;
      const picture = this.zones.get(zone);
      if (picture) ctx.drawImage(picture, ox + zone.x * z, oy + zone.y * z, size * z, size * z);
    }

    if (this.grid) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = Math.max(1, this.dpr);
      ctx.fillStyle = '#fff';
      ctx.font = `${Math.round(12 * this.dpr)}px ui-rounded, system-ui, sans-serif`;
      for (const zone of this.data.info.zones) {
        if (zone.x + size <= x0 || zone.y + size <= y0 || zone.x >= x1 || zone.y >= y1) continue;
        ctx.strokeRect(ox + zone.x * z + 0.5, oy + zone.y * z + 0.5, size * z, size * z);
        ctx.fillText(zone.zone, ox + zone.x * z + 6 * this.dpr, oy + zone.y * z + 16 * this.dpr);
      }
    }

    this.editor?.draw(ctx, { ox, oy, z, x0, y0, x1, y1 });

    if (this.selected) {
      const asset = this.data.assets[this.selected]!;
      ctx.lineWidth = Math.max(2, 2 * this.dpr);
      asset.positions.forEach(([x, y], i) => {
        ctx.strokeStyle = i === this.occurrence ? '#ffd400' : 'rgba(255, 212, 0, 0.6)';
        ctx.strokeRect(ox + x * z - ctx.lineWidth / 2, oy + y * z - ctx.lineWidth / 2, asset.l * z + ctx.lineWidth, asset.h * z + ctx.lineWidth);
      });
    }

    this.hover = this.pointer && !this.drag?.moved ? this.pickAt(this.pointer.x, this.pointer.y) : null;
    if (this.hover) {
      const [, id, x, y] = this.hover;
      const asset = this.data.assets[id]!;
      ctx.setLineDash([4 * this.dpr, 3 * this.dpr]);
      ctx.lineWidth = Math.max(1, this.dpr);
      ctx.strokeStyle = '#fff';
      ctx.strokeRect(ox + x * z - 0.5, oy + y * z - 0.5, asset.l * z + 1, asset.h * z + 1);
      ctx.setLineDash([]);
    }
    this.renderTip();
    this.renderWhere();
    this.renderMinimap();
  }

  private renderTip(): void {
    const p = this.pointer;
    if (!this.hover || !p) {
      this.tip.hidden = true;
      return;
    }
    const asset: Asset = this.data.assets[this.hover[1]]!;
    this.tip.hidden = false;
    setText(this.tip, `${this.hover[1]} · ${CATEGORIES[asset.categorie] ?? asset.categorie}${asset.horsStyle ? ' · hors style' : ''}`);
    this.tip.classList.toggle('warn', Boolean(asset.horsStyle));
    this.tip.style.transform = `translate(${p.x / this.dpr + 14}px, ${p.y / this.dpr + 16}px)`;
  }

  private renderWhere(): void {
    const camera = this.camera;
    const p = this.pointer ?? { x: camera.width / 2, y: camera.height / 2 };
    const x = Math.floor(camera.mapX(p.x));
    const y = Math.floor(camera.mapY(p.y));
    const zone = this.data.zoneAt(x, y)?.zone ?? '—';
    const zoom = camera.cssZoom();
    setText(this.where, `x ${x} · y ${y} · zone ${zone} · ${zoom >= 1 ? `×${zoom}` : `÷${1 / zoom}`}${camera.sharp() ? '' : ' (aperçu)'}`);
  }

  private renderMinimap(): void {
    const img = this.overview;
    if (!img.complete || !img.width) return;
    const mini = this.minimap;
    const width = Math.round(mini.clientWidth * this.dpr);
    const height = Math.round((width * img.height) / img.width);
    if (mini.width !== width || mini.height !== height) {
      mini.width = width;
      mini.height = height;
      mini.style.height = `${height / this.dpr}px`;
    }
    const ctx = mini.getContext('2d')!;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const scale = width / (img.width * this.data.info.apercu.echelle);
    const [ex, ey] = this.data.info.emprise;
    const camera = this.camera;
    const vx = (camera.mapX(0) - ex) * scale;
    const vy = (camera.mapY(0) - ey) * scale;
    const vw = (camera.width / camera.zoom) * scale;
    const vh = (camera.height / camera.zoom) * scale;
    ctx.strokeStyle = '#ffd400';
    ctx.lineWidth = Math.max(1, this.dpr);
    ctx.strokeRect(vx, vy, Math.max(2, vw), Math.max(2, vh));
  }
}

async function main(): Promise<void> {
  const root = document.getElementById('app')!;
  const loading = el('p', 'loading', 'Chargement de la carte…');
  root.append(loading);
  try {
    const data = await MapData.load();
    loading.remove();
    new Viewer(root, data);
  } catch (error) {
    loading.textContent = `La carte n'a pas pu être chargée : ${(error as Error).message}. Lancez d'abord carte/tools/decompose.py.`;
  }
}

void main();
