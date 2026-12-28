import './style.css';
import { arrange, evaluate, findIssues, graphOf, newTrial, pacingOf, stepsOf, type Issue, type Trial } from './analysis';
import { Canvas } from './canvas';
import type { Analysis, Ctx } from './context';
import { h, typing } from './dom';
import { History } from './history';
import { renderInspector } from './inspector';
import { KINDS, KIND_INFO, canConnect, createNode, emptyDesign, labelOf, newId, normalize, serialize, type Design, type NodeKind } from './model';
import { seedDesign } from './seed';
import { Sidebar } from './sidebar';
import { downloadJson, readJsonFile, Store } from './storage';

const VIEW_KEY = 'atelier.vue';

class App implements Ctx {
  design: Design = emptyDesign();
  mode: 'edit' | 'trial' = 'edit';
  trial: Trial = newTrial(this.design);
  analysis!: Analysis;
  showPacing = false;
  search = '';

  private readonly store = new Store();
  private readonly history = new History();
  private readonly canvas: Canvas;
  private readonly sidebar: Sidebar;
  private readonly inspector: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly status: HTMLElement;
  private readonly buttons: Record<string, HTMLButtonElement> = {};
  private menu: HTMLElement | null = null;
  private inspected = '';

  constructor(root: HTMLElement) {
    const btn = (key: string, label: string, title: string, onClick: () => void, cls = '') =>
      (this.buttons[key] = h('button', { type: 'button', class: cls, title, onclick: onClick }, label));
    const fileInput = h('input', {
      type: 'file',
      accept: '.json,application/json',
      hidden: true,
      onchange: () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (file) void this.importFile(file);
      },
    });
    this.status = h('span', { class: 'status' });
    this.banner = h('div', { class: 'banner', hidden: true });
    const top = h(
      'header',
      { class: 'top' },
      h('div', { class: 'brand' }, h('b', {}, 'Atelier'), h('span', {}, 'arbre des techniques et événements')),
      h(
        'div',
        { class: 'modes', role: 'tablist' },
        btn('edit', 'Édition', 'Construire l’arbre', () => this.setMode('edit'), 'mode'),
        btn('trial', 'Essai', 'Jouer l’arbre à la main (T)', () => this.setMode('trial'), 'mode'),
      ),
      h(
        'div',
        { class: 'tools' },
        btn('undo', 'Annuler', 'Annuler (⌘Z)', () => this.undo()),
        btn('redo', 'Rétablir', 'Rétablir (⇧⌘Z)', () => this.redo()),
        btn('arrange', 'Ranger', 'Ranger tout l’arbre en colonnes de prérequis', () => this.arrangeAll()),
        btn('fit', 'Cadrer', 'Tout voir (F)', () => this.canvas.fit()),
      ),
      h(
        'div',
        { class: 'file' },
        this.status,
        btn('export', 'Exporter', 'Télécharger l’arbre en JSON', () => downloadJson(this.design)),
        btn('import', 'Importer', 'Remplacer l’arbre par un fichier JSON', () => fileInput.click()),
        btn('new', 'Nouveau…', 'Repartir d’un arbre vide ou du modèle', () => this.openNewMenu()),
        fileInput,
      ),
    );
    // Declared before the canvas, whose first paint reports the zoom.
    const zoomLabel: HTMLButtonElement = h('button', { type: 'button', title: 'Revenir à 100 % (0)', onclick: () => this.canvas.zoomBy(1 / this.canvas.view.zoom) }, '100 %');
    const left = h('aside', { class: 'left' });
    const middle = h('main', { class: 'middle' });
    this.inspector = h('aside', { class: 'right' });
    root.append(top, this.banner, h('div', { class: 'body' }, left, middle, this.inspector));

