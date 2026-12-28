import type { Camera } from './camera';
import { button, el, setText } from './dom';
import type { MapData } from './donnees';
import { problems, slug, type Boite, type Decoupe, type Etiquettes, type PointEtiquete, type Polygone } from './etiquettes';
import type { ZoneCanvases } from './zones';

const API = '/__carte/etiquettes';
const REBUILD = '/__carte/reconstruire';
/** sessionStorage key: the editor stays open across the reload that follows a rebuild. */
const REMEMBER = 'carte-edition';
/** Left out of the review: the ground and the map's own structure. */
const NOT_REVIEWED = new Set(['sol', 'route', 'eau', 'rempart', 'detail']);
const REVIEW_MIN_PIXELS = 30;
const HISTORY = 200;
/** CSS pixels: a click this close to the first vertex closes the polygon. */
const CLOSE_RADIUS = 8;
const DEFAULT_REASON = 'signalé à la main';

/** What the editor needs from the viewer. */
export interface Host {
  readonly data: MapData;
  readonly camera: Camera;
  readonly zones: ZoneCanvases;
  /** Device pixels per CSS pixel. */
  dpr(): number;
  refresh(): void;
  showPanel(): void;
  /** The selected asset, the occurrence shown, and the map pixel clicked to select it, if any. */
  selection(): { id: string; occurrence: number; pixel: [number, number] | null } | null;
  select(id: string | null, occurrence?: number, centre?: boolean): void;
  /** The pointer over the map, in device pixels. */
  pointer(): { x: number; y: number } | null;
  setDrawing(on: boolean): void;
}

/** The part of the map on screen, as `Viewer.render` draws it. */
export interface View {
  ox: number;
  oy: number;
  z: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Target = 'draft' | number;
type Kind = 'boites' | 'polygones';

interface Tool {
  kind: Kind;
  target: Target;
  /** The polygon's vertices so far, or the box's first corner. */
  points: [number, number][];
}

interface Owned {
  signaler: PointEtiquete[];
  garder: PointEtiquete[];
}

const pointKey = ([x, y]: [number, number]) => `${x},${y}`;
const cutId = (e: Decoupe) => `figure/${e.nom}`;
const number = new Intl.NumberFormat('fr-FR');

/**
 * Tags, in the viewer, what belongs to the map's design and what does not, by editing
 * tools/horsstyle.json through the dev server: a point on an asset flags it off-style (`signaler`)
 * or keeps it in (`garder`); a drawing that the cut merged with the landscape is outlined by hand
 * (`decouper`). Point tags show at once; cut-outs need a rebuild, which runs decompose.py and
 * verify.py and reloads the map.
 */
export class Editor {
  on = false;
  readonly toggle = button('Éditer', () => this.setOn(!this.on), '', 'Étiqueter ce qui fait partie du style de la carte (e)');
  readonly card = el('section', 'card edit');

  private doc: Etiquettes;
  private version: string;
  private history: string[] = [];
  private saving: Promise<void> = Promise.resolve();
  private unsaved = 0;
  /** What the automatic flag says of each asset, before any point. */
  private readonly base = new Map<string, string | undefined>();
  /** Map pixel "x,y" to the asset that paints it (null: none), for the points of the file. */
  private readonly owners = new Map<string, string | null>();
  private ownedBy = new Map<string, Owned>();
  private cutIds = new Set<string>();
  private draft: Decoupe | null = null;
  private editing: number | null = null;
  private tool: Tool | null = null;
  private hoverShape: { kind: Kind; index: number } | null = null;
  private rebuilding = false;
  private log = '';
  private queue: string[] | null = null;
  private reviewAt = -1;
  private reason: HTMLInputElement | null = null;

  private readonly saveState = el('span', 'dim');
  private readonly undoButton = button('Annuler', () => this.undo(), '', 'Annuler la dernière modification (⌘Z)');
  private readonly stats = el('p', 'dim');
  private readonly reviewText = el('span', 'grow');
  private readonly buildState = el('span', 'grow');
  private readonly rebuildButton = button('Reconstruire', () => void this.rebuild(), '', 'Recouper la carte avec horsstyle.json, puis vérifier');
  private readonly logView = el('pre', 'log');
  private readonly message = el('p', 'message');
  private readonly cutArea = el('div', 'cut');

  /** The editor, or null when the page is not served by `npm run carte` (a build has no endpoint). */
  static async open(host: Host): Promise<Editor | null> {
    try {
      const response = await fetch(API, { cache: 'no-store' });
      if (!response.ok) return null;
      const { doc, version } = (await response.json()) as { doc: Etiquettes; version: string };
      return new Editor(host, doc, version);
    } catch {
      return null;
    }
  }

