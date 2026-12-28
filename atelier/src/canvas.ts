import type { Issue, Size, TrialState } from './analysis';
import { esc, typing } from './dom';
import { KIND_INFO, costLabel, effectLabel, fmt, frequencyLabel, labelOf, type Design, type DesignNode, type Effect, type NodeKind } from './model';
import { spriteUrl } from './sprites';

export interface View {
  x: number;
  y: number;
  zoom: number;
}

export interface Decorations {
  issues: Map<string, Issue[]>;
  /** Earliest research day per node, shown when the pacing overlay is on. */
  earliest: Map<string, number> | null;
  trial: { state: Map<string, TrialState>; edgeOk: Map<string, boolean>; built: Record<string, number>; happened: Record<string, number> } | null;
  /** Search matches; null when there is no search. */
  highlight: Set<string> | null;
}

export interface CanvasHooks {
  selectionChanged(): void;
  /** Right before the document changes: the moment to take an undo snapshot. */
  beforeChange(key: string): void;
  /** After the document changed. */
  changed(): void;
  connect(from: string, to: string): void;
  /** Double-click on the background, or a link dropped in the void: offer to create a node there. */
  quickAdd(world: { x: number; y: number }, client: { x: number; y: number }, from: string | null): void;
  dropKind(kind: NodeKind, world: { x: number; y: number }): void;
  /** Click on a node in playtest, double-click in edition. */
  activate(id: string, ev: MouseEvent): void;
  viewChanged(view: View): void;
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number; moved: boolean }
  | { kind: 'move'; sx: number; sy: number; start: Map<string, { x: number; y: number }>; moved: boolean; id: string }
  | { kind: 'connect'; from: string }
  | { kind: 'band'; sx: number; sy: number; base: Set<string> }
  | { kind: 'press'; id: string; sx: number; sy: number };

const SVG_NS = 'http://www.w3.org/2000/svg';
const GRID = 24;
const SNAP = 4;
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 2.5;

export class Canvas {
  readonly el: HTMLElement;
  view: View = { x: 60, y: 60, zoom: 1 };
  selected = new Set<string>();
  selectedEdge: string | null = null;
  mode: 'edit' | 'trial' = 'edit';

  private readonly world: HTMLElement;
  private readonly edgeLayer: SVGGElement;
  private readonly labelLayer: SVGGElement;
  private readonly temp: SVGPathElement;
  private readonly band: HTMLElement;
  private readonly nodeEls = new Map<string, HTMLElement>();
  private readonly html = new Map<string, string>();
  private readonly sizes = new Map<string, Size>();
  private design: Design | null = null;
  private deco: Decorations = { issues: new Map(), earliest: null, trial: null, highlight: null };
  private drag: Drag | null = null;
  private space = false;
  private dropTarget: HTMLElement | null = null;

