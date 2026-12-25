import { buildError, canDemolish, refundOf } from '../game/actions';
import { BALANCE } from '../game/balance';
import { BUILDINGS, BUILD_MENU, FORESTS, type BuildingDef } from '../game/defs';
import { arrivalBlock, fieldsInRange, findBuilding, findForest, foodToWelcome, forestsInRange, housing, population, workersOf, type Game } from '../game/game';
import { dayOf, objectives } from '../game/objectives';
import { buildingIssue } from '../game/status';
import type { Building, BuildingKind, Forest } from '../game/types';
import { PALETTE } from '../render/palette';
import type { Selection } from '../render/renderer';
import type { SpriteSet } from '../render/sprites';
import { copyOf, el, icon, pixelSize, setClass, setText, swatch } from './dom';

export interface HudActions {
  pickTool(kind: BuildingKind | null): void;
  setSpeed(speed: number): void;
  zoom(direction: number): void;
  setSlots(id: number, slots: number): void;
  demolish(id: number): void;
  deselect(): void;
  newGame(): void;
  resume(): void;
  openMenu(): void;
}

export interface HudView {
  game: Game;
  tool: BuildingKind | null;
  selection: Selection;
  speed: number;
}

/** Same breakpoint as the stylesheet's small-screen rules. */
const NARROW = window.matchMedia('(max-width: 760px)');

const SPEEDS: { speed: number; label: string; title: string }[] = [
  { speed: 0, label: '❚❚', title: 'Pause (Espace)' },
  { speed: 1, label: '▶', title: 'Vitesse normale (1)' },
  { speed: 2, label: '▶▶', title: 'Vitesse ×2 (2)' },
  { speed: 4, label: '▶▶▶', title: 'Vitesse ×4 (3)' },
];

const JOBS = [
  { key: 'idle', colour: PALETTE.white, label: 'sans emploi' },
  { key: 'build', colour: PALETTE.orange, label: 'bâtisseurs' },
  { key: 'wood', colour: PALETTE.red, label: 'bûcherons' },
  { key: 'farm', colour: PALETTE.blue, label: 'fermiers' },
] as const;

interface BuildButton {
  kind: BuildingKind;
  button: HTMLButtonElement;
  cost: HTMLElement;
}

/** Everything drawn in HTML over the map: resources, goals, the build bar, the inspector, dialogs. */
export class Hud {
  private readonly wood = el('b');
  private readonly woodFlow = el('span', 'flow');
  private readonly food = el('b');
  private readonly foodFlow = el('span', 'flow');
  private readonly foodNote = el('span', 'note');
  /** One sample of the running totals per second of game time, over the last minute. */
  private samples: { time: number; wood: number; food: number }[] = [];
  private readonly people = el('b');
  private readonly beds = el('span', 'dim');
  private readonly day = el('b');
  private readonly jobCounts = new Map<string, HTMLElement>();
  private readonly speedButtons: HTMLButtonElement[] = [];

  private readonly goalStep = el('span', 'goal-step');
  private readonly goalTitle = el('strong');
  private readonly goalHint = el('p');
  private readonly goalProgress = el('span', 'goal-progress');

  private readonly buildButtons: BuildButton[] = [];
  private readonly tip = el('div', 'tip');
  private hovered: BuildingKind | null = null;

  private readonly inspector = el('aside', 'card inspector');
  private readonly inspectTitle = el('h2');
  private readonly inspectLines = el('div', 'lines');
  private readonly inspectIssue = el('p', 'issue');
  private readonly slotsRow = el('div', 'slots');
  private readonly slotsLabel = el('span');
  private readonly slotsLess = el('button', 'round', '−');
  private readonly slotsMore = el('button', 'round', '+');
  private readonly demolishButton = el('button', 'danger');

  private readonly toasts = el('div', 'toasts');
  private readonly modal = el('div', 'modal');
  private readonly hud = el('div', 'hud');
  private readonly thumbs: HTMLCanvasElement[] = [];

  constructor(
    root: HTMLElement,
    private readonly sprites: SpriteSet,
    private readonly actions: HudActions,
  ) {
    const hud = this.hud;
    const middle = el('div', 'middle');
    middle.append(this.buildGoals(), this.toasts, this.buildInspector());
    hud.append(this.buildTopBar(), middle, this.buildBar());
    this.modal.hidden = true;
    root.append(hud, this.modal);
    // A button clicked with the mouse must not keep the focus, or Space would press it again instead of pausing.
    hud.addEventListener('pointerup', () => window.setTimeout(() => (document.activeElement as HTMLElement | null)?.blur()));
    // On a narrow screen the build bar scrolls sideways and its thumbnails are shown smaller.
    NARROW.addEventListener('change', () => this.sizeThumbs());
    this.sizeThumbs();
  }

