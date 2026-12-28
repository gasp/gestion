import { BALANCE } from '../../src/game/balance';
import { BUILDINGS } from '../../src/game/defs';
import {
  KIND_INFO,
  fmt,
  labelOf,
  nameOf,
  type Age,
  type Cost,
  type Design,
  type DesignNode,
  type Edge,
  type Effect,
  type EventNode,
  type NodeKind,
  type ThresholdNode,
} from './model';

export interface Graph {
  byId: Map<string, DesignNode>;
  inc: Map<string, Edge[]>;
  out: Map<string, Edge[]>;
}

export function graphOf(d: Design): Graph {
  const byId = new Map(d.nodes.map((n) => [n.id, n] as const));
  const inc = new Map<string, Edge[]>();
  const out = new Map<string, Edge[]>();
  for (const n of d.nodes) {
    inc.set(n.id, []);
    out.set(n.id, []);
  }
  for (const e of d.edges) {
    if (!byId.has(e.from) || !byId.has(e.to)) continue;
    inc.get(e.to)!.push(e);
    out.get(e.from)!.push(e);
  }
  return { byId, inc, out };
}

// ---------------------------------------------------------------------------------------------------
// Best-case progression

/**
 * The earliest step at which each node can hold, if every threshold is eventually reached and every
 * event eventually happens. Techniques, buildings, resources and events each add a step; gates and
 * thresholds add none. Infinity means never, whatever the player does.
 */
export function stepsOf(d: Design, g = graphOf(d)): Map<string, number> {
  return fixpoint(d, g, (n, src) => {
    switch (n.kind) {
      case 'not':
        return 0;
      case 'any':
        return src.length ? Math.min(...src) : Infinity;
      case 'threshold':
        return src.length ? Math.max(...src) : 0;
      case 'resource':
        if (n.start) return 0;
        return src.length ? Math.max(...src) + 1 : Infinity;
      case 'tech':
      case 'building':
        if (n.start) return 0;
        return src.length ? Math.max(...src) + 1 : 1;
      case 'event':
        return src.length ? Math.max(...src) + 1 : 1;
    }
  });
}

/**
 * Iterates a node value down from Infinity until nothing moves. Starting from "never" means a loop of
 * prerequisites cannot justify itself: it only resolves if something outside it (through an OU) does.
 */
