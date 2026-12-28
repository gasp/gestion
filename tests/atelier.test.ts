import { describe, expect, it } from 'vitest';
import { arrange, cyclesOf, evaluate, findIssues, graphOf, newTrial, pacingOf, stepsOf } from '../atelier/src/analysis';
import { createNode, emptyDesign, normalize, serialize, type Design, type DesignNode } from '../atelier/src/model';
import { seedDesign } from '../atelier/src/seed';

// The designer's tool (atelier/): its graph checks, its playtest and its file format.

function tiny(): Design {
  return emptyDesign();
}

function add<T extends DesignNode>(d: Design, n: T, patch: Partial<T> = {}): T {
  Object.assign(n, patch);
  d.nodes.push(n);
  return n;
}

function link(d: Design, from: string, to: string, amount = 0, within = 0): void {
  d.edges.push({ id: `l${d.edges.length}`, from, to, amount, within });
}

describe('seed tree', () => {
  it('has no error and no warning: every node is reachable and paid in resources it can have', () => {
    const d = seedDesign();
    const problems = findIssues(d).filter((i) => i.severity !== 'info');
    expect(problems.map((i) => `${i.node}: ${i.text}`)).toEqual([]);
  });

  it('survives a write and a read unchanged', () => {
    const text = serialize(seedDesign());
    expect(serialize(normalize(JSON.parse(text)))).toBe(text);
  });
});