  constructor(
    parent: HTMLElement,
    private readonly hooks: CanvasHooks,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'canvas';
    this.el.tabIndex = 0;
    this.world = document.createElement('div');
    this.world.className = 'world';
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.classList.add('edges');
    this.edgeLayer = document.createElementNS(SVG_NS, 'g');
    this.temp = document.createElementNS(SVG_NS, 'path');
    this.temp.classList.add('temp-edge');
    svg.append(this.edgeLayer, this.temp);
    // Link labels sit above the nodes, so a long link crossing a column keeps its label readable.
    const labels = document.createElementNS(SVG_NS, 'svg');
    labels.classList.add('edges', 'edge-labels');
    this.labelLayer = document.createElementNS(SVG_NS, 'g');
    labels.append(this.labelLayer);
    this.world.append(svg, labels);
    this.band = document.createElement('div');
    this.band.className = 'band';
    this.band.hidden = true;
    this.el.append(this.world, this.band);
    parent.append(this.el);

    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    this.el.addEventListener('pointerup', (e) => this.up(e));
    this.el.addEventListener('pointercancel', () => this.cancelDrag());
    this.el.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    this.el.addEventListener('dblclick', (e) => this.dblclick(e));
    this.el.addEventListener('dragover', (e) => {
      if (e.dataTransfer?.types.includes('application/x-atelier-kind')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });
    this.el.addEventListener('drop', (e) => {
      const kind = e.dataTransfer?.getData('application/x-atelier-kind') as NodeKind | undefined;
      if (!kind) return;
      e.preventDefault();
      this.hooks.dropKind(kind, this.toWorld(e.clientX, e.clientY));
    });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !typing(e.target)) {
        this.space = true;
        this.el.classList.add('grab');
        if (e.target === document.body || e.target === this.el) e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.space = false;
        this.el.classList.remove('grab');
      }
    });
    this.applyView();
  }

  // -------------------------------------------------------------------------------------------------
  // Rendering

  render(design: Design, deco: Decorations): void {
    this.design = design;
    this.deco = deco;
    this.el.classList.toggle('trial', this.mode === 'trial');
    const alive = new Set<string>();
    for (const n of design.nodes) {
      alive.add(n.id);
      let el = this.nodeEls.get(n.id);
      if (!el) {
        el = document.createElement('div');
        el.dataset.id = n.id;
        this.world.append(el);
        this.nodeEls.set(n.id, el);
      }
      const html = this.nodeHtml(design, n);
      if (this.html.get(n.id) !== html) {
        el.innerHTML = html;
        this.html.set(n.id, html);
        this.sizes.delete(n.id);
      }
      el.className = this.nodeClass(n);
      el.style.transform = `translate(${n.x}px, ${n.y}px)`;
    }
    for (const [id, el] of this.nodeEls) {
      if (alive.has(id)) continue;
      el.remove();
      this.nodeEls.delete(id);
      this.html.delete(id);
      this.sizes.delete(id);
      this.selected.delete(id);
    }
    if (this.selectedEdge && !design.edges.some((e) => e.id === this.selectedEdge)) this.selectedEdge = null;
    this.drawEdges();
  }

  sizeOf(id: string): Size {
    let s = this.sizes.get(id);
    if (!s) {
      const el = this.nodeEls.get(id);
      s = el ? { w: el.offsetWidth, h: el.offsetHeight } : { w: 200, h: 80 };
      this.sizes.set(id, s);
    }
    return s;
  }

  private nodeClass(n: DesignNode): string {
    const c = ['node', `k-${n.kind}`];
    if (this.selected.has(n.id)) c.push('selected');
    const issues = this.deco.issues.get(n.id);
    if (issues?.some((i) => i.severity === 'error')) c.push('has-error');
    else if (issues?.some((i) => i.severity === 'warning')) c.push('has-warning');
    if (this.deco.highlight) c.push(this.deco.highlight.has(n.id) ? 'match' : 'dim');
    const s = this.deco.trial?.state.get(n.id);
    if (s) c.push(`t-${s}`);
    return c.join(' ');
  }

  private nodeHtml(d: Design, n: DesignNode): string {
    const info = KIND_INFO[n.kind];
    const issues = this.deco.issues.get(n.id) ?? [];
    const errors = issues.filter((i) => i.severity === 'error').length;
    const warnings = issues.filter((i) => i.severity === 'warning').length;
    const badge = errors
      ? `<span class="badge err" title="${errors} erreur${errors > 1 ? 's' : ''}">${errors}</span>`
      : warnings
        ? `<span class="badge warn" title="${warnings} avertissement${warnings > 1 ? 's' : ''}">${warnings}</span>`
        : '';
    const ports = `<span class="port in" title="Entrée : ce qu’il faut"></span><span class="port out" title="Sortie : glisser vers ce que ce nœud permet"></span>`;
    const trial = this.deco.trial;

    if (n.kind === 'any' || n.kind === 'not') {
      return `${ports}<div class="gate"><b>${info.label}</b><small>${esc(labelOf(d, n).toLowerCase())}</small></div>${badge}`;
    }

    const chips: string[] = [];
    if ((n.kind === 'tech' || n.kind === 'building') && n.age) {
      const age = d.ages.find((a) => a.id === n.age);
      if (age) chips.push(`<span class="chip age" style="--c:${esc(age.color)}">${esc(age.name)}</span>`);
    }
    if ((n.kind === 'tech' || n.kind === 'building' || n.kind === 'resource') && n.start) chips.push('<span class="chip start" title="Disponible dès le départ">départ</span>');
    if ((n.kind === 'building' || n.kind === 'resource') && n.game) chips.push('<span class="chip game" title="Existe dans le jeu actuel">en jeu</span>');
    if (n.kind === 'event' && n.repeat) chips.push('<span class="chip" title="Peut revenir">↻</span>');
    if (trial && n.kind === 'building' && (trial.built[n.id] ?? 0) > 0) chips.push(`<span class="chip count">× ${trial.built[n.id]}</span>`);
    if (trial && n.kind === 'event' && trial.happened[n.id] !== undefined) chips.push(`<span class="chip count">jour ${fmt(trial.happened[n.id]!)}</span>`);
    const earliest = this.deco.earliest?.get(n.id);
    if (earliest !== undefined && earliest !== Infinity && n.kind !== 'threshold') chips.push(`<span class="chip pace" title="Jours de recherche avant qu’il soit possible, au plus tôt">≥ j ${fmt(Math.round(earliest))}</span>`);

    const facts: string[] = [];
    let extra = '';
    switch (n.kind) {
      case 'tech':
        if (n.cost.length) facts.push(esc(costLabel(d, n.cost)));
        if (!n.start) facts.push(`${fmt(n.days)} j de recherche`);
        facts.push(...effectLines(d, n.effects));
        break;
      case 'building': {
        if (n.cost.length) facts.push(esc(costLabel(d, n.cost)));
        facts.push(...effectLines(d, n.effects));
        const url = spriteUrl(n.sprite);
        if (url) extra = `<img class="thumb" src="${esc(url)}" alt="" draggable="false">`;
        break;
      }
      case 'event':
        facts.push(esc(frequencyLabel(d, n)) + (n.repeat && n.cooldown ? `, délai ${fmt(n.cooldown)} j` : ''));
        if (n.message.trim()) facts.push(`<i>${esc(n.message)}</i>`);
        facts.push(...effectLines(d, n.effects));
        if (n.choices.length) facts.push(`${n.choices.length} choix : ${esc(n.choices.map((c) => c.label || '…').join(' / '))}`);
        break;
      case 'resource':
      case 'threshold':
        break;
    }
    const title = n.kind === 'threshold' ? `<div class="title big">${esc(labelOf(d, n))}</div>` : `<div class="title">${esc(labelOf(d, n))}</div>`;
    return `${ports}<header><span class="kind">${info.label}</span>${chips.join('')}${badge}</header><div class="main">${title}${extra}</div>${
      facts.length ? `<ul class="facts">${facts.map((f) => `<li>${f}</li>`).join('')}</ul>` : ''
    }`;
  }

  drawEdges(): void {
    const d = this.design;
    if (!d) return;
    const pos = new Map(d.nodes.map((n) => [n.id, n] as const));
    const trial = this.deco.trial;
    const focus = this.selected;
    let out = '';
    let labels = '';
    for (const e of d.edges) {
      const a = pos.get(e.from);
      const b = pos.get(e.to);
      if (!a || !b) continue;
      const sa = this.sizeOf(a.id);
      const sb = this.sizeOf(b.id);
      const x1 = a.x + sa.w;
      const y1 = a.y + sa.h / 2;
      const x2 = b.x;
      const y2 = b.y + sb.h / 2;
      const path = curve(x1, y1, x2, y2);
      const cls = ['edge'];
      if (e.id === this.selectedEdge) cls.push('selected');
      else if (focus.size && (focus.has(e.from) || focus.has(e.to))) cls.push('focus');
      if (trial) cls.push(trial.edgeOk.get(e.id) ? 'ok' : 'off');
      if (this.deco.highlight && !(this.deco.highlight.has(e.from) && this.deco.highlight.has(e.to))) cls.push('dim');
      const color = KIND_INFO[a.kind].color;
      let label = '';
      if (e.amount > 0 && (a.kind === 'building' || a.kind === 'resource')) label = `≥ ${fmt(e.amount)}`;
      if (e.within > 0 && a.kind === 'event') label = `≤ ${fmt(e.within)} j`;
      out += `<g class="${cls.join(' ')}" data-edge="${esc(e.id)}" style="--c:${color}">`;
      out += `<path class="hit" d="${path}"/><path class="line" d="${path}"/>`;
      out += `<path class="tip" d="M${x2 - 8} ${y2 - 4.5}L${x2} ${y2}L${x2 - 8} ${y2 + 4.5}Z"/>`;
      out += '</g>';
      if (label) {
        const at = this.labelSpot(d, x1, y1, x2, y2);
        labels += `<text class="${cls.join(' ')}" style="--c:${color}" x="${at.x}" y="${at.y + 4}">${esc(label)}</text>`;
      }
    }
    this.edgeLayer.innerHTML = out;
    this.labelLayer.innerHTML = labels;
  }

  /** The point of a link nearest its middle that no node covers, for its label. */
  private labelSpot(d: Design, x1: number, y1: number, x2: number, y2: number): { x: number; y: number } {
    const covered = (p: { x: number; y: number }) =>
      d.nodes.some((n) => {
        const s = this.sizeOf(n.id);
        return p.x > n.x - 18 && p.x < n.x + s.w + 18 && p.y > n.y - 8 && p.y < n.y + s.h + 8;
      });
    for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88]) {
      const p = curvePoint(x1, y1, x2, y2, t);
      if (!covered(p)) return p;
    }
    return curvePoint(x1, y1, x2, y2, 0.5);
  }

  // -------------------------------------------------------------------------------------------------
  // View

  applyView(): void {
    const { x, y, zoom } = this.view;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    this.el.style.backgroundSize = `${GRID * zoom}px ${GRID * zoom}px`;
    this.el.style.backgroundPosition = `${x}px ${y}px`;
    this.hooks.viewChanged(this.view);
  }

  toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return { x: (clientX - r.left - this.view.x) / this.view.zoom, y: (clientY - r.top - this.view.y) / this.view.zoom };
  }

  /** The world point at the middle of the screen. */
  center(): { x: number; y: number } {
    const r = this.el.getBoundingClientRect();
    return this.toWorld(r.left + r.width / 2, r.top + r.height / 2);
  }

  zoomBy(factor: number, clientX?: number, clientY?: number): void {
    const r = this.el.getBoundingClientRect();
    const cx = clientX ?? r.left + r.width / 2;
    const cy = clientY ?? r.top + r.height / 2;
    const before = this.toWorld(cx, cy);
    this.view.zoom = clamp(this.view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    this.view.x = cx - r.left - before.x * this.view.zoom;
    this.view.y = cy - r.top - before.y * this.view.zoom;
    this.applyView();
  }

  /** Frames the given nodes (all of them by default). */
  fit(ids?: string[]): void {
    const box = this.bounds(ids);
    const r = this.el.getBoundingClientRect();
    if (!box || !r.width) return;
    const pad = 60;
    const zoom = clamp(Math.min((r.width - pad * 2) / (box.x1 - box.x0), (r.height - pad * 2) / (box.y1 - box.y0), 1), MIN_ZOOM, MAX_ZOOM);
    this.view = { zoom, x: r.width / 2 - ((box.x0 + box.x1) / 2) * zoom, y: r.height / 2 - ((box.y0 + box.y1) / 2) * zoom };
    this.animate();
  }

  /** Frames everything if it stays readable; otherwise shows the start of the tree at a readable zoom. */
  fitStart(): void {
    const box = this.bounds();
    const r = this.el.getBoundingClientRect();
    if (!box || !r.width) return;
    const readable = 0.6;
    const zoom = Math.min((r.width - 120) / (box.x1 - box.x0), (r.height - 120) / (box.y1 - box.y0), 1);
    if (zoom >= readable) return this.fit();
    this.view = { zoom: readable, x: 60 - box.x0 * readable, y: r.height / 2 - ((box.y0 + box.y1) / 2) * readable };
    this.applyView();
  }

  private bounds(ids?: string[]): { x0: number; y0: number; x1: number; y1: number } | null {
    const d = this.design;
    if (!d) return null;
    const nodes = ids ? d.nodes.filter((n) => ids.includes(n.id)) : d.nodes;
    if (!nodes.length) return null;
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const n of nodes) {
      const s = this.sizeOf(n.id);
      box.x0 = Math.min(box.x0, n.x);
      box.y0 = Math.min(box.y0, n.y);
      box.x1 = Math.max(box.x1, n.x + s.w);
      box.y1 = Math.max(box.y1, n.y + s.h);
    }
    return box;
  }

  /** Brings a node to the middle of the screen without changing the zoom (unless it is tiny). */
  reveal(id: string): void {
    const n = this.design?.nodes.find((m) => m.id === id);
    if (!n) return;
    const r = this.el.getBoundingClientRect();
    const s = this.sizeOf(id);
    const zoom = Math.max(this.view.zoom, 0.7);
    this.view = { zoom, x: r.width / 2 - (n.x + s.w / 2) * zoom, y: r.height / 2 - (n.y + s.h / 2) * zoom };
    this.animate();
  }

  private animate(): void {
    this.world.classList.add('animate');
    this.applyView();
    setTimeout(() => this.world.classList.remove('animate'), 260);
  }

  // -------------------------------------------------------------------------------------------------
  // Selection

  select(ids: Iterable<string>, edge: string | null = null): void {
    this.selected = new Set(ids);
    this.selectedEdge = edge;
    this.refreshSelection();
    this.hooks.selectionChanged();
  }

  private refreshSelection(): void {
    for (const [id, el] of this.nodeEls) el.classList.toggle('selected', this.selected.has(id));
    this.drawEdges();
  }

  // -------------------------------------------------------------------------------------------------
  // Pointer

  private down(ev: PointerEvent): void {
    if (!this.design) return;
    this.el.focus({ preventScroll: true });
    const target = ev.target as Element;
    const nodeEl = target.closest<HTMLElement>('.node');
    const port = target.closest('.port.out');
    const edgeEl = target.closest<SVGGElement>('[data-edge]');
    if (ev.button === 1 || (ev.button === 0 && this.space)) {
      this.startPan(ev);
      return;
    }
    if (ev.button !== 0) return;
    if (nodeEl && port && this.mode === 'edit') {
      this.drag = { kind: 'connect', from: nodeEl.dataset.id! };
      this.el.setPointerCapture(ev.pointerId);
      this.el.classList.add('connecting');
      this.move(ev);
      return;
    }
    if (nodeEl) {
      const id = nodeEl.dataset.id!;
      if (this.mode === 'trial') {
        this.drag = { kind: 'press', id, sx: ev.clientX, sy: ev.clientY };
        this.el.setPointerCapture(ev.pointerId);
        return;
      }
      if (ev.shiftKey || ev.metaKey || ev.ctrlKey) {
        const next = new Set(this.selected);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        this.select(next);
        if (!next.has(id)) return;
      } else if (!this.selected.has(id)) {
        this.select([id]);
      }
      const start = new Map<string, { x: number; y: number }>();
      for (const n of this.design.nodes) if (this.selected.has(n.id)) start.set(n.id, { x: n.x, y: n.y });
      this.drag = { kind: 'move', sx: ev.clientX, sy: ev.clientY, start, moved: false, id };
      this.el.setPointerCapture(ev.pointerId);
      return;
    }
    if (edgeEl && this.mode === 'edit') {
      this.select([], edgeEl.dataset.edge!);
      return;
    }
    if (ev.shiftKey && this.mode === 'edit') {
      this.drag = { kind: 'band', sx: ev.clientX, sy: ev.clientY, base: new Set(this.selected) };
      this.el.setPointerCapture(ev.pointerId);
      return;
    }
    this.startPan(ev);
  }

  private startPan(ev: PointerEvent): void {
    this.drag = { kind: 'pan', sx: ev.clientX, sy: ev.clientY, vx: this.view.x, vy: this.view.y, moved: false };
    this.el.setPointerCapture(ev.pointerId);
    this.el.classList.add('panning');
  }

  private move(ev: PointerEvent): void {
    const drag = this.drag;
    if (!drag || !this.design) return;
    switch (drag.kind) {
      case 'pan': {
        const dx = ev.clientX - drag.sx;
        const dy = ev.clientY - drag.sy;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        this.view.x = drag.vx + dx;
        this.view.y = drag.vy + dy;
        this.applyView();
        break;
      }
      case 'move': {
        const dx = (ev.clientX - drag.sx) / this.view.zoom;
        const dy = (ev.clientY - drag.sy) / this.view.zoom;
        if (!drag.moved) {
          if (Math.abs(dx) + Math.abs(dy) < 4 / this.view.zoom) return;
          drag.moved = true;
          this.hooks.beforeChange(`move:${performance.now()}`);
        }
        for (const n of this.design.nodes) {
          const s = drag.start.get(n.id);
          if (!s) continue;
          n.x = Math.round((s.x + dx) / SNAP) * SNAP;
          n.y = Math.round((s.y + dy) / SNAP) * SNAP;
          this.nodeEls.get(n.id)!.style.transform = `translate(${n.x}px, ${n.y}px)`;
        }
        this.drawEdges();
        break;
      }
      case 'connect': {
        const from = this.design.nodes.find((n) => n.id === drag.from);
        if (!from) return;
        const s = this.sizeOf(from.id);
        const p = this.toWorld(ev.clientX, ev.clientY);
        this.temp.setAttribute('d', curve(from.x + s.w, from.y + s.h / 2, p.x, p.y));
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.node') ?? null;
        const target = over && over.dataset.id !== drag.from ? over : null;
        if (target !== this.dropTarget) {
          this.dropTarget?.classList.remove('drop-target');
          target?.classList.add('drop-target');
          this.dropTarget = target;
        }
        break;
      }
      case 'band': {
        const r = this.el.getBoundingClientRect();
        const x0 = Math.min(drag.sx, ev.clientX);
        const y0 = Math.min(drag.sy, ev.clientY);
        const x1 = Math.max(drag.sx, ev.clientX);
        const y1 = Math.max(drag.sy, ev.clientY);
        Object.assign(this.band.style, { left: `${x0 - r.left}px`, top: `${y0 - r.top}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` });
        this.band.hidden = false;
        const a = this.toWorld(x0, y0);
        const b = this.toWorld(x1, y1);
        const next = new Set(drag.base);
        for (const n of this.design.nodes) {
          const s = this.sizeOf(n.id);
          if (n.x < b.x && n.x + s.w > a.x && n.y < b.y && n.y + s.h > a.y) next.add(n.id);
        }
        this.selected = next;
        this.refreshSelection();
        break;
      }
      case 'press':
        break;
    }
  }

  private up(ev: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    this.el.classList.remove('panning', 'connecting');
    if (this.el.hasPointerCapture(ev.pointerId)) this.el.releasePointerCapture(ev.pointerId);
    switch (drag.kind) {
      case 'pan':
        if (!drag.moved && this.mode === 'edit' && (this.selected.size || this.selectedEdge)) this.select([]);
        break;
      case 'move':
        if (drag.moved) this.hooks.changed();
        else if (!(ev.shiftKey || ev.metaKey || ev.ctrlKey) && this.selected.size > 1) this.select([drag.id]);
        break;
      case 'connect': {
        this.temp.removeAttribute('d');
        this.dropTarget?.classList.remove('drop-target');
        const target = this.dropTarget?.dataset.id;
        this.dropTarget = null;
        if (target) this.hooks.connect(drag.from, target);
        else if (document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.canvas') === this.el) {
          this.hooks.quickAdd(this.toWorld(ev.clientX, ev.clientY), { x: ev.clientX, y: ev.clientY }, drag.from);
        }
        break;
      }
      case 'band':
        this.band.hidden = true;
        this.hooks.selectionChanged();
        break;
      case 'press':
        if (Math.abs(ev.clientX - drag.sx) + Math.abs(ev.clientY - drag.sy) < 5) this.hooks.activate(drag.id, ev);
        break;
    }
  }

  private cancelDrag(): void {
    this.drag = null;
    this.band.hidden = true;
    this.temp.removeAttribute('d');
    this.el.classList.remove('panning', 'connecting');
  }

  private wheel(ev: WheelEvent): void {
    ev.preventDefault();
    // Pinch on a trackpad (and Ctrl + wheel) zooms; plain scrolling moves the canvas.
    if (ev.ctrlKey || ev.metaKey) {
      this.zoomBy(Math.exp(-ev.deltaY * 0.01), ev.clientX, ev.clientY);
      return;
    }
    const line = ev.deltaMode === 1 ? 16 : 1;
    this.view.x -= ev.deltaX * line;
    this.view.y -= ev.deltaY * line;
    this.applyView();
  }

  private dblclick(ev: MouseEvent): void {
    const target = ev.target as Element;
    const nodeEl = target.closest<HTMLElement>('.node');
    if (nodeEl) {
      if (this.mode === 'edit') this.hooks.activate(nodeEl.dataset.id!, ev);
      return;
    }
    if (target.closest('[data-edge]') || this.mode !== 'edit') return;
    this.hooks.quickAdd(this.toWorld(ev.clientX, ev.clientY), { x: ev.clientX, y: ev.clientY }, null);
  }
}

function effectLines(d: Design, effects: Effect[]): string[] {
  const lines = effects.slice(0, 3).map((e) => esc(effectLabel(d, e)));
  if (effects.length > 3) lines.push(`et ${effects.length - 3} autre${effects.length > 4 ? 's' : ''}`);
  return lines;
}

function handle(x1: number, y1: number, x2: number, y2: number): number {
  return x2 > x1 + 20 ? Math.max(30, (x2 - x1) * 0.5) : Math.max(80, Math.abs(x2 - x1) * 0.4 + Math.abs(y2 - y1) * 0.2);
}

function curve(x1: number, y1: number, x2: number, y2: number): string {
  const dx = handle(x1, y1, x2, y2);
  return `M${x1} ${y1}C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`;
}

function curvePoint(x1: number, y1: number, x2: number, y2: number, t: number): { x: number; y: number } {
  const dx = handle(x1, y1, x2, y2);
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const e = t * t * t;
  return { x: a * x1 + b * (x1 + dx) + c * (x2 - dx) + e * x2, y: (a + b) * y1 + (c + e) * y2 };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