  /** Every thumbnail at one scale (so the church towers over the cottages), halved on a narrow screen. */
  private sizeThumbs(): void {
    for (const canvas of this.thumbs) pixelSize(canvas, NARROW.matches ? 1 : 2);
  }

  // --- Construction of the fixed parts ------------------------------------------------------------

  private buildTopBar(): HTMLElement {
    const bar = el('header', 'topbar');

    const stats = el('div', 'card stats');
    const row = el('div', 'stat-row');
    const stat = (iconNode: HTMLElement, title: string, ...content: HTMLElement[]): HTMLElement => {
      const node = el('div', 'stat');
      node.title = title;
      node.append(iconNode, ...content);
      return node;
    };
    row.append(
      stat(icon('wood'), 'Bois en stock, et bois rapporté par minute', this.wood, this.woodFlow),
      stat(icon('food'), 'Nourriture en stock, et solde par minute (moissons moins repas)', this.food, this.foodFlow, this.foodNote),
      stat(icon('people'), 'Habitants / lits', this.people, this.beds),
      stat(icon('day'), 'Jour', this.day),
    );
    const legend = el('div', 'legend');
    for (const job of JOBS) {
      const count = el('b');
      this.jobCounts.set(job.key, count);
      const item = el('span', 'legend-item');
      item.append(swatch(job.colour), count, document.createTextNode(` ${job.label}`));
      legend.append(item);
    }
    stats.append(row, legend);

    const controls = el('div', 'controls');
    const speed = el('div', 'card segmented');
    for (const s of SPEEDS) {
      const button = el('button', '', s.label);
      button.title = s.title;
      button.setAttribute('aria-label', s.title);
      button.addEventListener('click', () => this.actions.setSpeed(s.speed));
      this.speedButtons.push(button);
      speed.append(button);
    }
    const zoom = el('div', 'card segmented');
    const zoomOut = el('button', '', '−');
    zoomOut.title = 'Dézoomer';
    zoomOut.setAttribute('aria-label', 'Dézoomer');
    zoomOut.addEventListener('click', () => this.actions.zoom(-1));
    const zoomIn = el('button', '', '+');
    zoomIn.title = 'Zoomer';
    zoomIn.setAttribute('aria-label', 'Zoomer');
    zoomIn.addEventListener('click', () => this.actions.zoom(1));
    zoom.append(zoomOut, zoomIn);
    const menu = el('div', 'card segmented');
    const menuButton = el('button', '', 'Menu');
    menuButton.addEventListener('click', () => this.actions.openMenu());
    menu.append(menuButton);
    controls.append(speed, zoom, menu);

    bar.append(stats, controls);
    return bar;
  }

  private buildGoals(): HTMLElement {
    const card = el('aside', 'card goals');
    const head = el('div', 'goal-head');
    head.append(this.goalStep, this.goalProgress);
    card.append(head, this.goalTitle, this.goalHint);
    return card;
  }

  private buildInspector(): HTMLElement {
    const close = el('button', 'close', '×');
    close.title = 'Fermer (Échap)';
    close.setAttribute('aria-label', 'Fermer');
    this.slotsLess.setAttribute('aria-label', 'Un poste de moins');
    this.slotsMore.setAttribute('aria-label', 'Un poste de plus');
    close.addEventListener('click', () => this.actions.deselect());
    this.slotsRow.append(this.slotsLabel, this.slotsLess, this.slotsMore);
    this.inspector.append(close, this.inspectTitle, this.inspectLines, this.slotsRow, this.inspectIssue, this.demolishButton);
    this.inspector.hidden = true;
    return this.inspector;
  }

  /** The build bar shows every building at the same scale, so the church towers over the cottages. */
  private buildBar(): HTMLElement {
    const wrap = el('div', 'buildwrap');
    const bar = el('nav', 'card buildbar');
    for (const kind of BUILD_MENU) {
      const def = BUILDINGS[kind];
      const button = el('button', 'build');
      const thumb = el('span', 'thumb');
      const canvas = copyOf(this.sprites.get(def.variants[0]!.sprite).image, 2);
      this.thumbs.push(canvas);
      thumb.append(canvas);
      const cost = el('span', 'cost');
      button.append(thumb, el('span', 'name', def.name), cost);
      button.addEventListener('click', () => this.actions.pickTool(kind));
      button.addEventListener('pointerenter', () => (this.hovered = kind));
      button.addEventListener('pointerleave', () => (this.hovered = null));
      button.addEventListener('focus', () => (this.hovered = kind));
      button.addEventListener('blur', () => (this.hovered = null));
      this.buildButtons.push({ kind, button, cost });
      bar.append(button);
    }
    wrap.append(this.tip, bar);
    return wrap;
  }