function fixpoint(d: Design, g: Graph, value: (n: DesignNode, sources: number[]) => number): Map<string, number> {
  const v = new Map<string, number>(d.nodes.map((n) => [n.id, Infinity] as const));
  for (let round = 0; round < d.nodes.length * 2 + 4; round++) {
    let changed = false;
    for (const n of d.nodes) {
      const next = value(
        n,
        g.inc.get(n.id)!.map((e) => v.get(e.from)!),
      );
      if (next < v.get(n.id)!) {
        v.set(n.id, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  return v;
}

/** Loops of prerequisites (strongly connected components of two nodes or more), as id lists. */
export function cyclesOf(d: Design, g = graphOf(d)): string[][] {
  let index = 0;
  const idx = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const out: string[][] = [];
  const visit = (id: string): void => {
    idx.set(id, index);
    low.set(id, index);
    index++;
    stack.push(id);
    onStack.add(id);
    for (const e of g.out.get(id)!) {
      if (!idx.has(e.to)) {
        visit(e.to);
        low.set(id, Math.min(low.get(id)!, low.get(e.to)!));
      } else if (onStack.has(e.to)) {
        low.set(id, Math.min(low.get(id)!, idx.get(e.to)!));
      }
    }
    if (low.get(id) === idx.get(id)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== id);
      if (scc.length > 1) out.push(scc.reverse());
    }
  };
  for (const n of d.nodes) if (!idx.has(n.id)) visit(n.id);
  return out;
}

/** Every node upstream of `id`, through any number of edges. */
export function ancestorsOf(g: Graph, id: string): Set<string> {
  const seen = new Set<string>();
  const todo = [id];
  while (todo.length) {
    const cur = todo.pop()!;
    for (const e of g.inc.get(cur) ?? []) {
      if (seen.has(e.from)) continue;
      seen.add(e.from);
      todo.push(e.from);
    }
  }
  return seen;
}

// ---------------------------------------------------------------------------------------------------
// Problems

export type Severity = 'error' | 'warning' | 'info';

export interface Issue {
  severity: Severity;
  node?: string;
  edge?: string;
  text: string;
}

const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function findIssues(d: Design, g = graphOf(d), steps = stepsOf(d, g)): Issue[] {
  const issues: Issue[] = [];
  const add = (severity: Severity, node: string, text: string) => issues.push({ severity, node, text });
  const q = (id: string) => `« ${nameOf(d, id)} »`;
  const isKind = (id: string, ...kinds: NodeKind[]) => {
    const n = g.byId.get(id);
    return !!n && kinds.includes(n.kind);
  };

  const cycles = cyclesOf(d, g);
  const inCycle = new Set(cycles.flat());
  for (const c of cycles) {
    const path = [...c, c[0]!].map((id) => nameOf(d, id)).join(' → ');
    for (const id of c) add('error', id, `Boucle de prérequis : ${path}.`);
  }

  const ageIndex = new Map(d.ages.map((a, i) => [a.id, i] as const));
  const ageName = (id: string) => d.ages.find((a) => a.id === id)?.name ?? '?';
  const names = new Map<string, string>();

  for (const n of d.nodes) {
    const inc = g.inc.get(n.id)!;
    const out = g.out.get(n.id)!;
    const step = steps.get(n.id)!;

    // Reachability: the root cause is an error, what merely follows from it a warning.
    if (step === Infinity && !inCycle.has(n.id)) {
      if (n.kind === 'resource' && inc.length === 0) {
        add('error', n.id, 'Rien ne produit cette ressource : reliez ce qui la fournit, ou cochez « dès le départ ».');
      } else if (n.kind === 'any' && inc.length === 0) {
        add('error', n.id, 'Ce OU n’a aucune entrée : il ne sera jamais vrai.');
      } else {
        const blocked = inc.filter((e) => steps.get(e.from) === Infinity).map((e) => q(e.from));
        add('warning', n.id, `Jamais atteignable : dépend de ${list(blocked)}, qui ne l’est jamais.`);
      }
    }

    if (n.kind === 'tech' || n.kind === 'building') {
      checkCost(n.cost, n.id, step);
      if (d.ages.length) {
        if (!ageIndex.has(n.age)) add('warning', n.id, 'Aucun âge, ou un âge supprimé : choisissez-en un.');
        for (const e of inc) {
          const src = g.byId.get(e.from)!;
          if ((src.kind === 'tech' || src.kind === 'building') && (ageIndex.get(src.age) ?? -1) > (ageIndex.get(n.age) ?? Infinity)) {
            add('warning', n.id, `Âge « ${ageName(n.age)} », mais demande ${q(src.id)}, de l’âge « ${ageName(src.age)} ».`);
          }
        }
      }
      checkEffects(n.effects, n.id);
    }

    switch (n.kind) {
      case 'tech':
        if (!n.start && out.length === 0 && n.effects.length === 0) add('info', n.id, 'Ne débloque rien et n’a aucun effet.');
        if (!n.start && n.cost.length === 0 && n.days === 0) add('info', n.id, 'Gratuite et immédiate : est-ce voulu ?');
        break;
      case 'building':
        if (n.game) {
          const minPop = BUILDINGS[n.game].minPop;
          const covered = [...ancestorsOf(g, n.id)].some((id) => {
            const a = g.byId.get(id);
            return a?.kind === 'threshold' && a.variable === 'population' && a.op === '>=' && a.value >= minPop;
          });
          if (minPop > 0 && !covered) add('info', n.id, `Dans le jeu, il faut ${minPop} habitants : un seuil Population ≥ ${minPop} en amont le montrerait.`);
        }
        break;
      case 'resource': {
        const used =
          out.length > 0 ||
          d.nodes.some(
            (m) =>
              ((m.kind === 'tech' || m.kind === 'building') && m.cost.some((c) => c.resource === n.id)) ||
              (m.kind === 'threshold' && m.variable === 'stock' && m.ref === n.id),
          );
        if (!used) add('info', n.id, 'Ne sert à rien : aucun coût, seuil ni lien ne l’utilise.');
        break;
      }
      case 'event':
        if (inc.length === 0 && n.every === 0) add('warning', n.id, 'Arrive dès le début de la partie : aucune condition, et pas de hasard.');
        if (n.repeat && n.every === 0 && n.cooldown === 0) add('warning', n.id, 'Répétable sans hasard ni délai : il reviendrait à chaque instant tant que ses conditions tiennent.');
        if (n.every > 0 && n.per === 'building' && !isKind(n.building, 'building')) add('error', n.id, 'Fréquence « par bâtiment » : choisissez le bâtiment compté.');
        if (n.effects.length === 0 && n.choices.length === 0 && out.length === 0) add('info', n.id, 'N’a aucun effet et ne débloque rien.');
        if (!n.message.trim()) add('info', n.id, 'Aucun message pour le joueur.');
        checkEffects(n.effects, n.id);
        n.choices.forEach((c, i) => {
          if (!c.label.trim()) add('info', n.id, `Le choix ${i + 1} n’a pas de libellé.`);
          checkEffects(c.effects, n.id);
        });
        break;
      case 'threshold':
        if (n.variable === 'stock' && !isKind(n.ref, 'resource')) add('error', n.id, 'Seuil de stock : choisissez la ressource.');
        if (n.variable === 'buildings' && !isKind(n.ref, 'building')) add('error', n.id, 'Seuil de bâtiments : choisissez le bâtiment.');
        if (out.length === 0) add('warning', n.id, 'Ce seuil ne mène nulle part.');
        break;
      case 'any':
        if (inc.length === 1) add('info', n.id, 'Un OU sert à partir de deux entrées.');
        if (out.length === 0) add('warning', n.id, 'Ce OU ne mène nulle part.');
        break;
      case 'not':
        if (inc.length === 0) add('warning', n.id, 'Un NON sans entrée est toujours vrai.');
        if (out.length === 0) add('warning', n.id, 'Ce NON ne mène nulle part.');
        break;
    }

    if (n.kind === 'tech' || n.kind === 'building' || n.kind === 'resource' || n.kind === 'event') {
      const key = `${n.kind}:${n.name.trim().toLowerCase()}`;
      if (n.name.trim() && names.has(key)) add('warning', n.id, `Même nom que ${q(names.get(key)!)}.`);
      else names.set(key, n.id);
    }
  }

  function checkCost(cost: Cost[], id: string, step: number): void {
    for (const c of cost) {
      if (!isKind(c.resource, 'resource')) {
        add('error', id, 'Un coût porte sur une ressource supprimée.');
        continue;
      }
      const at = steps.get(c.resource)!;
      if (at === Infinity) add('error', id, `Coûte ${q(c.resource)}, qui n’est jamais disponible.`);
      else if (step !== Infinity && at >= step && step > 0) {
        add('warning', id, `Coûte ${q(c.resource)}, disponible seulement à l’étape ${at} (ce nœud : étape ${step}) : reliez-la en amont.`);
      }
    }
  }

  function checkEffects(effects: Effect[], id: string): void {
    for (const e of effects) {
      if (e.kind === 'stock' && !isKind(e.resource, 'resource')) add('error', id, 'Un effet porte sur une ressource supprimée.');
      if ((e.kind === 'destroy' || e.kind === 'upgrade') && !isKind(e.building, 'building')) add('error', id, 'Un effet porte sur un bâtiment supprimé.');
      if (e.kind === 'modifier' && !e.target.trim()) add('info', id, 'Un modificateur n’a pas de cible.');
    }
  }

  return issues.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

function list(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '?';
  return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`;
}

// ---------------------------------------------------------------------------------------------------
// Pacing

export interface AgeSummary {
  age: Age | null;
  techs: number;
  buildings: number;
  /** Research days of the age's techniques, one after another. */
  days: number;
  /** Units per resource id, techniques and buildings (one of each) together. */
  cost: Map<string, number>;
}

export interface Pacing {
  /** Research days (and day thresholds) that must pass before each node can hold. */
  earliest: Map<string, number>;
  /** Every technique researched one after another. */
  totalResearch: number;
  /** The node that comes last when research is the only brake, and when. */
  critical: { id: string; days: number } | null;
  ages: AgeSummary[];
}

export function pacingOf(d: Design, g = graphOf(d)): Pacing {
  const earliest = fixpoint(d, g, (n, src) => {
    const before = src.length ? Math.max(...src) : 0;
    switch (n.kind) {
      case 'not':
        return 0;
      case 'any':
        return src.length ? Math.min(...src) : Infinity;
      case 'threshold':
        return n.variable === 'day' && n.op === '>=' ? Math.max(n.value, before) : before;
      case 'tech':
        return n.start ? 0 : before + n.days;
      case 'building':
        return n.start ? 0 : before;
      case 'resource':
        return n.start ? 0 : src.length ? before : Infinity;
      case 'event':
        return before;
    }
  });
  let critical: Pacing['critical'] = null;
  const finite = [...earliest.values()].filter((v) => v !== Infinity);
  if (finite.length) {
    const days = Math.max(...finite);
    const last = d.nodes.filter((n) => earliest.get(n.id) === days);
    // Among ties, the one at the end of the chain: a technique's event comes after the technique.
    const end = last.find((n) => !g.out.get(n.id)!.some((e) => earliest.get(e.to) === days)) ?? last[0]!;
    critical = { id: end.id, days };
  }
  const ages: AgeSummary[] = [...d.ages.map((a) => a as Age | null), null].map((age) => ({ age, techs: 0, buildings: 0, days: 0, cost: new Map() }));
  let totalResearch = 0;
  for (const n of d.nodes) {
    if (n.kind !== 'tech' && n.kind !== 'building') continue;
    const summary = ages.find((s) => s.age?.id === n.age) ?? ages[ages.length - 1]!;
    if (n.kind === 'tech') {
      summary.techs++;
      if (!n.start) {
        summary.days += n.days;
        totalResearch += n.days;
      }
    } else summary.buildings++;
    if (n.start) continue;
    for (const c of n.cost) summary.cost.set(c.resource, (summary.cost.get(c.resource) ?? 0) + c.amount);
  }
  return { earliest, totalResearch, critical, ages: ages.filter((s) => s.age || s.techs || s.buildings) };
}

// ---------------------------------------------------------------------------------------------------
// Automatic layout

export interface Size {
  w: number;
  h: number;
}

const GAP_X = 110;
const GAP_Y = 26;

/**
 * Columns by longest chain of prerequisites (back edges of loops ignored), thresholds and gates pulled
 * next to what they feed, rows sorted by the average height of neighbours to keep edges short.
 */
export function arrange(d: Design, size: (id: string) => Size): Map<string, { x: number; y: number }> {
  const g = graphOf(d);
  const ids = d.nodes.map((n) => n.id);
  // Back edges: those closing a loop in a depth-first walk.
  const back = new Set<string>();
  const state = new Map<string, 1 | 2>();
  const order: string[] = [];
  const walk = (id: string): void => {
    state.set(id, 1);
    for (const e of g.out.get(id)!) {
      const s = state.get(e.to);
      if (s === 1) back.add(e.id);
      else if (!s) walk(e.to);
    }
    state.set(id, 2);
    order.push(id);
  };
  for (const id of ids) if (!state.has(id)) walk(id);
  order.reverse();
  const forwardIn = (id: string) => g.inc.get(id)!.filter((e) => !back.has(e.id));
  const forwardOut = (id: string) => g.out.get(id)!.filter((e) => !back.has(e.id));

  const layer = new Map<string, number>();
  for (const id of order) layer.set(id, Math.max(0, ...forwardIn(id).map((e) => layer.get(e.from)! + 1)));
  // Inputs without inputs of their own sit right before the first node they feed.
  for (const id of [...order].reverse()) {
    const n = g.byId.get(id)!;
    const outs = forwardOut(id);
    if ((n.kind === 'threshold' || n.kind === 'any' || n.kind === 'not') && forwardIn(id).length === 0 && outs.length) {
      layer.set(id, Math.max(0, Math.min(...outs.map((e) => layer.get(e.to)!)) - 1));
    }
  }

  const layers: string[][] = [];
  ids.forEach((id) => (layers[layer.get(id)!] ??= []).push(id));
  const cols = Array.from(layers, (l) => l ?? []);
  const original = new Map(d.nodes.map((n, i) => [n.id, n.y * 1e4 + i] as const));
  for (const col of cols) col.sort((a, b) => original.get(a)! - original.get(b)!);

  const y = new Map<string, number>();
  const center = (id: string) => y.get(id)! + size(id).h / 2;
  const place = (col: string[], wanted: Map<string, number>) => {
    col.sort((a, b) => wanted.get(a)! - wanted.get(b)!);
    let bottom = -Infinity;
    const placed: number[] = [];
    for (const id of col) {
      const top = Math.max(wanted.get(id)! - size(id).h / 2, bottom + GAP_Y);
      placed.push(top);
      bottom = top + size(id).h;
    }
    // Shift the block so that, on average, nodes sit where their neighbours want them.
    const drift = col.reduce((s, id, i) => s + (placed[i]! + size(id).h / 2 - wanted.get(id)!), 0) / Math.max(1, col.length);
    col.forEach((id, i) => y.set(id, placed[i]! - drift));
  };
  // First pass: stack each column.
  for (const col of cols) {
    let top = 0;
    for (const id of col) {
      y.set(id, top);
      top += size(id).h + GAP_Y;
    }
  }
  for (let iter = 0; iter < 8; iter++) {
    const down = iter % 2 === 0;
    const seq = down ? cols : [...cols].reverse();
    for (const col of seq) {
      const wanted = new Map<string, number>();
      for (const id of col) {
        const near = (down ? forwardIn(id).map((e) => e.from) : forwardOut(id).map((e) => e.to)).filter((o) => layer.get(o) !== layer.get(id));
        wanted.set(id, near.length ? near.reduce((s, o) => s + center(o), 0) / near.length : center(id));
      }
      place(col, wanted);
    }
  }

  const pos = new Map<string, { x: number; y: number }>();
  let x = 0;
  for (const col of cols) {
    for (const id of col) pos.set(id, { x, y: y.get(id)! });
    x += Math.max(0, ...col.map((id) => size(id).w)) + GAP_X;
  }
  const minY = Math.min(0, ...[...pos.values()].map((p) => p.y));
  for (const p of pos.values()) p.y = Math.round(p.y - minY);
  return pos;
}

// ---------------------------------------------------------------------------------------------------
// Playtest

/** A hand-driven state of the village, to walk through the tree and see what opens. */
export interface Trial {
  day: number;
  population: number;
  deaths: number;
  stock: Record<string, number>;
  built: Record<string, number>;
  researched: string[];
  /** Event id: the day it last happened. */
  happened: Record<string, number>;
}

export type TrialState = 'done' | 'open' | 'locked';

export interface TrialResult {
  holds: Map<string, boolean>;
  edgeOk: Map<string, boolean>;
  state: Map<string, TrialState>;
  /** What a locked node still waits for, in words. */
  missing: Map<string, string[]>;
}

/** The founding of the current game: five settlers, its starting stock, the town hall standing. */
export function newTrial(d: Design): Trial {
  const t: Trial = { day: 1, population: BALANCE.startVillagers, deaths: 0, stock: {}, built: {}, researched: [], happened: {} };
  for (const n of d.nodes) {
    if (n.kind === 'resource' && n.game === 'wood') t.stock[n.id] = BALANCE.startWood;
    if (n.kind === 'resource' && n.game === 'food') t.stock[n.id] = BALANCE.startFood;
    if (n.kind === 'building' && n.game === 'mairie') t.built[n.id] = 1;
  }
  return t;
}

export function evaluate(d: Design, t: Trial, g = graphOf(d)): TrialResult {
  const holds = new Map<string, boolean>();
  const visiting = new Set<string>();
  const researched = new Set(t.researched);
  const built = (id: string) => t.built[id] ?? 0;
  const stock = (id: string) => t.stock[id] ?? 0;

  const edgeOk = (e: Edge): boolean => {
    const src = g.byId.get(e.from)!;
    if (!hold(src)) return false;
    if (e.amount > 0 && src.kind === 'building' && built(src.id) < e.amount) return false;
    if (e.amount > 0 && src.kind === 'resource' && stock(src.id) < e.amount) return false;
    if (e.within > 0 && src.kind === 'event' && t.day - (t.happened[src.id] ?? -Infinity) > e.within) return false;
    return true;
  };
  const prereqs = (n: DesignNode) => g.inc.get(n.id)!.every(edgeOk);
  const measure = (n: ThresholdNode): number => {
    switch (n.variable) {
      case 'population':
        return t.population;
      case 'day':
        return t.day;
      case 'deaths':
        return t.deaths;
      case 'stock':
        return stock(n.ref);
      case 'buildings':
        return built(n.ref);
    }
  };
  const compare = (n: ThresholdNode) => (n.op === '>=' ? measure(n) >= n.value : measure(n) <= n.value);
  // A loop reads as false where it closes: loops are reported as errors anyway.
  function hold(n: DesignNode): boolean {
    const memo = holds.get(n.id);
    if (memo !== undefined) return memo;
    if (visiting.has(n.id)) return false;
    visiting.add(n.id);
    let v: boolean;
    switch (n.kind) {
      case 'tech':
        v = n.start || researched.has(n.id);
        break;
      case 'building':
        v = built(n.id) >= 1;
        break;
      case 'resource':
        v = n.start || (g.inc.get(n.id)!.length > 0 && prereqs(n));
        break;
      case 'event':
        v = t.happened[n.id] !== undefined;
        break;
      case 'threshold':
        v = compare(n) && prereqs(n);
        break;
      case 'any':
        v = g.inc.get(n.id)!.some(edgeOk);
        break;
      case 'not':
        v = !g.inc.get(n.id)!.some(edgeOk);
        break;
    }
    visiting.delete(n.id);
    holds.set(n.id, v);
    return v;
  }

  const edgeMap = new Map<string, boolean>();
  const state = new Map<string, TrialState>();
  const missing = new Map<string, string[]>();
  for (const n of d.nodes) hold(n);
  for (const e of d.edges) if (g.byId.has(e.from) && g.byId.has(e.to)) edgeMap.set(e.id, edgeOk(e));
  for (const n of d.nodes) {
    const ok = prereqs(n);
    let s: TrialState;
    switch (n.kind) {
      case 'tech':
        s = holds.get(n.id) ? 'done' : ok ? 'open' : 'locked';
        break;
      case 'building':
        s = built(n.id) >= 1 ? 'done' : n.start || ok ? 'open' : 'locked';
        break;
      case 'event':
        s = t.happened[n.id] !== undefined ? 'done' : ok ? 'open' : 'locked';
        break;
      default:
        s = holds.get(n.id) ? 'done' : 'locked';
    }
    state.set(n.id, s);
    if (s !== 'locked') continue;
    const why: string[] = [];
    if (n.kind === 'threshold' && !compare(n)) why.push(`Actuellement ${fmt(measure(n))}.`);
    if (n.kind === 'resource' && !n.start && g.inc.get(n.id)!.length === 0) why.push('Rien ne la produit.');
    if (n.kind === 'any') {
      if (!g.inc.get(n.id)!.length) why.push('Aucune entrée.');
      else why.push(`Une de ces conditions : ${g.inc.get(n.id)!.map((e) => reason(e)).join(' ; ')}`);
    } else if (n.kind === 'not') {
      for (const e of g.inc.get(n.id)!) if (edgeMap.get(e.id)) why.push(`« ${nameOf(d, e.from)} » ne doit pas tenir.`);
    } else {
      for (const e of g.inc.get(n.id)!) if (!edgeMap.get(e.id)) why.push(reason(e));
    }
    missing.set(n.id, why);
  }

  function reason(e: Edge): string {
    const src = g.byId.get(e.from)!;
    const label = `« ${labelOf(d, src)} »`;
    switch (src.kind) {
      case 'tech':
        return `${label} à rechercher`;
      case 'building':
        return e.amount > 1 ? `${label} : ${fmt(e.amount)} à bâtir (${fmt(built(src.id))} bâti${built(src.id) > 1 ? 's' : ''})` : `${label} à bâtir`;
      case 'resource':
        if (!holds.get(src.id)) return `${label} pas encore disponible`;
        return `${fmt(e.amount)} en stock de ${label} (${fmt(stock(src.id))})`;
      case 'event':
        if (t.happened[src.id] === undefined) return `${label} doit être arrivé`;
        return `${label} dans les ${fmt(e.within)} derniers jours`;
      case 'threshold':
        return `${labelOf(d, src)} (actuellement ${fmt(measure(src))})`;
      case 'any':
        return 'aucune des conditions du OU n’est remplie';
      case 'not':
        return 'une condition du NON est remplie';
    }
  }

  return { holds, edgeOk: edgeMap, state, missing };
}

/** Days between two occurrences at the trial's population and buildings; null: as soon as possible. */
export function expectedDays(e: EventNode, t: Trial): number | null {
  if (e.every <= 0) return null;
  const exposed = e.per === 'village' ? 1 : e.per === 'people' ? t.population : t.built[e.building] ?? 0;
  return exposed > 0 ? e.every / exposed : Infinity;
}

export function kindLabel(kind: NodeKind): string {
  return KIND_INFO[kind].label;
}
