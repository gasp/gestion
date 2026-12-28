import { BUILDINGS } from '../../src/game/defs';
import type { BuildingKind, Resource } from '../../src/game/types';

/**
 * The designer's document: a graph whose edges all read the same way, "the source must hold for the
 * target to be possible". What "holds" means depends on the source: a technique researched, a building
 * built, a resource available, an event that happened, a threshold reached, a logic gate true.
 * A node with several incoming edges needs all of them, unless it is an OU gate.
 */
export const KINDS = ['tech', 'building', 'resource', 'event', 'threshold', 'any', 'not'] as const;
export type NodeKind = (typeof KINDS)[number];

export interface KindInfo {
  label: string;
  hint: string;
  color: string;
  prefix: string;
  fresh: string;
}

export const KIND_INFO: Record<NodeKind, KindInfo> = {
  tech: {
    label: 'Technique',
    hint: 'Se recherche, puis débloque ce qu’elle relie.',
    color: '#4b5fc1',
    prefix: 't',
    fresh: 'Nouvelle technique',
  },
  building: {
    label: 'Bâtiment',
    hint: 'Compte comme acquis dès qu’un exemplaire est bâti.',
    color: '#a35a1f',
    prefix: 'b',
    fresh: 'Nouveau bâtiment',
  },
  resource: {
    label: 'Ressource',
    hint: 'Disponible quand ce qui la produit l’est.',
    color: '#3f7a35',
    prefix: 'r',
    fresh: 'Nouvelle ressource',
  },
  event: {
    label: 'Événement',
    hint: 'Possible quand ses conditions tiennent ; arrive alors au hasard ou aussitôt.',
    color: '#c4261c',
    prefix: 'e',
    fresh: 'Nouvel événement',
  },
  threshold: {
    label: 'Seuil',
    hint: 'Population, jour, stock ou nombre de bâtiments atteint.',
    color: '#6b6457',
    prefix: 's',
    fresh: '',
  },
  any: {
    label: 'OU',
    hint: 'Vrai dès qu’une de ses entrées l’est.',
    color: '#9a7a17',
    prefix: 'ou',
    fresh: '',
  },
  not: {
    label: 'NON',
    hint: 'Vrai tant qu’aucune de ses entrées ne l’est.',
    color: '#9a7a17',
    prefix: 'non',
    fresh: '',
  },
};

export const GAME_RESOURCES: Record<Resource, string> = { wood: 'Bois', food: 'Nourriture' };
export const GAME_BUILDINGS = Object.keys(BUILDINGS) as BuildingKind[];

export interface Cost {
  resource: string;
  amount: number;
}

export type Effect =
  | { kind: 'stock'; resource: string; amount: number }
  | { kind: 'people'; amount: number }
  | { kind: 'destroy'; building: string; count: number }
  | { kind: 'upgrade'; building: string; text: string }
  | { kind: 'modifier'; target: string; percent: number; days: number }
  | { kind: 'note'; text: string };

export type EffectKind = Effect['kind'];

export const EFFECT_LABELS: Record<EffectKind, string> = {
  stock: 'Stock',
  people: 'Habitants',
  destroy: 'Détruit',
  upgrade: 'Amélioration',
  modifier: 'Modificateur',
  note: 'Note',
};

export interface Choice {
  label: string;
  effects: Effect[];
}

interface Base {
  id: string;
  x: number;
  y: number;
  name: string;
  notes: string;
}

export interface TechNode extends Base {
  kind: 'tech';
  age: string;
  /** Known from the founding: nothing to research. */
  start: boolean;
  cost: Cost[];
  /** Game days of research. */
  days: number;
  effects: Effect[];
}

export interface BuildingNode extends Base {
  kind: 'building';
  age: string;
  /** Buildable from the founding, whatever its incoming edges say. */
  start: boolean;
  /** The building of the current game this node stands for, if any. */
  game: BuildingKind | null;
  /** Key under assets/sprites, without `.png`; empty for none. */
  sprite: string;
  cost: Cost[];
  effects: Effect[];
}

export interface ResourceNode extends Base {
  kind: 'resource';
  start: boolean;
  game: Resource | null;
}

export type Exposure = 'village' | 'people' | 'building';