    this.canvas = new Canvas(middle, {
      selectionChanged: () => this.refreshPanels(true),
      beforeChange: (key) => this.history.record(JSON.stringify(this.design), key),
      changed: () => this.changed(true),
      connect: (from, to) => this.connect(from, to),
      quickAdd: (world, client, from) => this.openQuickAdd(world, client, from),
      dropKind: (kind, world) => this.addNode(kind, world),
      activate: (id, ev) => this.activate(id, ev),
      viewChanged: (view) => {
        if (zoomLabel) zoomLabel.textContent = `${Math.round(view.zoom * 100)} %`;
      },
    });
    const zoom = h(
      'div',
      { class: 'zoom' },
      h('button', { type: 'button', title: 'Dézoomer (−)', onclick: () => this.canvas.zoomBy(1 / 1.25) }, '−'),
      zoomLabel,
      h('button', { type: 'button', title: 'Zoomer (+)', onclick: () => this.canvas.zoomBy(1.25) }, '+'),
    );
    middle.append(zoom, h('div', { class: 'legend-strip' }, ...KINDS.slice(0, 5).map((k) => h('span', { style: `--c:${KIND_INFO[k].color}` }, KIND_INFO[k].label))));
    this.sidebar = new Sidebar(left, () => this);
    this.store.onChange = () => this.paintStatus();