describe('file format', () => {
  it('drops links to missing nodes, duplicates and self-loops', () => {
    const d = normalize({
      version: 1,
      ages: [],
      nodes: [
        { id: 'a', kind: 'tech', name: 'A' },
        { id: 'a', kind: 'tech', name: 'doublon' },
        { id: 'b', kind: 'resource', name: 'B' },
        { id: 'c', kind: 'licorne' },
      ],
      edges: [
        { id: 'e1', from: 'a', to: 'b' },
        { id: 'e2', from: 'a', to: 'b' },
        { id: 'e3', from: 'a', to: 'zz' },
        { id: 'e4', from: 'b', to: 'b' },
      ],
    });
    expect(d.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    expect(d.edges.map((e) => e.id)).toEqual(['e1']);
    expect(d.nodes[0]).toMatchObject({ kind: 'tech', days: 0, cost: [], effects: [] });
  });

  it('refuses what is not a tree of this version', () => {
    expect(() => normalize({ version: 2 })).toThrow();
    expect(() => normalize([])).toThrow();
  });
});

describe('checks', () => {
  it('blames a resource nothing produces, and only warns about what depends on it', () => {
    const d = tiny();
    const ore = add(d, createNode(d, 'resource', 0, 0));
    const smith = add(d, createNode(d, 'building', 0, 0));
    link(d, ore.id, smith.id);
    const issues = findIssues(d);
    expect(issues.find((i) => i.node === ore.id)?.severity).toBe('error');
    expect(issues.find((i) => i.node === smith.id && i.text.startsWith('Jamais'))?.severity).toBe('warning');
  });

  it('finds loops of prerequisites', () => {
    const d = tiny();
    const a = add(d, createNode(d, 'tech', 0, 0), { name: 'A' });
    const b = add(d, createNode(d, 'tech', 0, 0), { name: 'B' });
    link(d, a.id, b.id);
    link(d, b.id, a.id);
    expect(cyclesOf(d)).toEqual([[a.id, b.id]]);
    expect(findIssues(d).filter((i) => i.text.startsWith('Boucle'))).toHaveLength(2);
    expect(stepsOf(d).get(a.id)).toBe(Infinity);
  });

  it('lets an OU open a node when one of its inputs is reachable', () => {
    const d = tiny();
    const free = add(d, createNode(d, 'tech', 0, 0));
    const never = add(d, createNode(d, 'resource', 0, 0));
    const or = add(d, createNode(d, 'any', 0, 0));
    const goal = add(d, createNode(d, 'event', 0, 0));
    link(d, free.id, or.id);
    link(d, never.id, or.id);
    link(d, or.id, goal.id);
    const steps = stepsOf(d);
    expect(steps.get(or.id)).toBe(1);
    expect(steps.get(goal.id)).toBe(2);
  });

  it('warns when a cost is paid in a resource that only arrives later', () => {
    const d = tiny();
    const stone = add(d, createNode(d, 'resource', 0, 0), { name: 'Pierre' });
    const quarry = add(d, createNode(d, 'building', 0, 0), { start: true });
    link(d, quarry.id, stone.id);
    const masonry = add(d, createNode(d, 'tech', 0, 0), { cost: [{ resource: stone.id, amount: 10 }] });
    expect(findIssues(d).some((i) => i.node === masonry.id && i.text.includes('disponible seulement'))).toBe(true);
    link(d, stone.id, masonry.id);
    expect(findIssues(d).some((i) => i.node === masonry.id && i.text.includes('disponible seulement'))).toBe(false);
  });
});

describe('playtest', () => {
  const d = seedDesign();
  const g = graphOf(d);
  const state = (t: ReturnType<typeof newTrial>, id: string) => evaluate(d, t, g).state.get(id);

  it('opens the tree step by step', () => {
    const t = newTrial(d);
    expect(state(t, 't-taille')).toBe('open');
    expect(state(t, 'b-carriere')).toBe('locked');
    expect(state(t, 'b-eglise')).toBe('locked');
    t.researched.push('t-taille');
    expect(state(t, 'b-carriere')).toBe('open');
    expect(state(t, 'b-puits')).toBe('locked');
    t.built['b-carriere'] = 1;
    expect(evaluate(d, t, g).holds.get('r-pierre')).toBe(true);
    expect(state(t, 'b-puits')).toBe('open');
    t.population = 20;
    expect(state(t, 'b-eglise')).toBe('open');
    expect(evaluate(d, t, g).missing.get('t-instruction')).toEqual(['« Église » à bâtir']);
  });

  it('counts buildings and windows of time on links', () => {
    const t = newTrial(d);
    t.built['b-chaumiere'] = 3;
    expect(state(t, 'e-incendie')).toBe('locked');
    t.built['b-chaumiere'] = 4;
    expect(state(t, 'e-incendie')).toBe('open');

    // The epidemic rides on the merchant for two days only.
    t.built['b-halle'] = 1;
    t.population = 15;
    t.day = 10;
    t.happened['e-marchand'] = 10;
    expect(state(t, 'e-epidemie')).toBe('open');
    t.day = 13;
    expect(state(t, 'e-epidemie')).toBe('locked');
  });

  it('reads NON as "as long as there is none"', () => {
    const t = newTrial(d);
    t.built['b-chaumiere'] = 4;
    t.happened['e-incendie'] = 1;
    expect(state(t, 'e-grand-incendie')).toBe('open');
    t.built['b-puits'] = 1;
    expect(state(t, 'e-grand-incendie')).toBe('locked');
  });
});

describe('pacing and layout', () => {
  it('adds up research days along the longest chain', () => {
    const d = seedDesign();
    const p = pacingOf(d);
    const techs = d.nodes.filter((n) => n.kind === 'tech');
    expect(p.totalResearch).toBe(techs.reduce((s, n) => s + (n.kind === 'tech' ? n.days : 0), 0));
    // Taille de pierre (3) then Métallurgie (5): iron cannot come before day 8.
    expect(p.earliest.get('r-fer')).toBe(8);
    expect(p.critical?.id).toBe('e-charte');
  });

  it('puts every prerequisite left of what it opens, without overlaps', () => {
    const d = seedDesign();
    const size = () => ({ w: 220, h: 90 });
    const pos = arrange(d, size);
    for (const e of d.edges) expect(pos.get(e.from)!.x, `${e.from} → ${e.to}`).toBeLessThan(pos.get(e.to)!.x);
    const boxes = [...pos.entries()];
    for (const [a, p] of boxes) {
      for (const [b, q] of boxes) {
        if (a >= b || p.x !== q.x) continue;
        expect(Math.abs(p.y - q.y), `${a} / ${b}`).toBeGreaterThanOrEqual(90);
      }
    }
  });
});