export interface EventNode extends Base {
  kind: 'event';
  /** Text shown to the player when it happens. */
  message: string;
  /** Once every `every` game days for each exposed unit; 0 fires as soon as the conditions hold. */
  every: number;
  per: Exposure;
  /** Building node counted when `per` is `building`. */
  building: string;
  repeat: boolean;
  /** Game days before a repeatable event can happen again. */
  cooldown: number;
  effects: Effect[];
  /** Offered to the player when it happens; each choice adds its own effects. */
  choices: Choice[];
}

export type Variable = 'population' | 'day' | 'deaths' | 'stock' | 'buildings';

export const VARIABLE_LABELS: Record<Variable, string> = {
  population: 'Population',
  day: 'Jour',
  deaths: 'Morts',
  stock: 'Stock',
  buildings: 'Bâtiments',
};

export interface ThresholdNode extends Base {
  kind: 'threshold';
  variable: Variable;
  /** Resource node (stock) or building node (buildings) the variable counts. */
  ref: string;
  op: '>=' | '<=';
  value: number;
}

export interface LogicNode extends Base {
  kind: 'any' | 'not';
}

export type DesignNode = TechNode | BuildingNode | ResourceNode | EventNode | ThresholdNode | LogicNode;

export interface Edge {
  id: string;
  from: string;
  to: string;
  /** From a building: built at least this many. From a resource: this much in stock. 0: no minimum. */
  amount: number;
  /** From an event: it happened within this many days. 0: at any time. */
  within: number;
}

export interface Age {
  id: string;
  name: string;
  color: string;
}

export interface Design {
  version: 1;
  title: string;
  notes: string;
  ages: Age[];
  nodes: DesignNode[];
  edges: Edge[];
}

export const AGE_COLORS = ['#5a944a', '#c5ad31', '#4f86b8', '#8e5bb5', '#c46a2b', '#3c8f8a'];

// ---------------------------------------------------------------------------------------------------
// Labels

export function nodeById(d: Design, id: string): DesignNode | undefined {
  return d.nodes.find((n) => n.id === id);
}

export function nameOf(d: Design, id: string): string {
  const n = nodeById(d, id);
  return n ? labelOf(d, n) : '(supprimé)';
}

/** What the canvas and the lists call a node: its name, or what it tests for gates and thresholds. */
export function labelOf(d: Design, n: DesignNode): string {
  if (n.kind === 'threshold') return thresholdLabel(d, n);
  if (n.kind === 'any') return 'Au moins un';
  if (n.kind === 'not') return 'Aucun';
  return n.name.trim() || KIND_INFO[n.kind].fresh;
}

export function thresholdLabel(d: Design, n: ThresholdNode): string {
  const op = n.op === '>=' ? '≥' : '≤';
  if (n.variable === 'stock' || n.variable === 'buildings') {
    const ref = n.ref ? nameOf(d, n.ref) : '?';
    return `${ref} ${op} ${fmt(n.value)}`;
  }
  return `${VARIABLE_LABELS[n.variable]} ${op} ${fmt(n.value)}`;
}

export function costLabel(d: Design, cost: Cost[]): string {
  return cost.map((c) => `${fmt(c.amount)} ${nameOf(d, c.resource).toLowerCase()}`).join(' · ');
}

export function effectLabel(d: Design, e: Effect): string {
  switch (e.kind) {
    case 'stock':
      return `${signed(e.amount)} ${nameOf(d, e.resource).toLowerCase()}`;
    case 'people':
      return `${signed(e.amount)} habitant${Math.abs(e.amount) > 1 ? 's' : ''}`;
    case 'destroy':
      return `Détruit ${fmt(e.count)} × ${nameOf(d, e.building)}`;
    case 'upgrade':
      return `↑ ${nameOf(d, e.building)}${e.text ? ` : ${e.text}` : ''}`;
    case 'modifier':
      return `${e.target || '?'} ${signed(e.percent)} %${e.days > 0 ? ` (${fmt(e.days)} j)` : ''}`;
    case 'note':
      return e.text;
  }
}