  // --- Refresh -------------------------------------------------------------------------------------

  update(view: HudView): void {
    const { game } = view;
    const state = game.state;
    const people = population(state);

    setText(this.wood, String(state.stock.wood));
    setText(this.food, String(state.stock.food));
    this.updateFlows(game);
    const starving = state.famine > 0;
    const low = !starving && people > 0 && state.stock.food < people * 2;
    setText(this.foodNote, starving ? 'famine !' : low ? 'bas' : '');
    setClass(this.foodNote, 'alarm', starving);
    setText(this.people, String(people));
    setText(this.beds, ` / ${housing(state)}`);
    setText(this.day, `Jour ${dayOf(state.time)}`);

    const counts: Record<string, number> = { idle: 0, build: 0, wood: 0, farm: 0 };
    for (const v of state.villagers) {
      if (v.job.kind === 'none') counts.idle!++;
      else if (v.job.kind === 'build') counts.build!++;
      else if (findBuilding(state, v.job.target)?.kind === 'ferme') counts.farm!++;
      else counts.wood!++;
    }
    for (const [key, node] of this.jobCounts) setText(node, String(counts[key]));

    SPEEDS.forEach((s, i) => setClass(this.speedButtons[i]!, 'on', s.speed === view.speed));

    this.updateGoals(view);
    this.updateBuildBar(view);
    this.updateInspector(view);
  }

  /** Per-minute flows, measured on the last minute of game time. */
  private updateFlows(game: Game): void {
    const { time, totals } = game.state;
    const samples = this.samples;
    const latest = samples[samples.length - 1];
    if (latest && time < latest.time) samples.length = 0;
    if (!latest || time < latest.time || time - latest.time >= 1) {
      samples.push({ time, wood: totals.woodCut, food: totals.foodReaped - totals.foodEaten });
      while (samples.length > 61) samples.shift();
    }
    const first = samples[0]!;
    const span = time - first.time;
    if (span < 5) {
      setText(this.woodFlow, '');
      setText(this.foodFlow, '');
      return;
    }
    const perMinute = (now: number, then: number): number => Math.round(((now - then) / span) * 60);
    const wood = perMinute(totals.woodCut, first.wood);
    const food = perMinute(totals.foodReaped - totals.foodEaten, first.food);
    setText(this.woodFlow, `+${wood}/min`);
    setText(this.foodFlow, `${food < 0 ? '−' : '+'}${Math.abs(food)}/min`);
    setClass(this.foodFlow, 'negative', food < 0);
  }

  private updateGoals({ game }: HudView): void {
    const list = objectives(game.state);
    const index = list.findIndex((o) => !o.done);
    if (index < 0) {
      setText(this.goalStep, 'Village accompli');
      setText(this.goalProgress, '');
      setText(this.goalTitle, 'Le clocher sonne sur le Perche.');
      setText(this.goalHint, 'La partie continue : agrandissez le village à votre guise.');
      return;
    }
    const goal = list[index]!;
    setText(this.goalStep, `Objectif ${index + 1} / ${list.length}`);
    setText(this.goalProgress, goal.progress);
    setText(this.goalTitle, goal.title);
    setText(this.goalHint, goal.hint);
  }

  private updateBuildBar({ game, tool }: HudView): void {
    const state = game.state;
    for (const { kind, button, cost } of this.buildButtons) {
      const def = BUILDINGS[kind];
      const error = buildError(state, kind);
      let label = def.cost === 0 ? 'gratuit' : `${def.cost} bois`;
      if (error === 'locked') label = `dès ${def.minPop} hab.`;
      else if (error === 'unique') label = state.buildings.find((b) => b.kind === kind)?.built ? 'bâtie' : 'en chantier';
      setText(cost, label);
      setClass(cost, 'short', error === 'wood');
      setClass(button, 'locked', error === 'locked' || error === 'unique' || error === 'over');
      setClass(button, 'on', tool === kind);
    }

    const shown = this.hovered ?? tool;
    if (!shown) {
      this.tip.hidden = true;
      return;
    }
    this.tip.hidden = false;
    setText(this.tip, describe(BUILDINGS[shown], shown === tool));
  }