  private constructor(
    private readonly host: Host,
    doc: Etiquettes,
    version: string,
  ) {
    this.doc = doc;
    this.version = version;
    this.cutIds = new Set(doc.decouper.map(cutId));
    for (const [id, a] of Object.entries(host.data.assets))
      this.base.set(id, 'horsStyleAuto' in a ? (a.horsStyleAuto ?? undefined) : a.horsStyle);
    this.buildCard();
    let remembered = false;
    try {
      remembered = sessionStorage.getItem(REMEMBER) === '1';
    } catch {
      // No storage: the editor starts closed.
    }
    this.setOn(remembered);
    // The catalogue already carries the tags it was cut with; this catches up with later edits.
    void this.resolveAll();
  }

  setOn(on: boolean): void {
    this.on = on;
    try {
      sessionStorage.setItem(REMEMBER, on ? '1' : '0');
    } catch {
      // Not remembered, that is all.
    }
    this.toggle.classList.toggle('on', on);
    this.card.hidden = !on;
    if (!on) this.cancelTool();
    this.renderStatus();
    this.renderCutArea();
    this.host.showPanel();
    this.host.refresh();
  }

  // --- The file -----------------------------------------------------------------------------------

  /** Applies `change` to a copy of the file, checks it, and saves it; false when refused. */
  private commit(change: (doc: Etiquettes) => void): boolean {
    if (this.rebuilding) {
      this.say('La reconstruction tourne : attendez qu’elle finisse.', true);
      return false;
    }
    const before = JSON.stringify(this.doc);
    const next = JSON.parse(before) as Etiquettes;
    change(next);
    const wrong = problems(next);
    if (wrong.length) {
      this.say(wrong[0]!, true);
      return false;
    }
    if (JSON.stringify(next) === before) return true;
    this.history.push(before);
    if (this.history.length > HISTORY) this.history.shift();
    this.doc = next;
    this.say('');
    this.afterChange();
    return true;
  }

  private afterChange(): void {
    this.applyFlags();
    this.save();
    this.renderCutArea();
    this.host.showPanel();
  }

  private undo(): void {
    const previous = this.history.pop();
    if (!previous || this.rebuilding) return;
    this.doc = JSON.parse(previous) as Etiquettes;
    if (this.editing !== null && this.editing >= this.doc.decouper.length) this.editing = null;
    this.say('Modification annulée.');
    this.afterChange();
    void this.resolveAll();
  }

