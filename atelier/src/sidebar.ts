import type { Severity } from './analysis';
import type { Ctx } from './context';
import { h } from './dom';
import { KINDS, KIND_INFO, labelOf, nameOf } from './model';

const SEVERITY_LABEL: Record<Severity, [string, string]> = {
  error: ['erreur', 'erreurs'],
  warning: ['avertissement', 'avertissements'],
  info: ['remarque', 'remarques'],
};

/**
 * The left column. Its inputs are built once and only refreshed in place, so typing in the search
 * box or in a playtest number is never interrupted by the redraw that the change causes.
 */
export class Sidebar {
  private readonly palette: HTMLElement;
  private readonly searchInput: HTMLInputElement;
  private readonly results: HTMLElement;
  private readonly issuesBox: HTMLElement;
  private readonly trialBox: HTMLElement;
  private trialInputs = new Map<string, HTMLInputElement>();
  private trialSignature = '';

  constructor(
    root: HTMLElement,
    private readonly ctx: () => Ctx,
  ) {
    this.palette = h(
      'section',
      { class: 'palette' },
      h('h3', {}, 'Ajouter'),
      h(
        'div',
        { class: 'kinds' },
        ...KINDS.map((k) =>
          h(
            'button',
            {
              type: 'button',
              class: `kind-btn k-${k}`,
              style: `--c:${KIND_INFO[k].color}`,
              title: `${KIND_INFO[k].hint} Cliquez, ou glissez sur le canevas.`,
              draggable: 'true',
              onclick: () => this.ctx().addNode(k),
              ondragstart: (e: Event) => {
                const dt = (e as DragEvent).dataTransfer!;
                dt.setData('application/x-atelier-kind', k);
                dt.effectAllowed = 'copy';
              },
            },
            h('span', { class: 'dot' }),
            KIND_INFO[k].label,
          ),
        ),
      ),
    );
    this.searchInput = h('input', {
      type: 'search',
      placeholder: 'Chercher un nœud…',
      oninput: () => this.ctx().setSearch(this.searchInput.value),
      onkeydown: (e: Event) => {
        const ev = e as KeyboardEvent;
        if (ev.key === 'Enter') (this.results.querySelector('button') as HTMLButtonElement | null)?.click();
        if (ev.key === 'Escape') {
          this.searchInput.value = '';
          this.ctx().setSearch('');
          this.searchInput.blur();
        }
      },
    });
    this.results = h('div', { class: 'results' });
    this.issuesBox = h('section', { class: 'issues-box' });
    this.trialBox = h('section', { class: 'trial-box' });
    root.append(this.palette, h('section', { class: 'search' }, this.searchInput, this.results), this.trialBox, this.issuesBox);
  }

  focusSearch(): void {
    this.searchInput.focus();
    this.searchInput.select();
  }

  render(): void {
    const ctx = this.ctx();
    const trial = ctx.mode === 'trial';
    this.palette.hidden = trial;
    this.trialBox.hidden = !trial;
    this.renderResults(ctx);
    this.renderIssues(ctx);
    if (trial) this.renderTrial(ctx);
  }

  private renderResults(ctx: Ctx): void {
    const q = ctx.search.trim().toLowerCase();
    if (!q) {
      this.results.replaceChildren();
      return;
    }
    const hits = ctx.design.nodes.filter((n) => labelOf(ctx.design, n).toLowerCase().includes(q) || n.id.toLowerCase().includes(q));
    fill(
      this.results,
      ...hits.slice(0, 40).map((n) =>
        h(
          'button',
          { type: 'button', class: 'result', style: `--c:${KIND_INFO[n.kind].color}`, onclick: () => (ctx.select([n.id]), ctx.reveal(n.id)) },
          h('span', { class: 'dot' }),
          labelOf(ctx.design, n),
        ),
      ),
      hits.length ? null : h('p', { class: 'hint' }, 'Aucun nœud.'),
    );
  }