export function frequencyLabel(d: Design, e: EventNode): string {
  if (e.every <= 0) return 'Dès que possible';
  const per = e.per === 'village' ? 'le village' : e.per === 'people' ? 'habitant' : e.building ? nameOf(d, e.building).toLowerCase() : '?';
  return e.per === 'village' ? `1 fois / ${fmt(e.every)} j` : `1 fois / ${fmt(e.every)} j par ${per}`;
}

export function fmt(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString('fr-FR') : n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
}

function signed(n: number): string {
  return n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '0';
}

// ---------------------------------------------------------------------------------------------------
// Creation

export function newId(d: Design, prefix: string): string {
  const taken = new Set<string>([...d.nodes.map((n) => n.id), ...d.edges.map((e) => e.id)]);
  for (;;) {
    const id = `${prefix}-${Math.random().toString(36).slice(2, 7)}`;
    if (!taken.has(id)) return id;
  }
}

export function createNode(d: Design, kind: NodeKind, x: number, y: number): DesignNode {
  const base = { id: newId(d, KIND_INFO[kind].prefix), x: Math.round(x), y: Math.round(y), name: KIND_INFO[kind].fresh, notes: '' };
  const age = d.ages[0]?.id ?? '';
  switch (kind) {
    case 'tech':
      return { ...base, kind, age, start: false, cost: [], days: 10, effects: [] };
    case 'building':
      return { ...base, kind, age, start: false, game: null, sprite: '', cost: [], effects: [] };
    case 'resource':
      return { ...base, kind, start: false, game: null };
    case 'event':
      return { ...base, kind, message: '', every: 0, per: 'village', building: '', repeat: false, cooldown: 0, effects: [], choices: [] };
    case 'threshold':
      return { ...base, name: '', kind, variable: 'population', ref: '', op: '>=', value: 10 };
    case 'any':
    case 'not':
      return { ...base, name: '', kind };
  }
}

export function createEffect(kind: EffectKind, d: Design): Effect {
  const first = (k: NodeKind) => d.nodes.find((n) => n.kind === k)?.id ?? '';
  switch (kind) {
    case 'stock':
      return { kind, resource: first('resource'), amount: 10 };
    case 'people':
      return { kind, amount: 1 };
    case 'destroy':
      return { kind, building: first('building'), count: 1 };
    case 'upgrade':
      return { kind, building: first('building'), text: '' };
    case 'modifier':
      return { kind, target: '', percent: 10, days: 0 };
    case 'note':
      return { kind, text: '' };
  }
}

export function emptyDesign(): Design {
  return {
    version: 1,
    title: 'Arbre de Perche Pixel',
    notes: '',
    ages: [{ id: 'age-1', name: 'Premier âge', color: AGE_COLORS[0]! }],
    nodes: [],
    edges: [],
  };
}

/** Whether an edge from `from` to `to` may be drawn: no loop on itself, no duplicate. */
export function canConnect(d: Design, from: string, to: string): boolean {
  if (from === to) return false;
  return !d.edges.some((e) => e.from === from && e.to === to);
}

// ---------------------------------------------------------------------------------------------------
// Reading and writing

/** Builds a clean document from parsed JSON, filling defaults and dropping what cannot be read. */
export function normalize(raw: unknown): Design {
  if (!isObject(raw)) throw new Error('Ce fichier n’est pas un arbre de l’atelier.');
  if (raw.version !== 1) throw new Error(`Version de fichier inconnue : ${String(raw.version)}.`);
  const ages: Age[] = [];
  for (const a of arr(raw.ages)) {
    if (!isObject(a)) continue;
    const id = str(a.id);
    if (!id || ages.some((x) => x.id === id)) continue;
    ages.push({ id, name: str(a.name, id), color: str(a.color, AGE_COLORS[ages.length % AGE_COLORS.length]!) });
  }
  const nodes: DesignNode[] = [];
  const ids = new Set<string>();
  for (const n of arr(raw.nodes)) {
    const node = readNode(n);
    if (!node || ids.has(node.id)) continue;
    ids.add(node.id);
    nodes.push(node);
  }
  const edges: Edge[] = [];
  for (const e of arr(raw.edges)) {
    if (!isObject(e)) continue;
    const id = str(e.id);
    const from = str(e.from);
    const to = str(e.to);
    if (!id || ids.has(id) || !ids.has(from) || !ids.has(to) || from === to) continue;
    if (edges.some((x) => x.id === id || (x.from === from && x.to === to))) continue;
    edges.push({ id, from, to, amount: Math.max(0, num(e.amount)), within: Math.max(0, num(e.within)) });
  }
  return { version: 1, title: str(raw.title, 'Arbre sans titre'), notes: str(raw.notes), ages, nodes, edges };
}