  /** Writes the file; the writes go one after the other, each naming the version it replaces. */
  private save(): void {
    this.unsaved++;
    this.renderStatus();
    this.saving = this.saving.then(async () => {
      try {
        const response = await fetch(API, {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ doc: this.doc, base: this.version }),
        });
        const body = (await response.json()) as { version?: string; doc?: Etiquettes; error?: string };
        if (response.ok && body.version) this.version = body.version;
        else if (response.status === 409 && body.doc && body.version) {
          this.doc = body.doc;
          this.version = body.version;
          this.history = [];
          this.editing = null;
          this.say('horsstyle.json a changé sur le disque : il est rechargé, la dernière modification est perdue.', true);
          this.applyFlags();
          this.renderCutArea();
          this.host.showPanel();
          void this.resolveAll();
        } else this.say(`Non enregistré : ${body.error ?? response.status}`, true);
      } catch (error) {
        this.say(`Non enregistré : ${(error as Error).message}`, true);
      } finally {
        this.unsaved--;
        this.renderStatus();
      }
    });
  }

  // --- Which asset each point tags ----------------------------------------------------------------

  private async resolveAll(): Promise<void> {
    const points = [...this.doc.signaler, ...this.doc.garder].map((p) => p.point);
    await Promise.all(points.map((p) => this.resolve(p)));
    this.applyFlags();
    this.host.showPanel();
  }

  private async resolve(point: [number, number]): Promise<void> {
    const key = pointKey(point);
    if (this.owners.has(key)) return;
    let owner: string | null = null;
    try {
      owner = await this.ownerAt(point[0], point[1]);
    } catch (error) {
      console.error(`horsstyle.json ${key}:`, error);
    }
    this.owners.set(key, owner);
  }

  /** The asset painting map pixel (x, y), as decompose.py sees it: the ground does not count. */
  private async ownerAt(x: number, y: number): Promise<string | null> {
    const { data } = this.host;
    const zone = data.zoneAt(x, y);
    if (!zone) return null;
    const placements = await data.placements(zone.zone);
    for (let i = placements.length - 1; i >= 0; i--) {
      const [, id, px, py] = placements[i]!;
      const a = data.assets[id]!;
      if (a.categorie === 'sol' || x < px || y < py || x >= px + a.l || y >= py + a.h) continue;
      await data.image(id);
      if (data.paints(id, x - px, y - py)) return id;
    }
    return null;
  }

  private ownerOf(p: PointEtiquete): string | null | undefined {
    return this.owners.get(pointKey(p.point));
  }

  /** Each asset's flag from the automatic one, the cut-outs' notes and the points, as decompose.py does. */
  private applyFlags(): void {
    const { assets } = this.host.data;
    const flag = new Map(this.base);
    for (const e of this.doc.decouper) if (assets[cutId(e)]) flag.set(cutId(e), e.note);
    this.ownedBy = new Map();
    this.cutIds = new Set(this.doc.decouper.map(cutId));
    for (const key of ['signaler', 'garder'] as const) {
      for (const p of this.doc[key]) {
        const id = this.ownerOf(p);
        if (!id) continue;
        let owned = this.ownedBy.get(id);
        if (!owned) this.ownedBy.set(id, (owned = { signaler: [], garder: [] }));
        owned[key].push(p);
        flag.set(id, key === 'signaler' ? p.note : undefined);
      }
    }
    let changed = false;
    for (const [id, a] of Object.entries(assets)) {
      const want = flag.get(id) || undefined;
      if (a.horsStyle === want) continue;
      changed = true;
      if (want) a.horsStyle = want;
      else delete a.horsStyle;
    }
    if (changed) this.host.zones.invalidate();
    this.host.refresh();
    this.renderStatus();
  }

  private cutIndex(id: string): number {
    return this.doc.decouper.findIndex((e) => cutId(e) === id);
  }

  private decided(id: string): boolean {
    return this.ownedBy.has(id) || this.cutIds.has(id);
  }

  // --- Tagging the selected asset -----------------------------------------------------------------

  private taggable(id: string): boolean {
    return this.host.data.assets[id]!.categorie !== 'sol' && this.cutIndex(id) < 0;
  }

  /** In the design (`dans`), off it (`hors`), or back to the automatic flag (`retirer`). */
  private async tag(kind: 'dans' | 'hors' | 'retirer'): Promise<void> {
    const selection = this.host.selection();
    if (!selection || (kind !== 'retirer' && !this.taggable(selection.id))) return;
    const { id } = selection;
    const asset = this.host.data.assets[id]!;
    const mine = (p: PointEtiquete) => this.ownerOf(p) === id;
    if (kind === 'retirer') {
      this.commit((doc) => {
        doc.signaler = doc.signaler.filter((p) => !mine(p));
        doc.garder = doc.garder.filter((p) => !mine(p));
      });
      return;
    }
    const reason = this.reason?.value.trim() || asset.horsStyle || DEFAULT_REASON;
    const point = selection.pixel ?? (await this.pointOn(id, selection.occurrence));
    if (!point) return void this.say('Cet asset ne peint aucun pixel où poser l’étiquette.', true);
    this.owners.set(pointKey(point), id);
    this.commit((doc) => {
      if (kind === 'hors') {
        doc.garder = doc.garder.filter((p) => !mine(p));
        const flagged = doc.signaler.filter(mine);
        for (const p of flagged) p.note = reason;
        if (!flagged.length) doc.signaler.push({ point, note: reason });
      } else {
        doc.signaler = doc.signaler.filter((p) => !mine(p));
        if (!doc.garder.some(mine)) doc.garder.push({ point, note: asset.titre ?? id });
      }
    });
  }

  private setReason(id: string, reason: string): void {
    if (!reason.trim()) return;
    this.commit((doc) => {
      for (const p of doc.signaler) if (this.ownerOf(p) === id) p.note = reason.trim();
    });
  }

  /** The painted pixel of this occurrence closest to its centre, where a tag can sit. */
  private async pointOn(id: string, occurrence: number): Promise<[number, number] | null> {
    const { data } = this.host;
    const a = data.assets[id]!;
    const [x, y] = a.positions[occurrence] ?? a.positions[0]!;
    await data.image(id);
    let best: [number, number] | null = null;
    let bestDistance = Infinity;
    for (let j = 0; j < a.h; j++) {
      for (let i = 0; i < a.l; i++) {
        const d = (i + 0.5 - a.l / 2) ** 2 + (j + 0.5 - a.h / 2) ** 2;
        if (d < bestDistance && data.paints(id, i, j)) {
          bestDistance = d;
          best = [x + i, y + j];
        }
      }
    }
    return best;
  }

  /** The tagging part of the selection panel. */
  panelSection(id: string): HTMLElement | null {
    this.reason = null;
    if (!this.on) return null;
    const asset = this.host.data.assets[id]!;
    const section = el('section', 'tagging');
    if (asset.categorie === 'sol') {
      section.append(el('p', 'dim', 'Le sol d’une zone ne s’étiquette pas.'));
      return section;
    }
    const cut = this.cutIndex(id);
    if (cut >= 0) {
      const head = el('div', 'row');
      head.append(el('span', 'label', 'Étiquette'), el('span', 'badge out', 'Hors style'), el('span', 'dim', 'découpé à la main'));
      const actions = el('div', 'row');
      actions.append(
        button('Modifier la découpe', () => this.editCut(cut, false)),
        button('Rendre au paysage', () => this.removeCut(cut), '', 'Supprimer la découpe : ses pixels retournent au paysage'),
      );
      section.append(head, actions);
      if (this.ownedBy.has(id)) {
        const extra = el('div', 'row');
        extra.append(
          el('span', 'dim grow', 'Un point de horsstyle.json tombe aussi sur cette découpe et passe avant sa note.'),
          button('Retirer le point', () => void this.tag('retirer')),
        );
        section.append(extra);
      }
      return section;
    }

    const owned = this.ownedBy.get(id);
    const byHand = Boolean(owned && (owned.signaler.length || owned.garder.length));
    const out = Boolean(asset.horsStyle);
    const head = el('div', 'row');
    head.append(
      el('span', 'label', 'Étiquette'),
      el('span', `badge ${out ? 'out' : 'in'}`, out ? 'Hors style' : 'Dans le style'),
      el('span', 'dim', byHand ? 'à la main' : 'automatique'),
    );
    const choice = el('div', 'segmented');
    const inside = button('Dans le style', () => void this.tag('dans'), '', 'Fait partie du design de la carte (1)');
    const outside = button('Hors style', () => void this.tag('hors'), '', 'Ne fait pas partie du design (2)');
    inside.classList.toggle('on', !out);
    outside.classList.toggle('on', out);
    choice.append(inside, outside);
    const actions = el('div', 'row');
    actions.append(choice);
    if (byHand) actions.append(button('Retirer', () => void this.tag('retirer'), '', 'Revenir à l’étiquette automatique (0)'));

    const field = el('label', 'field');
    const reason = el('input');
    reason.value = asset.horsStyle ?? '';
    reason.placeholder = 'pourquoi hors style ?';
    reason.addEventListener('change', () => this.setReason(id, reason.value));
    reason.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') reason.blur();
    });
    field.append(el('span', 'dim', 'Raison'), reason);
    this.reason = reason;
    section.append(head, actions, field);
    if (asset.occurrences > 1) section.append(el('p', 'dim', `L’étiquette vaut pour les ${asset.occurrences} occurrences.`));
    return section;
  }

  // --- Review -------------------------------------------------------------------------------------

  /** Everything worth a look, the loudest colours first. */
  private reviewQueue(): string[] {
    if (!this.queue) {
      const { assets } = this.host.data;
      this.queue = Object.keys(assets)
        .filter((id) => !NOT_REVIEWED.has(assets[id]!.categorie) && assets[id]!.pixels >= REVIEW_MIN_PIXELS)
        .sort((a, b) => assets[b]!.insolite - assets[a]!.insolite || assets[b]!.pixels - assets[a]!.pixels);
    }
    return this.queue;
  }

  /** Selects the next asset of the review not tagged by hand yet, from where the review last stopped. */
  private review(direction: 1 | -1): void {
    const queue = this.reviewQueue();
    let i = this.reviewAt >= 0 ? this.reviewAt : direction > 0 ? -1 : 0;
    for (let step = 0; step < queue.length; step++) {
      i = (i + direction + queue.length) % queue.length;
      const id = queue[i]!;
      if (this.decided(id)) continue;
      this.reviewAt = i;
      if (this.host.camera.cssZoom() < 1) this.host.camera.zoomTo(2);
      this.host.select(id, 0, true);
      this.renderStatus();
      return;
    }
    this.say('Tout est étiqueté.');
  }

  // --- Cut-outs -----------------------------------------------------------------------------------

  private current(): Decoupe | null {
    if (this.draft) return this.draft;
    return this.editing === null ? null : (this.doc.decouper[this.editing] ?? null);
  }

  private startDraft(): void {
    this.draft = { nom: '', note: '' };
    this.editing = null;
    this.startTool('polygones');
  }

  private editCut(index: number, centre = true): void {
    this.draft = null;
    this.editing = index;
    this.cancelTool();
    if (!this.on) this.setOn(true);
    const box = this.bounds(this.doc.decouper[index]!);
    if (centre && box) this.host.camera.centreOn((box[0] + box[2]) / 2, (box[1] + box[3]) / 2);
    this.renderCutArea();
    this.host.refresh();
  }

  private closeCut(): void {
    this.draft = null;
    this.editing = null;
    this.cancelTool();
    this.renderCutArea();
    this.host.refresh();
  }

  private removeCut(index: number): void {
    if (
      this.commit((doc) => {
        doc.decouper.splice(index, 1);
      })
    ) {
      if (this.editing === index) this.editing = null;
      else if (this.editing !== null && this.editing > index) this.editing--;
      this.say('Découpe supprimée : reconstruisez pour rendre ses pixels au paysage.');
      this.renderCutArea();
    }
  }

  private addDraft(): void {
    const d = this.draft;
    if (!d) return;
    const note = d.note.trim();
    if (!note) return void this.say('Il faut une note : elle dit ce qu’est le dessin.', true);
    if (!d.boites?.length && !d.polygones?.length) return void this.say('Tracez d’abord une forme sur la carte.', true);
    const taken = new Set(this.doc.decouper.map((e) => e.nom));
    const root = slug(d.nom || note).slice(0, 40).replace(/-+$/, '') || 'decoupe';
    let nom = root;
    for (let k = 2; taken.has(nom); k++) nom = `${root}-${k}`;
    const entry: Decoupe = { nom, note };
    if (d.surLeRempart) entry.surLeRempart = true;
    if (d.boites?.length) entry.boites = d.boites;
    if (d.polygones?.length) entry.polygones = d.polygones;
    if (!this.commit((doc) => void doc.decouper.push(entry))) return;
    this.draft = null;
    this.editing = this.doc.decouper.length - 1;
    this.say(`Découpe « ${nom} » ajoutée : reconstruisez pour la voir découpée.`);
    this.renderCutArea();
  }

  /** Changes the cut-out being edited: the draft in place, a saved one through the file. */
  private changeCut(change: (e: Decoupe) => void): void {
    if (this.draft) {
      change(this.draft);
      this.renderCutArea();
      this.host.refresh();
    } else if (this.editing !== null) {
      const index = this.editing;
      if (!this.commit((doc) => change(doc.decouper[index]!))) this.renderCutArea();
    }
  }

  private addShape(kind: Kind, shape: Boite | Polygone): void {
    this.changeCut((e) => {
      if (kind === 'boites') (e.boites ??= []).push(shape as Boite);
      else (e.polygones ??= []).push(shape as Polygone);
    });
  }

  private removeShape(kind: Kind, index: number): void {
    this.hoverShape = null;
    this.changeCut((e) => {
      const list = e[kind];
      if (!list) return;
      list.splice(index, 1);
      if (!list.length) delete e[kind];
    });
  }

  private bounds(e: Decoupe): Boite | null {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [x0, y0, x1, y1] of e.boites ?? []) xs.push(x0, x1), ys.push(y0, y1);
    for (const poly of e.polygones ?? []) for (const [x, y] of poly) xs.push(x, x + 1), ys.push(y, y + 1);
    return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : null;
  }

  // --- Drawing on the map -------------------------------------------------------------------------

  private startTool(kind: Kind): void {
    const target: Target | null = this.draft ? 'draft' : this.editing;
    if (target === null) return;
    this.tool = { kind, target, points: [] };
    this.host.setDrawing(true);
    this.renderCutArea();
    this.host.refresh();
  }

  private cancelTool(): void {
    if (!this.tool) return;
    this.tool = null;
    this.host.setDrawing(false);
    this.renderCutArea();
    this.host.refresh();
  }

  /** A click on map pixel (x, y); true when a drawing tool took it. */
  click(x: number, y: number): boolean {
    const tool = this.tool;
    if (!this.on || !tool) return false;
    const points = tool.points;
    if (tool.kind === 'boites') {
      const start = points[0];
      if (!start) points.push([x, y]);
      else {
        this.tool = null;
        this.host.setDrawing(false);
        this.addShape('boites', [Math.min(start[0], x), Math.min(start[1], y), Math.max(start[0], x) + 1, Math.max(start[1], y) + 1]);
      }
    } else {
      const first = points[0];
      const last = points[points.length - 1];
      const closeTo = first && Math.hypot(first[0] - x, first[1] - y) * this.host.camera.cssZoom() <= CLOSE_RADIUS;
      if (points.length >= 3 && closeTo) this.finish();
      else if (!last || last[0] !== x || last[1] !== y) points.push([x, y]);
    }
    this.renderCutArea();
    this.host.refresh();
    return true;
  }

  /** Closes the polygon being drawn. */
  finish(): void {
    const tool = this.tool;
    if (!tool || tool.kind !== 'polygones') return;
    if (tool.points.length < 3) return void this.say('Un polygone a au moins trois sommets.', true);
    this.tool = null;
    this.host.setDrawing(false);
    this.addShape('polygones', tool.points);
  }

  /** The keys of the editor; true when one was used. */
  key(e: KeyboardEvent): boolean {
    const modifier = e.metaKey || e.ctrlKey || e.altKey;
    if (e.key === 'e' && !modifier) {
      this.setOn(!this.on);
      return true;
    }
    if (!this.on) return false;
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      this.undo();
      return true;
    }
    if (this.tool) {
      if (e.key === 'Escape') this.cancelTool();
      else if (e.key === 'Enter') this.finish();
      else if (e.key === 'Backspace') {
        this.tool.points.pop();
        this.renderCutArea();
        this.host.refresh();
      } else return false;
      return true;
    }
    if (modifier) return false;
    if (e.key === '1') void this.tag('dans');
    else if (e.key === '2') void this.tag('hors');
    else if (e.key === '0') void this.tag('retirer');
    else if (e.key === 'n') this.review(1);
    else if (e.key === 'N') this.review(-1);
    else return false;
    return true;
  }

  /** The cut-outs' outlines, the tag points and the shape being drawn, over the map. */
  draw(ctx: CanvasRenderingContext2D, view: View): void {
    if (!this.on) return;
    const dpr = this.host.dpr();
    const { ox, oy, z } = view;
    const visible = (b: Boite | null) => b && b[2] > view.x0 && b[3] > view.y0 && b[0] < view.x1 && b[1] < view.y1;
    const outline = (e: Decoupe, colour: string, width: number, dash: number[], hover = false) => {
      ctx.strokeStyle = colour;
      ctx.setLineDash(dash.map((d) => d * dpr));
      (e.boites ?? []).forEach((b, i) => {
        const on = hover && this.hoverShape?.kind === 'boites' && this.hoverShape.index === i;
        ctx.lineWidth = (on ? 3 : width) * dpr;
        ctx.strokeRect(ox + b[0] * z, oy + b[1] * z, (b[2] - b[0]) * z, (b[3] - b[1]) * z);
      });
      (e.polygones ?? []).forEach((poly, i) => {
        const on = hover && this.hoverShape?.kind === 'polygones' && this.hoverShape.index === i;
        ctx.lineWidth = (on ? 3 : width) * dpr;
        ctx.beginPath();
        poly.forEach(([x, y], k) => (k ? ctx.lineTo : ctx.moveTo).call(ctx, ox + (x + 0.5) * z, oy + (y + 0.5) * z));
        ctx.closePath();
        ctx.stroke();
      });
    };
    const current = this.current();
    for (const e of this.doc.decouper) {
      if (e === current || !visible(this.bounds(e))) continue;
      const built = Boolean(this.host.data.assets[cutId(e)]);
      outline(e, built ? 'rgba(255, 255, 255, 0.75)' : '#ff3df2', 1, [4, 3]);
    }
    if (current) outline(current, '#ffd400', 2, [], true);
    ctx.setLineDash([]);

    const dot = (p: PointEtiquete, fill: string) => {
      const [x, y] = p.point;
      if (x < view.x0 || y < view.y0 || x > view.x1 || y > view.y1) return;
      ctx.beginPath();
      ctx.arc(ox + (x + 0.5) * z, oy + (y + 0.5) * z, 4 * dpr, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    };
    for (const p of this.doc.signaler) dot(p, '#e0182d');
    for (const p of this.doc.garder) dot(p, '#16a34a');

    const tool = this.tool;
    const pointer = this.host.pointer();
    if (!tool) return;
    const here: [number, number] | null = pointer
      ? [Math.floor(this.host.camera.mapX(pointer.x)), Math.floor(this.host.camera.mapY(pointer.y))]
      : null;
    ctx.strokeStyle = '#ffd400';
    ctx.lineWidth = 2 * dpr;
    if (tool.kind === 'boites') {
      const start = tool.points[0];
      if (start && here) {
        const x0 = Math.min(start[0], here[0]);
        const y0 = Math.min(start[1], here[1]);
        ctx.strokeRect(ox + x0 * z, oy + y0 * z, (Math.max(start[0], here[0]) + 1 - x0) * z, (Math.max(start[1], here[1]) + 1 - y0) * z);
      }
      return;
    }
    const points = here ? [...tool.points, here] : tool.points;
    ctx.beginPath();
    points.forEach(([x, y], k) => (k ? ctx.lineTo : ctx.moveTo).call(ctx, ox + (x + 0.5) * z, oy + (y + 0.5) * z));
    ctx.stroke();
    const first = tool.points[0];
    if (first) {
      ctx.beginPath();
      ctx.arc(ox + (first[0] + 0.5) * z, oy + (first[1] + 0.5) * z, CLOSE_RADIUS * dpr, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // --- Rebuild ------------------------------------------------------------------------------------

  private async rebuild(): Promise<void> {
    if (this.rebuilding) return;
    this.cancelTool();
    this.rebuilding = true;
    this.log = '';
    this.say('');
    this.renderStatus();
    await this.saving;
    try {
      const response = await fetch(REBUILD, { method: 'POST' });
      if (!response.ok || !response.body) throw new Error(await response.text());
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        this.log += value;
        this.renderLog();
      }
      const end = /#fin (-?\d+)\s*$/.exec(this.log);
      if (end?.[1] === '0') {
        // The asset files keep their names but not their pictures: start afresh on the new cut.
        this.setOn(true);
        location.reload();
        return;
      }
      this.say('La reconstruction a échoué : voyez le journal.', true);
    } catch (error) {
      this.say(`La reconstruction n’a pas pu se lancer : ${(error as Error).message}`, true);
    }
    this.rebuilding = false;
    this.renderStatus();
  }

  // --- The card -----------------------------------------------------------------------------------

  private buildCard(): void {
    const head = el('div', 'row');
    head.append(el('span', 'label', 'Étiquettes'), this.saveState, el('span', 'spacer'), this.undoButton);
    const reviewRow = el('div', 'row');
    reviewRow.append(
      button('◀', () => this.review(-1), 'icon', 'Précédent à revoir (⇧N)'),
      this.reviewText,
      button('▶', () => this.review(1), 'icon', 'Suivant à revoir (n)'),
    );
    const buildRow = el('div', 'row');
    buildRow.append(this.buildState, this.rebuildButton);
    this.logView.hidden = true;
    this.message.hidden = true;
    const keys = el('p', 'dim keys', '1 dans le style · 2 hors style · 0 retirer · n suivant · ⌘Z annuler · e fermer');
    this.card.append(head, this.stats, reviewRow, buildRow, this.logView, this.message, this.cutArea, keys);
  }

  private say(text: string, error = false): void {
    setText(this.message, text);
    this.message.hidden = !text;
    this.message.classList.toggle('warn', error);
  }

  private renderStatus(): void {
    if (!this.on) return;
    setText(this.saveState, this.unsaved ? 'enregistrement…' : 'enregistré');
    this.undoButton.disabled = !this.history.length || this.rebuilding;
    const d = this.doc;
    setText(this.stats, `À la main : ${d.decouper.length} découpes, ${d.signaler.length} hors style, ${d.garder.length} dans le style.`);
    const queue = this.reviewQueue();
    const done = queue.filter((id) => this.decided(id)).length;
    const at = this.reviewAt >= 0 ? number.format(this.reviewAt + 1) : '–';
    setText(this.reviewText, `Revue ${at} / ${number.format(queue.length)} · ${number.format(done)} faits`);
    const stale = this.version !== this.host.data.info.etiquettes;
    setText(this.buildState, this.rebuilding ? 'Reconstruction…' : stale ? 'Carte à reconstruire' : 'Carte à jour');
    this.buildState.classList.toggle('warn', stale && !this.rebuilding);
    this.rebuildButton.disabled = this.rebuilding;
    this.logView.hidden = !this.log;
  }

  private renderLog(): void {
    this.logView.hidden = false;
    this.logView.textContent = this.log.slice(-8000);
    this.logView.scrollTop = this.logView.scrollHeight;
  }

  private renderCutArea(): void {
    if (!this.on) return;
    const area = this.cutArea;
    area.replaceChildren();
    const e = this.current();
    if (!e) {
      area.append(button('+ Nouvelle découpe', () => this.startDraft(), '', 'Entourer un dessin hors style que la découpe a fondu dans le paysage'));
      const pending = this.doc.decouper.map((c, i) => [c, i] as const).filter(([c]) => !this.host.data.assets[cutId(c)]);
      if (pending.length) {
        const list = el('p', 'dim');
        list.append('Pas encore découpées : ');
        pending.forEach(([c, i], k) => {
          if (k) list.append(', ');
          const link = button(c.nom, () => this.editCut(i), 'link');
          list.append(link);
        });
        area.append(list);
      }
      return;
    }

    const draft = this.draft !== null;
    area.append(el('p', 'label', draft ? 'Nouvelle découpe' : `Découpe « ${e.nom} »`));
    const text = (label: string, value: string, placeholder: string, apply: (v: string) => void, live: boolean) => {
      const field = el('label', 'field');
      const input = el('input');
      input.value = value;
      input.placeholder = placeholder;
      // A draft follows the typing; a saved cut-out is written when the field is left.
      if (live) input.addEventListener('input', () => apply(input.value));
      else input.addEventListener('change', () => apply(input.value));
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') input.blur();
      });
      field.append(el('span', 'dim', label), input);
      area.append(field);
    };
    text('Nom', e.nom, draft ? 'tiré de la note' : '', (v) => (draft ? (this.draft!.nom = v) : this.changeCut((c) => (c.nom = slug(v)))), draft);
    text('Note', e.note, 'ce qu’est le dessin', (v) => (draft ? (this.draft!.note = v) : this.changeCut((c) => (c.note = v.trim()))), draft);
    const wall = el('label', 'check');
    const wallInput = el('input');
    wallInput.type = 'checkbox';
    wallInput.checked = Boolean(e.surLeRempart);
    wallInput.addEventListener('change', () =>
      this.changeCut((c) => {
        if (wallInput.checked) c.surLeRempart = true;
        else delete c.surLeRempart;
      }),
    );
    wall.append(wallInput, document.createTextNode(' peint par-dessus le rempart'));
    area.append(wall);
    if (e.couleurs) area.append(el('p', 'dim', `Ne prend que ${e.couleurs.length} couleurs de la palette (à changer dans le fichier).`));

    const shapes = el('ul', 'shapes');
    const item = (kind: Kind, index: number, label: string) => {
      const li = el('li');
      li.append(el('span', 'grow', label), button('×', () => this.removeShape(kind, index), 'icon', 'Retirer cette forme'));
      li.addEventListener('pointerenter', () => {
        this.hoverShape = { kind, index };
        this.host.refresh();
      });
      li.addEventListener('pointerleave', () => {
        this.hoverShape = null;
        this.host.refresh();
      });
      shapes.append(li);
    };
    (e.boites ?? []).forEach(([x0, y0, x1, y1], i) => item('boites', i, `boîte ${i + 1} · ${x1 - x0} × ${y1 - y0} px`));
    (e.polygones ?? []).forEach((p, i) => item('polygones', i, `polygone ${i + 1} · ${p.length} sommets`));
    if (shapes.childElementCount) area.append(shapes);

    const tool = this.tool;
    if (tool) {
      const hint =
        tool.kind === 'boites'
          ? tool.points.length
            ? 'Cliquez le coin opposé.'
            : 'Cliquez un coin de la boîte.'
          : 'Cliquez les sommets ; Entrée, double-clic ou clic sur le premier sommet pour fermer ; ⌫ retire le dernier.';
      const row = el('div', 'row');
      row.append(el('span', 'hint grow', hint), button('Annuler', () => this.cancelTool(), '', 'Échap'));
      area.append(row);
    } else {
      const row = el('div', 'row');
      row.append(button('+ Polygone', () => this.startTool('polygones')), button('+ Boîte', () => this.startTool('boites')));
      area.append(row);
    }

    const footer = el('div', 'row');
    if (draft) footer.append(button('Ajouter', () => this.addDraft()), button('Abandonner', () => this.closeCut()));
    else {
      const index = this.editing!;
      footer.append(
        button('Centrer', () => this.editCut(index)),
        button('Supprimer', () => this.removeCut(index), '', 'Rendre ses pixels au paysage'),
        el('span', 'spacer'),
        button('Fermer', () => this.closeCut()),
      );
    }
    area.append(footer);
  }
}