  private renderIssues(ctx: Ctx): void {
    const issues = ctx.analysis.issues;
    const by = (s: Severity) => issues.filter((i) => i.severity === s);
    const item = (i: (typeof issues)[number]) =>
      h(
        'li',
        { class: i.severity },
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              if (i.node) {
                ctx.select([i.node]);
                ctx.reveal(i.node);
              }
            },
          },
          i.node ? h('b', {}, nameOf(ctx.design, i.node)) : null,
          h('span', {}, i.text),
        ),
      );
    const head = (s: Severity) => {
      const n = by(s).length;
      return n ? h('span', { class: `count ${s}` }, `${n} ${SEVERITY_LABEL[s][n > 1 ? 1 : 0]}`) : null;
    };
    const serious = [...by('error'), ...by('warning')];
    const infos = by('info');
    fill(
      this.issuesBox,
      h('h3', {}, 'Vérifications'),
      serious.length ? h('div', { class: 'counts' }, head('error'), head('warning')) : h('p', { class: 'ok' }, 'Aucune erreur : tout est atteignable.'),
      serious.length ? h('ul', { class: 'issues' }, ...serious.map(item)) : null,
      infos.length ? h('details', {}, h('summary', {}, `${infos.length} ${SEVERITY_LABEL.info[infos.length > 1 ? 1 : 0]}`), h('ul', { class: 'issues' }, ...infos.map(item))) : null,
    );
  }

  private renderTrial(ctx: Ctx): void {
    const t = ctx.trial;
    const resources = ctx.design.nodes.filter((n) => n.kind === 'resource');
    const signature = resources.map((r) => `${r.id}:${labelOf(ctx.design, r)}`).join('|');
    const values: Record<string, number> = { day: t.day, population: t.population, deaths: t.deaths };
    for (const r of resources) values[`stock:${r.id}`] = t.stock[r.id] ?? 0;
    if (signature === this.trialSignature && this.trialInputs.size) {
      for (const [key, input] of this.trialInputs) if (document.activeElement !== input) input.value = String(values[key] ?? 0);
      this.paintStock(ctx);
      return;
    }
    this.trialSignature = signature;
    this.trialInputs = new Map();
    const stepper = (key: string, label: string, apply: (v: number) => void, step = 1) => {
      const input = h('input', {
        type: 'number',
        min: 0,
        step: 'any',
        value: String(values[key] ?? 0),
        oninput: () => {
          const v = input.valueAsNumber;
          if (Number.isFinite(v)) ctx.trialDo(() => apply(Math.max(0, v)));
        },
      });
      this.trialInputs.set(key, input);
      const bump = (delta: number) => () => {
        const v = Math.max(0, (Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : 0) + delta);
        input.value = String(v);
        ctx.trialDo(() => apply(v));
      };
      return h(
        'label',
        { class: 'stepper', 'data-key': key },
        h('span', { class: 'label' }, label),
        h('button', { type: 'button', class: 'icon', onclick: bump(-step), title: `−${step}` }, '−'),
        input,
        h('button', { type: 'button', class: 'icon', onclick: bump(step), title: `+${step}` }, '+'),
      );
    };
    fill(
      this.trialBox,
      h('h3', {}, 'Essai'),
      stepper('day', 'Jour', (v) => (ctx.trial.day = v)),
      stepper('population', 'Population', (v) => (ctx.trial.population = v)),
      stepper('deaths', 'Morts', (v) => (ctx.trial.deaths = v)),
      resources.length ? h('h4', {}, 'Stocks') : null,
      ...resources.map((r) => stepper(`stock:${r.id}`, labelOf(ctx.design, r), (v) => (ctx.trial.stock[r.id] = v), 10)),
      h('button', { type: 'button', class: 'wide', onclick: () => ctx.resetTrial() }, 'Recommencer l’essai'),
    );
    this.paintStock(ctx);
  }

  /** Greys out the stocks of resources not available yet. */
  private paintStock(ctx: Ctx): void {
    const holds = ctx.analysis.trial?.holds;
    for (const el of this.trialBox.querySelectorAll<HTMLElement>('[data-key^="stock:"]')) {
      const id = el.dataset.key!.slice('stock:'.length);
      el.classList.toggle('unavailable', !holds?.get(id));
    }
  }
}

function fill(el: HTMLElement, ...children: (Node | null)[]): void {
  el.replaceChildren(...children.filter((c): c is Node => c !== null));
}