/** Stable, diff-friendly JSON: fixed key order (from normalize), whole-pixel positions. */
export function serialize(d: Design): string {
  const clean = normalize(JSON.parse(JSON.stringify(d)));
  for (const n of clean.nodes) {
    n.x = Math.round(n.x);
    n.y = Math.round(n.y);
  }
  return `${JSON.stringify(clean, null, 2)}\n`;
}

function readNode(n: unknown): DesignNode | null {
  if (!isObject(n)) return null;
  const kind = str(n.kind) as NodeKind;
  if (!KINDS.includes(kind)) return null;
  const id = str(n.id);
  if (!id) return null;
  const base = { id, x: num(n.x), y: num(n.y), name: str(n.name), notes: str(n.notes) };
  switch (kind) {
    case 'tech':
      return { ...base, kind, age: str(n.age), start: bool(n.start), cost: readCosts(n.cost), days: Math.max(0, num(n.days)), effects: readEffects(n.effects) };
    case 'building': {
      const game = str(n.game);
      return {
        ...base,
        kind,
        age: str(n.age),
        start: bool(n.start),
        game: GAME_BUILDINGS.includes(game as BuildingKind) ? (game as BuildingKind) : null,
        sprite: str(n.sprite),
        cost: readCosts(n.cost),
        effects: readEffects(n.effects),
      };
    }
    case 'resource': {
      const game = str(n.game);
      return { ...base, kind, start: bool(n.start), game: game in GAME_RESOURCES ? (game as Resource) : null };
    }
    case 'event': {
      const per = str(n.per);
      return {
        ...base,
        kind,
        message: str(n.message),
        every: Math.max(0, num(n.every)),
        per: per === 'people' || per === 'building' ? per : 'village',
        building: str(n.building),
        repeat: bool(n.repeat),
        cooldown: Math.max(0, num(n.cooldown)),
        effects: readEffects(n.effects),
        choices: arr(n.choices)
          .filter(isObject)
          .map((c) => ({ label: str(c.label), effects: readEffects(c.effects) })),
      };
    }
    case 'threshold': {
      const variable = str(n.variable) as Variable;
      return {
        ...base,
        kind,
        variable: variable in VARIABLE_LABELS ? variable : 'population',
        ref: str(n.ref),
        op: n.op === '<=' ? '<=' : '>=',
        value: num(n.value),
      };
    }
    case 'any':
    case 'not':
      return { ...base, kind };
  }
}

function readCosts(v: unknown): Cost[] {
  return arr(v)
    .filter(isObject)
    .map((c) => ({ resource: str(c.resource), amount: Math.max(0, num(c.amount)) }));
}

function readEffects(v: unknown): Effect[] {
  const out: Effect[] = [];
  for (const e of arr(v)) {
    if (!isObject(e)) continue;
    switch (e.kind) {
      case 'stock':
        out.push({ kind: 'stock', resource: str(e.resource), amount: num(e.amount) });
        break;
      case 'people':
        out.push({ kind: 'people', amount: num(e.amount) });
        break;
      case 'destroy':
        out.push({ kind: 'destroy', building: str(e.building), count: Math.max(0, num(e.count, 1)) });
        break;
      case 'upgrade':
        out.push({ kind: 'upgrade', building: str(e.building), text: str(e.text) });
        break;
      case 'modifier':
        out.push({ kind: 'modifier', target: str(e.target), percent: num(e.percent), days: Math.max(0, num(e.days)) });
        break;
      case 'note':
        out.push({ kind: 'note', text: str(e.text) });
        break;
    }
  }
  return out;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function str(v: unknown, def = ''): string {
  return typeof v === 'string' ? v : def;
}

function num(v: unknown, def = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

function bool(v: unknown): boolean {
  return v === true;
}