  private updateInspector(view: HudView): void {
    const { game, selection } = view;
    const state = game.state;
    const building = selection?.type === 'building' ? findBuilding(state, selection.id) : undefined;
    const forest = selection?.type === 'forest' ? findForest(state, selection.id) : undefined;
    if (!building && !forest) {
      this.inspector.hidden = true;
      return;
    }
    this.inspector.hidden = false;
    if (forest) return this.inspectForest(forest);
    this.inspectBuilding(game, building!);
  }

  private lines(lines: string[]): void {
    while (this.inspectLines.children.length < lines.length) this.inspectLines.append(el('p'));
    [...this.inspectLines.children].forEach((node, i) => {
      (node as HTMLElement).hidden = i >= lines.length;
      if (i < lines.length) setText(node as HTMLElement, lines[i]!);
    });
  }

  private inspectForest(forest: Forest): void {
    const max = FORESTS[forest.variant]!.wood;
    setText(this.inspectTitle, 'Forêt');
    const state = forest.resting ? 'Coupée à blanc : on la laisse repousser.' : forest.choppers > 0 ? 'En coupe.' : forest.wood < max ? 'Elle repousse lentement.' : 'Intacte.';
    this.lines([`Bois sur pied : ${forest.wood} / ${max}`, state, 'Une scierie à portée l’exploite.']);
    this.slotsRow.hidden = true;
    this.inspectIssue.hidden = true;
    this.demolishButton.hidden = true;
  }

  private inspectBuilding(game: Game, b: Building): void {
    const state = game.state;
    const def = BUILDINGS[b.kind];
    setText(this.inspectTitle, b.built ? def.name : `${def.name} (chantier)`);

    const lines: string[] = [];
    if (!b.built) {
      lines.push(`Avancement : ${Math.floor((b.work / def.buildWork) * 100)} %`, `Bâtisseurs : ${workersOf(state, b.id)} / ${def.maxBuilders}`);
    } else if (b.kind === 'mairie') {
      lines.push(`Habitants : ${population(state)} / ${housing(state)} lits`);
      const block = arrivalBlock(state);
      if (block === 'beds') lines.push('Plus de lit libre : bâtissez des logements pour accueillir du monde.');
      else if (block === 'famine') lines.push('Personne ne s’installe dans un village affamé.');
      else if (block === 'food') lines.push(`Il faut ${foodToWelcome(state)} de nourriture en réserve pour accueillir un habitant de plus.`);
      else lines.push('Un nouvel habitant est en route.');
      lines.push(`Chaque habitant mange ${60 / BALANCE.eatInterval} de nourriture par minute.`);
    } else if (b.kind === 'scierie') {
      const forests = forestsInRange(state, b);
      lines.push(def.blurb, `Forêts à portée : ${forests.length} (${forests.reduce((sum, f) => sum + f.wood, 0)} bois sur pied)`);
    } else if (b.kind === 'ferme') {
      const fields = fieldsInRange(state, b).filter((f) => f.built);
      const ripe = fields.filter((f) => f.growth >= 1).length;
      lines.push(def.blurb, `Champs à portée : ${fields.length}, dont ${ripe} mûr${ripe > 1 ? 's' : ''}`);
    } else if (b.kind === 'champ') {
      if (b.harvest > 0) lines.push('Moisson en cours.');
      else if (b.growth >= 1) lines.push('Mûr : il attend un fermier.');
      else lines.push(`Le blé pousse : ${Math.floor(b.growth * 100)} %`);
      lines.push(`Une moisson donne ${BALANCE.fieldYield} de nourriture.`);
    } else {
      lines.push(def.blurb);
    }
    this.lines(lines);

    const staffed = b.built && def.slots > 0;
    this.slotsRow.hidden = !staffed;
    if (staffed) {
      setText(this.slotsLabel, `${b.kind === 'ferme' ? 'Fermiers' : 'Bûcherons'} : ${workersOf(state, b.id)} / ${b.slots}`);
      this.slotsLess.disabled = b.slots <= 0;
      this.slotsMore.disabled = b.slots >= def.slots;
      this.slotsLess.onclick = () => this.actions.setSlots(b.id, b.slots - 1);
      this.slotsMore.onclick = () => this.actions.setSlots(b.id, b.slots + 1);
    }

    const issue = buildingIssue(game, b);
    this.inspectIssue.hidden = !issue;
    if (issue) setText(this.inspectIssue, issue.text);
    setClass(this.inspectIssue, 'urgent', issue?.urgent === true);

    this.demolishButton.hidden = !canDemolish(b);
    const refund = refundOf(b);
    setText(this.demolishButton, `${b.built ? 'Démolir' : 'Annuler le chantier'}${refund > 0 ? ` (+${refund} bois)` : ''}`);
    this.demolishButton.onclick = () => this.actions.demolish(b.id);
  }