    window.addEventListener('keydown', (e) => this.key(e));
    window.addEventListener('focus', () => void this.checkDisk());
    window.addEventListener('beforeunload', (e) => {
      if (this.store.state === 'pending' || this.store.state === 'saving') {
        void this.store.flush();
        e.preventDefault();
      }
    });
    setInterval(() => this.saveView(), 2000);
  }

  async start(): Promise<void> {
    const { design, fresh } = await this.store.load();
    this.design = design;
    this.trial = newTrial(design);
    this.refresh(true);
    const view = this.loadView();
    if (fresh || design.nodes.every((n) => n.x === 0 && n.y === 0)) {
      this.layoutNow();
      if (this.store.state !== 'blocked') this.store.schedule(this.design, 0);
      this.canvas.fitStart();
    } else if (view) {
      this.canvas.view = view;
      this.canvas.applyView();
    } else this.canvas.fitStart();
    this.paintStatus();
  }

  // -------------------------------------------------------------------------------------------------
  // Ctx

  get selection(): { nodes: string[]; edge: string | null } {
    return { nodes: [...this.canvas.selected], edge: this.canvas.selectedEdge };
  }

  mutate(key: string, fn: () => void, rebuild = false): void {
    this.history.record(JSON.stringify(this.design), key);
    fn();
    if (rebuild) this.history.seal();
    this.changed(rebuild);
  }

  trialDo(fn: (t: Trial) => void): void {
    fn(this.trial);
    this.refresh(true);
  }

  select(nodes: string[], edge: string | null = null): void {
    this.canvas.select(nodes, edge);
  }

  reveal(id: string): void {
    this.canvas.reveal(id);
  }

  addNode(kind: NodeKind, at?: { x: number; y: number }, from: string | null = null): void {
    const p = at ?? this.canvas.center();
    this.mutate(
      'add',
      () => {
        const n = createNode(this.design, kind, p.x - 100, p.y - 30);
        // A node drawn out of another one starts in the same age.
        const source = from ? this.design.nodes.find((m) => m.id === from) : undefined;
        if (source && 'age' in source && 'age' in n) n.age = source.age;
        this.design.nodes.push(n);
        if (from && canConnect(this.design, from, n.id)) this.design.edges.push({ id: newId(this.design, 'l'), from, to: n.id, amount: 0, within: 0 });
        this.canvas.selected = new Set([n.id]);
        this.canvas.selectedEdge = null;
      },
      true,
    );
    this.focusName();
  }

  connect(from: string, to: string): void {
    if (!canConnect(this.design, from, to)) {
      this.flash(from === to ? 'Un nœud ne peut pas se demander lui-même.' : 'Ce lien existe déjà.');
      return;
    }
    if (this.design.edges.some((e) => e.from === to && e.to === from)) this.flash('Attention : le lien inverse existe aussi, ce qui fait une boucle.');
    this.mutate('connect', () => this.design.edges.push({ id: newId(this.design, 'l'), from, to, amount: 0, within: 0 }), true);
  }

  removeSelection(): void {
    const nodes = new Set(this.canvas.selected);
    const edge = this.canvas.selectedEdge;
    if (!nodes.size && !edge) return;
    this.mutate(
      'remove',
      () => {
        this.design.nodes = this.design.nodes.filter((n) => !nodes.has(n.id));
        this.design.edges = this.design.edges.filter((e) => e.id !== edge && !nodes.has(e.from) && !nodes.has(e.to));
      },
      true,
    );
    this.select([]);
  }

  duplicateSelection(): void {
    const ids = new Set(this.canvas.selected);
    if (!ids.size) return;
    const map = new Map<string, string>();
    this.mutate(
      'duplicate',
      () => {
        for (const n of this.design.nodes.filter((m) => ids.has(m.id))) {
          const copy = structuredClone(n);
          copy.id = newId(this.design, KIND_INFO[n.kind].prefix);
          copy.x += 32;
          copy.y += 32;
          if ('name' in copy && copy.name) copy.name = `${copy.name} (copie)`;
          map.set(n.id, copy.id);
          this.design.nodes.push(copy);
        }
        // Links between copied nodes are copied too.
        for (const e of [...this.design.edges]) {
          if (map.has(e.from) && map.has(e.to)) this.design.edges.push({ ...e, id: newId(this.design, 'l'), from: map.get(e.from)!, to: map.get(e.to)! });
        }
      },
      true,
    );
    this.select([...map.values()]);
  }

  setSearch(text: string): void {
    this.search = text;
    this.refresh(false);
  }

  setShowPacing(on: boolean): void {
    this.showPacing = on;
    this.refresh(false);
  }

  resetTrial(): void {
    this.trial = newTrial(this.design);
    this.refresh(true);
  }

  // -------------------------------------------------------------------------------------------------
  // Refresh

  private changed(rebuild: boolean): void {
    this.store.schedule(this.design);
    this.refresh(rebuild);
  }

  private refresh(rebuildInspector: boolean): void {
    const g = graphOf(this.design);
    const steps = stepsOf(this.design, g);
    const issues = findIssues(this.design, g, steps);
    const byNode = new Map<string, Issue[]>();
    for (const i of issues) if (i.node) (byNode.get(i.node) ?? byNode.set(i.node, []).get(i.node)!).push(i);
    const trial = this.mode === 'trial' ? evaluate(this.design, this.trial, g) : null;
    this.analysis = { issues, byNode, steps, pacing: pacingOf(this.design, g), trial };
    const q = this.search.trim().toLowerCase();
    this.canvas.mode = this.mode;
    this.canvas.render(this.design, {
      issues: byNode,
      earliest: this.showPacing && this.mode === 'edit' ? this.analysis.pacing.earliest : null,
      trial: trial ? { state: trial.state, edgeOk: trial.edgeOk, built: this.trial.built, happened: this.trial.happened } : null,
      highlight: q ? new Set(this.design.nodes.filter((n) => labelOf(this.design, n).toLowerCase().includes(q) || n.id.includes(q)).map((n) => n.id)) : null,
    });
    this.refreshPanels(rebuildInspector);
  }

  private refreshPanels(rebuildInspector: boolean): void {
    this.sidebar.render();
    // The inspector is rebuilt when what it shows changes, not on every keystroke inside it.
    const key = `${this.mode}|${[...this.canvas.selected].join(',')}|${this.canvas.selectedEdge ?? ''}`;
    if (rebuildInspector || key !== this.inspected || !this.inspector.contains(document.activeElement)) {
      this.inspected = key;
      renderInspector(this.inspector, this);
    }
    this.buttons.undo!.disabled = !this.history.canUndo;
    this.buttons.redo!.disabled = !this.history.canRedo;
    this.buttons.edit!.classList.toggle('on', this.mode === 'edit');
    this.buttons.trial!.classList.toggle('on', this.mode === 'trial');
    this.buttons.arrange!.disabled = this.mode !== 'edit';
    document.title = `${this.design.title} · Atelier`;
  }

  // -------------------------------------------------------------------------------------------------
  // Commands

  private setMode(mode: 'edit' | 'trial'): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.closeMenu();
    this.refresh(true);
  }

  private undo(): void {
    const prev = this.history.undo(JSON.stringify(this.design));
    if (prev === null) return;
    this.design = JSON.parse(prev) as Design;
    this.changed(true);
  }

  private redo(): void {
    const next = this.history.redo(JSON.stringify(this.design));
    if (next === null) return;
    this.design = JSON.parse(next) as Design;
    this.changed(true);
  }

  private arrangeAll(): void {
    this.mutate('arrange', () => this.layoutNow(), true);
    this.canvas.fit();
  }

  private layoutNow(): void {
    const pos = arrange(this.design, (id) => this.canvas.sizeOf(id));
    for (const n of this.design.nodes) {
      const p = pos.get(n.id);
      if (p) Object.assign(n, p);
    }
    this.refresh(false);
  }

  private replaceDesign(design: Design, label: string): void {
    this.history.record(JSON.stringify(this.design), `replace:${performance.now()}`);
    this.history.seal();
    this.design = design;
    this.trial = newTrial(design);
    this.canvas.select([]);
    if (design.nodes.every((n) => n.x === 0 && n.y === 0)) this.layoutNow();
    this.changed(true);
    this.canvas.fit();
    this.flash(label);
  }

  private async importFile(file: File): Promise<void> {
    try {
      this.replaceDesign(await readJsonFile(file), `« ${file.name} » importé. ⌘Z pour revenir en arrière.`);
    } catch (err) {
      this.flash(`Import impossible : ${(err as Error).message}`);
    }
  }

  private activate(id: string, ev: MouseEvent): void {
    if (this.mode === 'edit') {
      this.select([id]);
      this.focusName();
      return;
    }
    const n = this.design.nodes.find((m) => m.id === id);
    const state = this.analysis.trial?.state.get(id);
    this.select([id]);
    if (!n || state !== 'open' || ev.shiftKey) return;
    if (n.kind === 'tech') this.trialDo((t) => t.researched.push(id));
    else if (n.kind === 'building') this.trialDo((t) => (t.built[id] = (t.built[id] ?? 0) + 1));
    else if (n.kind === 'event') this.trialDo((t) => (t.happened[id] = t.day));
  }

  private focusName(): void {
    requestAnimationFrame(() => {
      const input = this.inspector.querySelector<HTMLInputElement>('[data-role="name"]');
      input?.focus();
      input?.select();
    });
  }

  private key(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      if (this.menu) this.closeMenu();
      else if (!typing(e.target)) this.select([]);
      return;
    }
    if (typing(e.target)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      this.redo();
    } else if (mod && e.key.toLowerCase() === 'd' && this.mode === 'edit') {
      e.preventDefault();
      this.duplicateSelection();
    } else if (mod && e.key.toLowerCase() === 'a' && this.mode === 'edit') {
      e.preventDefault();
      this.select(this.design.nodes.map((n) => n.id));
    } else if (!mod && e.key === '/') {
      e.preventDefault();
      this.sidebar.focusSearch();
    } else if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void this.store.flush();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.mode === 'edit') {
      e.preventDefault();
      this.removeSelection();
    } else if (!mod && e.key.toLowerCase() === 'f') {
      const sel = [...this.canvas.selected];
      this.canvas.fit(sel.length ? sel : undefined);
    } else if (!mod && e.key.toLowerCase() === 't') {
      this.setMode(this.mode === 'edit' ? 'trial' : 'edit');
    } else if (!mod && (e.key === '+' || e.key === '=')) {
      this.canvas.zoomBy(1.25);
    } else if (!mod && e.key === '-') {
      this.canvas.zoomBy(1 / 1.25);
    } else if (!mod && e.key === '0') {
      this.canvas.zoomBy(1 / this.canvas.view.zoom);
    }
  }

  // -------------------------------------------------------------------------------------------------
  // Menus

  private openQuickAdd(world: { x: number; y: number }, client: { x: number; y: number }, from: string | null): void {
    const items = KINDS.map((k) =>
      h(
        'button',
        { type: 'button', style: `--c:${KIND_INFO[k].color}`, onclick: () => (this.closeMenu(), this.addNode(k, { x: world.x + 100, y: world.y + 30 }, from)) },
        h('span', { class: 'dot' }),
        KIND_INFO[k].label,
      ),
    );
    const title = from ? `Nouveau nœud qui demande « ${labelOf(this.design, this.design.nodes.find((n) => n.id === from)!)} »` : 'Nouveau nœud';
    this.openMenu(client, h('div', { class: 'menu-title' }, title), ...items);
  }

  private openNewMenu(): void {
    const r = this.buttons.new!.getBoundingClientRect();
    this.openMenu(
      { x: r.right - 260, y: r.bottom + 6 },
      h('div', { class: 'menu-title' }, 'Remplacer l’arbre affiché (⌘Z pour revenir)'),
      h('button', { type: 'button', onclick: () => (this.closeMenu(), this.replaceDesign(emptyDesign(), 'Arbre vide.')) }, 'Arbre vide'),
      h('button', { type: 'button', onclick: () => (this.closeMenu(), this.replaceDesign(seedDesign(), 'Modèle de départ chargé.')) }, 'Modèle de départ (tiré de la recherche)'),
    );
  }

  private openMenu(at: { x: number; y: number }, ...children: HTMLElement[]): void {
    this.closeMenu();
    const menu = h('div', { class: 'menu' }, ...children);
    document.body.append(menu);
    const w = menu.offsetWidth;
    const ht = menu.offsetHeight;
    menu.style.left = `${Math.max(8, Math.min(at.x, innerWidth - w - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(at.y, innerHeight - ht - 8))}px`;
    this.menu = menu;
    setTimeout(() => window.addEventListener('pointerdown', this.outside, true));
  }

  private readonly outside = (e: PointerEvent) => {
    if (this.menu && !this.menu.contains(e.target as Node)) this.closeMenu();
  };

  private closeMenu(): void {
    this.menu?.remove();
    this.menu = null;
    window.removeEventListener('pointerdown', this.outside, true);
  }

  // -------------------------------------------------------------------------------------------------
  // Saving

  private paintStatus(): void {
    const s = this.store;
    const text: Record<typeof s.state, string> = {
      saved: `Enregistré dans ${s.where}`,
      pending: 'Modifié…',
      saving: 'Enregistrement…',
      error: 'Non enregistré',
      conflict: 'Conflit',
      blocked: 'Non enregistré',
    };
    this.status.textContent = text[s.state];
    this.status.className = `status ${s.state}`;
    this.status.title = s.message || (s.mode === 'browser' ? 'Copie construite : les modifications restent dans ce navigateur. Exportez pour les garder.' : '');
    const show = s.state === 'error' || s.state === 'conflict' || s.state === 'blocked';
    this.banner.hidden = !show;
    if (!show) return;
    const actions: HTMLElement[] = [];
    if (s.state === 'conflict' && s.conflict) {
      const disk = s.conflict;
      actions.push(
        h('button', { type: 'button', onclick: () => this.replaceFromDisk(disk) }, 'Charger la version du disque'),
        h('button', { type: 'button', onclick: () => void s.overwrite(this.design) }, 'Garder la mienne'),
      );
    }
    if (s.state === 'blocked') actions.push(h('button', { type: 'button', onclick: () => void s.overwrite(this.design) }, 'Écraser le fichier avec l’arbre affiché'));
    this.banner.replaceChildren(h('span', {}, s.message), ...actions);
  }

  private replaceFromDisk(disk: { content: string; version: string | null }): void {
    try {
      const before = JSON.stringify(this.design);
      const design = this.store.adopt(disk);
      this.history.record(before, `disk:${performance.now()}`);
      this.history.seal();
      this.design = design;
      this.refresh(true);
      this.flash('Version du disque chargée. ⌘Z pour retrouver la vôtre.');
    } catch (err) {
      this.flash(`Fichier du disque illisible : ${(err as Error).message}`);
    }
  }

  /** Back to the window: pick up edits made to the file meanwhile (git, a text editor). */
  private async checkDisk(): Promise<void> {
    const disk = await this.store.changedOnDisk();
    if (!disk) return;
    if (this.store.state === 'saved') {
      try {
        normalize(JSON.parse(disk.content));
      } catch {
        return;
      }
      const same = serialize(this.design) === disk.content;
      const design = this.store.adopt(disk);
      if (same) return;
      this.history.record(JSON.stringify(this.design), `disk:${performance.now()}`);
      this.history.seal();
      this.design = design;
      this.refresh(true);
      this.flash('Le fichier avait changé sur le disque : arbre rechargé. ⌘Z pour revenir.');
    } else if (this.store.state === 'pending') {
      this.store.raiseConflict(disk);
    }
  }

  private flash(text: string): void {
    const el = h('div', { class: 'toast' }, text);
    document.body.append(el);
    setTimeout(() => el.classList.add('out'), 3200);
    setTimeout(() => el.remove(), 3700);
  }

  private saveView(): void {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(this.canvas.view));
    } catch {
      // The view is a convenience only.
    }
  }

  private loadView(): { x: number; y: number; zoom: number } | null {
    try {
      const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null') as { x: number; y: number; zoom: number } | null;
      return v && [v.x, v.y, v.zoom].every(Number.isFinite) ? v : null;
    } catch {
      return null;
    }
  }
}

void new App(document.getElementById('app')!).start();