  // --- Messages and dialogs ------------------------------------------------------------------------

  toast(message: string, tone: 'info' | 'good' | 'bad' = 'info'): void {
    const node = el('div', `toast ${tone}`, message);
    this.toasts.append(node);
    while (this.toasts.children.length > 4) this.toasts.firstElementChild?.remove();
    window.setTimeout(() => node.classList.add('leaving'), 4200);
    window.setTimeout(() => node.remove(), 4800);
  }

  get modalOpen(): boolean {
    return !this.modal.hidden;
  }

  closeModal(): void {
    this.modal.hidden = true;
    this.modal.replaceChildren();
    this.hud.inert = false;
  }

  private openModal(title: string, body: HTMLElement[], buttons: HTMLButtonElement[], low = false): void {
    setClass(this.modal, 'low', low);
    const card = el('div', 'card dialog');
    const sign = el('h1', 'sign', title);
    const row = el('div', 'dialog-buttons');
    row.append(...buttons);
    card.append(sign, ...body, row);
    this.modal.replaceChildren(card);
    this.modal.hidden = false;
    // What lies under a dialog is out of reach of the keyboard as well as of the mouse.
    this.hud.inert = true;
    buttons[0]?.focus();
  }

  private button(label: string, onClick: () => void, primary = false): HTMLButtonElement {
    const node = el('button', primary ? 'primary' : '', label);
    node.addEventListener('click', onClick);
    return node;
  }

  /** Starting over throws the current village away: the button asks twice. */
  private abandonButton(): HTMLButtonElement {
    let armed = false;
    const node = this.button('Nouvelle partie', () => {
      if (armed) return this.actions.newGame();
      armed = true;
      node.textContent = 'Abandonner ce village ?';
      node.classList.add('warn');
    });
    return node;
  }

  /** The title screen, also reachable in game through the Menu button. */
  showMenu(canResume: boolean, firstVisit: boolean): void {
    const rules = el('ol', 'rules');
    for (const text of [
      'Choisissez un bâtiment dans la barre du bas, puis cliquez sur la carte pour le poser.',
      'Les habitants s’organisent seuls : les chantiers d’abord, puis les fermes et les scieries.',
      'Chaque habitant mange. Sans blé dans les greniers, le village meurt de faim.',
      `But : ${BUILDINGS.eglise.minPop} habitants, puis bâtir l’église.`,
    ]) {
      rules.append(el('li', '', text));
    }
    const keys = el('p', 'keys', 'Glisser : déplacer la carte · Molette : zoom · Espace : pause · R : autre modèle · Échap : annuler');
    const buttons = canResume
      ? [this.button(firstVisit ? 'Reprendre la partie' : 'Continuer', () => this.actions.resume(), true), this.abandonButton()]
      : [this.button('Fonder le village', () => this.actions.resume(), true)];
    this.openModal('Perche Pixel', [el('p', 'tagline', 'Cinq colons, une mairie, et tout le Perche autour. Faites-en un village.'), rules, keys], buttons);
  }

  showVictory(game: Game): void {
    const state = game.state;
    const text = el('p', 'tagline', `L’église est bâtie au jour ${dayOf(state.wonAt)} : ${population(state)} habitants, ${state.buildings.length} bâtiments. Le hameau est devenu un village.`);
    this.openModal('Le clocher sonne !', [text], [this.button('Continuer à bâtir', () => this.actions.resume(), true), this.abandonButton()], true);
  }

  showDefeat(game: Game): void {
    const text = el('p', 'tagline', `Le dernier habitant s’est éteint au jour ${dayOf(game.state.time)}. Les champs retournent à la friche.`);
    this.openModal('Village abandonné', [text], [this.button('Nouvelle partie', () => this.actions.newGame(), true)], true);
  }
}

function describe(def: BuildingDef, placing: boolean): string {
  const facts: string[] = [];
  if (def.capacity > 0) facts.push(`${def.capacity} lits`);
  if (def.slots > 0) facts.push(`${def.slots} postes`);
  facts.push(def.cost === 0 ? 'gratuit' : `${def.cost} bois`);
  if (def.minPop > 0) facts.push(`dès ${def.minPop} habitants`);
  const hint = placing ? (def.variants.length > 1 ? ' Cliquez pour poser · R : autre modèle · Échap : annuler.' : ' Cliquez pour poser · Échap : annuler.') : '';
  return `${def.name} — ${def.blurb} (${facts.join(', ')})${hint}`;
}
