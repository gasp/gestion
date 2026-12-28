import { expectedDays, type Issue, type TrialState } from './analysis';
import type { Ctx } from './context';
import { h } from './dom';
import {
  AGE_COLORS,
  EFFECT_LABELS,
  GAME_BUILDINGS,
  GAME_RESOURCES,
  KINDS,
  KIND_INFO,
  VARIABLE_LABELS,
  createEffect,
  fmt,
  labelOf,
  nameOf,
  newId,
  type BuildingNode,
  type Choice,
  type Cost,
  type DesignNode,
  type Edge,
  type Effect,
  type EffectKind,
  type EventNode,
  type NodeKind,
  type Variable,
} from './model';
import { BUILDINGS } from '../../src/game/defs';
import type { BuildingKind, Resource } from '../../src/game/types';
import { SPRITES, spriteUrl } from './sprites';

export function renderInspector(root: HTMLElement, ctx: Ctx): void {
  const scroll = root.scrollTop;
  root.replaceChildren(...content(ctx));
  root.scrollTop = scroll;
}

function content(ctx: Ctx): HTMLElement[] {
  const { nodes, edge } = ctx.selection;
  if (edge) {
    const e = ctx.design.edges.find((x) => x.id === edge);
    if (e) return edgePanel(ctx, e);
  }
  if (nodes.length > 1) return multiPanel(ctx, nodes);
  const n = nodes.length === 1 ? ctx.design.nodes.find((x) => x.id === nodes[0]) : undefined;
  if (n) return ctx.mode === 'trial' ? trialPanel(ctx, n) : nodePanel(ctx, n);
  return ctx.mode === 'trial' ? trialHelp(ctx) : documentPanel(ctx);
}

// ---------------------------------------------------------------------------------------------------
// Form controls

function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return h('label', { class: 'field' }, h('span', { class: 'label' }, label), control, hint ? h('small', {}, hint) : null);
}

function text(value: string, onInput: (v: string) => void, placeholder = ''): HTMLInputElement {
  return h('input', { type: 'text', value, placeholder, oninput: (e: Event) => onInput((e.target as HTMLInputElement).value) });
}

function area(value: string, onInput: (v: string) => void, rows = 3, placeholder = ''): HTMLTextAreaElement {
  const el = h('textarea', { rows, placeholder, oninput: (e: Event) => onInput((e.target as HTMLTextAreaElement).value) });
  el.value = value;
  return el;
}

function number(value: number, onInput: (v: number) => void, opts: { min?: number; step?: number } = {}): HTMLInputElement {
  return h('input', {
    type: 'number',
    value: String(value),
    min: opts.min ?? null,
    step: opts.step ?? 'any',
    oninput: (e: Event) => {
      const v = (e.target as HTMLInputElement).valueAsNumber;
      if (Number.isFinite(v)) onInput(opts.min !== undefined ? Math.max(opts.min, v) : v);
    },
  });
}

function select<T extends string>(options: [T, string][], value: T, onChange: (v: T) => void, groups?: Map<string, [T, string][]>): HTMLSelectElement {
  const el = h('select', { onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value as T) });
  for (const [v, label] of options) el.append(h('option', { value: v }, label));
  if (groups) for (const [g, opts] of groups) el.append(h('optgroup', { label: g }, ...opts.map(([v, label]) => h('option', { value: v }, label))));
  el.value = value;
  return el;
}

function check(label: string, value: boolean, onChange: (v: boolean) => void, hint?: string): HTMLElement {
  return h(
    'label',
    { class: 'check' },
    h('input', { type: 'checkbox', checked: value, onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked) }),
    h('span', {}, label),
    hint ? h('small', {}, hint) : null,
  );
}

function button(label: string, onClick: () => void, cls = '', title = ''): HTMLButtonElement {
  return h('button', { type: 'button', class: cls, title: title || null, onclick: onClick }, label);
}

function section(title: string, ...children: (HTMLElement | null | false)[]): HTMLElement {
  return h('section', { class: 'group' }, h('h3', {}, title), ...children);
}

function nodeOptions(ctx: Ctx, kind: NodeKind, empty?: string): [string, string][] {
  const opts: [string, string][] = ctx.design.nodes.filter((n) => n.kind === kind).map((n) => [n.id, labelOf(ctx.design, n)]);
  return empty !== undefined ? [['', empty], ...opts] : opts;
}

// ---------------------------------------------------------------------------------------------------
// Node panel

function nodePanel(ctx: Ctx, n: DesignNode): HTMLElement[] {
  const d = ctx.design;
  const set = (key: string, fn: () => void, rebuild = false) => ctx.mutate(`${n.id}:${key}`, fn, rebuild);
  const info = KIND_INFO[n.kind];
  const out: HTMLElement[] = [
    h(
      'div',
      { class: 'panel-head', style: `--c:${info.color}` },
      h('span', { class: 'kind' }, info.label),
      h('code', { title: 'Identifiant, pour le code du jeu' }, n.id),
      h('span', { class: 'spacer' }),
      button('Dupliquer', () => ctx.duplicateSelection(), 'small'),
      button('Supprimer', () => ctx.removeSelection(), 'small danger'),
    ),
    h('p', { class: 'hint' }, info.hint),
  ];
  const ageSelect = (node: { age: string }) =>
    field(
      'Âge',
      select<string>(
        [['', '—'], ...d.ages.map((a) => [a.id, a.name] as [string, string])],
        node.age,
        (v) => set('age', () => (node.age = v)),
      ),
    );
  const nameField = () => {
    const input = text(n.name, (v) => set('name', () => (n.name = v)));
    input.dataset.role = 'name';
    return field('Nom', input);
  };

  switch (n.kind) {
    case 'tech':
      out.push(
        nameField(),
        ageSelect(n),
        check('Connue dès le départ', n.start, (v) => set('start', () => (n.start = v), true)),
        n.start ? null! : field('Recherche (jours de jeu)', number(n.days, (v) => set('days', () => (n.days = v)), { min: 0 }), 'Un jour de jeu dure une minute.'),
        section('Coût', costEditor(ctx, n.cost, n.id)),
        section('Effets', effectsEditor(ctx, n.effects, n.id)),
      );
      break;
    case 'building':
      out.push(
        nameField(),
        ageSelect(n),
        check('Constructible dès le départ', n.start, (v) => set('start', () => (n.start = v)), 'Quels que soient ses liens entrants.'),
        gameBuildingField(ctx, n),
        spriteField(ctx, n),
        section('Coût', costEditor(ctx, n.cost, n.id)),
        section('Effets', effectsEditor(ctx, n.effects, n.id)),
      );
      break;
    case 'resource':
      out.push(
        nameField(),
        check('Disponible dès le départ', n.start, (v) => set('start', () => (n.start = v), true)),
        field(
          'Ressource du jeu',
          select<string>(
            [['', '— prévue —'], ...Object.entries(GAME_RESOURCES)],
            n.game ?? '',
            (v) => set('game', () => (n.game = (v || null) as Resource | null), true),
          ),
        ),
      );
      break;
    case 'event':
      out.push(nameField(), field('Message au joueur', area(n.message, (v) => set('message', () => (n.message = v)), 2)), ...eventTiming(ctx, n));
      out.push(section('Effets', effectsEditor(ctx, n.effects, n.id)), section('Choix du joueur', choicesEditor(ctx, n.choices, n.id)));
      break;
    case 'threshold': {
      const refKind: NodeKind | null = n.variable === 'stock' ? 'resource' : n.variable === 'buildings' ? 'building' : null;
      out.push(
        field(
          'Mesure',
          select<Variable>(Object.entries(VARIABLE_LABELS) as [Variable, string][], n.variable, (v) =>
            set(
              'variable',
              () => {
                n.variable = v;
                n.ref = '';
              },
              true,
            ),
          ),
        ),
        refKind ? field(refKind === 'resource' ? 'Ressource' : 'Bâtiment', select<string>(nodeOptions(ctx, refKind, '—'), n.ref, (v) => set('ref', () => (n.ref = v)))) : null!,
        h(
          'div',
          { class: 'row' },
          field(
            'Comparaison',
            select<'>=' | '<='>(
              [
                ['>=', 'au moins (≥)'],
                ['<=', 'au plus (≤)'],
              ],
              n.op,
              (v) => set('op', () => (n.op = v)),
            ),
          ),
          field('Valeur', number(n.value, (v) => set('value', () => (n.value = v)))),
        ),
      );
      break;
    }
    case 'any':
    case 'not':
      out.push(
        h(
          'p',
          { class: 'explain' },
          n.kind === 'any'
            ? 'Reliez plusieurs conditions à ce OU, puis le OU à ce qu’elles permettent : une seule suffira.'
            : 'Reliez une condition à ce NON, puis le NON à ce qu’elle empêche : il tient tant que la condition ne tient pas. Exemple : « Puits » → NON → « Le feu gagne le hameau ».',
        ),
      );
      break;
  }
  out.push(field('Notes de conception', area(n.notes, (v) => set('notes', () => (n.notes = v)), 3, 'Intentions, sources, chiffres à vérifier…')));
  out.push(linksSection(ctx, n));
  const issues = ctx.analysis.byNode.get(n.id);
  if (issues?.length) out.push(issuesSection(issues));
  return out.filter(Boolean);
}

function gameBuildingField(ctx: Ctx, n: BuildingNode): HTMLElement {
  const sel = select<string>(
    [['', '— prévu —'], ...GAME_BUILDINGS.map((k) => [k, BUILDINGS[k].name] as [string, string])],
    n.game ?? '',
    (v) =>
      ctx.mutate(
        `${n.id}:game`,
        () => {
          n.game = (v || null) as BuildingKind | null;
        },
        true,
      ),
  );
  if (!n.game) return field('Bâtiment du jeu', sel, 'Liez-le s’il existe déjà dans le jeu.');
  const def = BUILDINGS[n.game];
  const facts = [
    `${fmt(def.cost)} bois`,
    `chantier ${fmt(def.buildWork)} s`,
    def.capacity ? `loge ${def.capacity}` : '',
    def.slots ? `${def.slots} postes` : '',
    def.radius ? `portée ${def.radius}` : '',
    def.minPop ? `dès ${def.minPop} habitants` : '',
  ].filter(Boolean);
  return field('Bâtiment du jeu', sel, `Dans le jeu : ${facts.join(', ')}.`);
}

function spriteField(ctx: Ctx, n: BuildingNode): HTMLElement {
  const url = spriteUrl(n.sprite);
  return field(
    'Sprite',
    h(
      'div',
      { class: 'sprite-pick' },
      select<string>([['', '— aucun —'], ...[...SPRITES.keys()].map((k) => [k, k] as [string, string])], n.sprite, (v) =>
        ctx.mutate(`${n.id}:sprite`, () => (n.sprite = v), true),
      ),
      url ? h('img', { src: url, alt: '' }) : null,
    ),
  );
}

function eventTiming(ctx: Ctx, n: EventNode): HTMLElement[] {
  const set = (key: string, fn: () => void, rebuild = false) => ctx.mutate(`${n.id}:${key}`, fn, rebuild);
  const random = n.every > 0;
  const out: HTMLElement[] = [
    field(
      'Quand ses conditions tiennent',
      select<'now' | 'random'>(
        [
          ['now', 'il arrive aussitôt'],
          ['random', 'il peut arriver, au hasard'],
        ],
        random ? 'random' : 'now',
        (v) => set('every', () => (n.every = v === 'random' ? 30 : 0), true),
      ),
    ),
  ];
  if (random) {
    out.push(
      h(
        'div',
        { class: 'row' },
        field('Une fois tous les (jours)', number(n.every, (v) => set('every-n', () => (n.every = v)), { min: 0.1 })),
        field(
          'Pour',
          select<EventNode['per']>(
            [
              ['village', 'le village'],
              ['people', 'chaque habitant'],
              ['building', 'chaque bâtiment…'],
            ],
            n.per,
            (v) => set('per', () => (n.per = v), true),
          ),
        ),
      ),
    );
    if (n.per === 'building') out.push(field('Bâtiment compté', select<string>(nodeOptions(ctx, 'building', '—'), n.building, (v) => set('building', () => (n.building = v)))));
    out.push(
      h(
        'p',
        { class: 'hint' },
        n.per === 'village'
          ? 'Fréquence fixe : elle ne suit pas la taille du village.'
          : 'Plus il y a d’exposés, plus il revient souvent : la lecture déduite des réglages de Banished (une occurrence tous les N ans par chose exposée).',
      ),
    );
  }
  out.push(check('Peut revenir', n.repeat, (v) => set('repeat', () => (n.repeat = v), true)));
  if (n.repeat) out.push(field('Délai avant de revenir (jours)', number(n.cooldown, (v) => set('cooldown', () => (n.cooldown = v)), { min: 0 })));
  return out;
}

function costEditor(ctx: Ctx, list: Cost[], owner: string): HTMLElement {
  const resources = nodeOptions(ctx, 'resource');
  const key = `${owner}:cost`;
  const rows = list.map((c, i) =>
    h(
      'div',
      { class: 'line' },
      select<string>(resources.some(([id]) => id === c.resource) ? resources : [[c.resource, '(supprimée)'], ...resources], c.resource, (v) => ctx.mutate(key, () => (c.resource = v))),
      number(c.amount, (v) => ctx.mutate(`${key}:${i}`, () => (c.amount = v)), { min: 0 }),
      button('×', () => ctx.mutate(key, () => list.splice(i, 1), true), 'icon', 'Retirer'),
    ),
  );
  return h(
    'div',
    { class: 'lines' },
    ...rows,
    resources.length
      ? button('+ Coût', () => ctx.mutate(key, () => list.push({ resource: resources[0]![0], amount: 10 }), true), 'add')
      : h('small', {}, 'Créez d’abord une ressource.'),
  );
}

function effectsEditor(ctx: Ctx, list: Effect[], owner: string): HTMLElement {
  const key = `${owner}:effects`;
  const kinds = Object.entries(EFFECT_LABELS) as [EffectKind, string][];
  const rows = list.map((e, i) => {
    const kind = select<EffectKind>(kinds, e.kind, (v) => ctx.mutate(key, () => (list[i] = createEffect(v, ctx.design)), true));
    const k = `${key}:${i}`;
    const remove = button('×', () => ctx.mutate(key, () => list.splice(i, 1), true), 'icon', 'Retirer');
    let fields: HTMLElement[] = [];
    switch (e.kind) {
      case 'stock':
        fields = [select<string>(nodeOptions(ctx, 'resource', '—'), e.resource, (v) => ctx.mutate(k, () => (e.resource = v))), number(e.amount, (v) => ctx.mutate(k, () => (e.amount = v)))];
        break;
      case 'people':
        fields = [number(e.amount, (v) => ctx.mutate(k, () => (e.amount = v)))];
        break;
      case 'destroy':
        fields = [select<string>(nodeOptions(ctx, 'building', '—'), e.building, (v) => ctx.mutate(k, () => (e.building = v))), number(e.count, (v) => ctx.mutate(k, () => (e.count = v)), { min: 0 })];
        break;
      case 'upgrade':
        fields = [select<string>(nodeOptions(ctx, 'building', '—'), e.building, (v) => ctx.mutate(k, () => (e.building = v))), text(e.text, (v) => ctx.mutate(k, () => (e.text = v)), 'quoi : 4 postes au lieu de 3…')];
        break;
      case 'modifier':
        fields = [
          text(e.target, (v) => ctx.mutate(k, () => (e.target = v)), 'cible : rendement des champs…'),
          labeled('%', number(e.percent, (v) => ctx.mutate(k, () => (e.percent = v)))),
          labeled('jours', number(e.days, (v) => ctx.mutate(k, () => (e.days = v)), { min: 0 }), '0 : pour toujours'),
        ];
        break;
      case 'note':
        fields = [text(e.text, (v) => ctx.mutate(k, () => (e.text = v)), 'effet décrit en mots')];
        break;
    }
    return h('div', { class: 'line effect' }, kind, ...fields, remove);
  });
  return h('div', { class: 'lines' }, ...rows, button('+ Effet', () => ctx.mutate(key, () => list.push(createEffect('modifier', ctx.design)), true), 'add'));
}

function labeled(unit: string, input: HTMLElement, title = ''): HTMLElement {
  return h('span', { class: 'unit', title: title || null }, input, h('small', {}, unit));
}

function choicesEditor(ctx: Ctx, list: Choice[], owner: string): HTMLElement {
  const key = `${owner}:choices`;
  return h(
    'div',
    { class: 'choices' },
    ...list.map((c, i) =>
      h(
        'div',
        { class: 'choice' },
        h(
          'div',
          { class: 'line' },
          text(c.label, (v) => ctx.mutate(`${key}:${i}`, () => (c.label = v)), `Choix ${i + 1}`),
          button('×', () => ctx.mutate(key, () => list.splice(i, 1), true), 'icon', 'Retirer ce choix'),
        ),
        effectsEditor(ctx, c.effects, `${owner}:choice${i}`),
      ),
    ),
    button('+ Choix', () => ctx.mutate(key, () => list.push({ label: '', effects: [] }), true), 'add'),
    list.length ? null : h('small', {}, 'Sans choix, ses effets s’appliquent d’office.'),
  );
}

function linksSection(ctx: Ctx, n: DesignNode): HTMLElement {
  const d = ctx.design;
  const incoming = d.edges.filter((e) => e.to === n.id);
  const outgoing = d.edges.filter((e) => e.from === n.id);
  const chip = (e: Edge, other: string) => {
    const o = d.nodes.find((x) => x.id === other);
    const color = o ? KIND_INFO[o.kind].color : '#999';
    const extra = e.amount > 0 ? ` ≥ ${fmt(e.amount)}` : e.within > 0 ? ` ≤ ${fmt(e.within)} j` : '';
    return h(
      'span',
      { class: 'link-chip', style: `--c:${color}` },
      button(nameOf(d, other) + extra, () => ctx.select([], e.id), 'link-name', 'Régler ce lien'),
      button('→', () => (ctx.select([other]), ctx.reveal(other)), 'icon', 'Aller au nœud'),
      button('×', () => ctx.mutate(`edge:${e.id}`, () => d.edges.splice(d.edges.indexOf(e), 1), true), 'icon', 'Supprimer ce lien'),
    );
  };
  const picker = (label: string, onPick: (id: string) => void, exclude: Set<string>) => {
    const groups = new Map<string, [string, string][]>();
    for (const k of KINDS) {
      const opts = d.nodes.filter((x) => x.kind === k && x.id !== n.id && !exclude.has(x.id)).map((x) => [x.id, labelOf(d, x)] as [string, string]);
      if (opts.length) groups.set(KIND_INFO[k].label, opts);
    }
    return select<string>([['', label]], '', (v) => v && onPick(v), groups);
  };
  return section(
    'Liens',
    h('div', { class: 'links' }, h('span', { class: 'label' }, n.kind === 'any' ? 'Une de ces conditions' : 'Demande'), ...incoming.map((e) => chip(e, e.from))),
    picker('+ Ajouter un prérequis…', (id) => ctx.connect(id, n.id), new Set(incoming.map((e) => e.from))),
    h('div', { class: 'links' }, h('span', { class: 'label' }, 'Permet'), ...outgoing.map((e) => chip(e, e.to))),
    picker('+ Ajouter ce qu’il permet…', (id) => ctx.connect(n.id, id), new Set(outgoing.map((e) => e.to))),
  );
}

function issuesSection(issues: Issue[]): HTMLElement {
  return section('Problèmes', h('ul', { class: 'issues' }, ...issues.map((i) => h('li', { class: i.severity }, i.text))));
}

// ---------------------------------------------------------------------------------------------------
// Edge, several nodes, document

function edgePanel(ctx: Ctx, e: Edge): HTMLElement[] {
  const d = ctx.design;
  const from = d.nodes.find((n) => n.id === e.from)!;
  const set = (key: string, fn: () => void, rebuild = false) => ctx.mutate(`${e.id}:${key}`, fn, rebuild);
  const out: HTMLElement[] = [
    h(
      'div',
      { class: 'panel-head', style: `--c:${KIND_INFO[from.kind].color}` },
      h('span', { class: 'kind' }, 'Lien'),
      h('span', { class: 'spacer' }),
      button(
        'Inverser',
        () =>
          set(
            'flip',
            () => {
              if (!d.edges.some((x) => x.from === e.to && x.to === e.from)) [e.from, e.to] = [e.to, e.from];
            },
            true,
          ),
        'small',
      ),
      button('Supprimer', () => ctx.removeSelection(), 'small danger'),
    ),
    h(
      'p',
      { class: 'explain' },
      h('b', {}, `« ${nameOf(d, e.to)} »`),
      ' demande ',
      h('b', {}, `« ${nameOf(d, e.from)} »`),
      '.',
    ),
  ];
  if (from.kind === 'building') out.push(field('Nombre bâti, au moins', number(e.amount, (v) => set('amount', () => (e.amount = v)), { min: 0, step: 1 }), '0 ou 1 : un seul suffit.'));
  if (from.kind === 'resource') out.push(field('En stock, au moins', number(e.amount, (v) => set('amount', () => (e.amount = v)), { min: 0 }), '0 : il suffit qu’elle soit disponible.'));
  if (from.kind === 'event') out.push(field('Arrivé dans les derniers (jours)', number(e.within, (v) => set('within', () => (e.within = v)), { min: 0 }), '0 : à n’importe quel moment de la partie. Sinon, une fenêtre : « une épidémie dans les 2 jours après le marchand ».'));
  out.push(
    h(
      'div',
      { class: 'row' },
      button('Aller à la source', () => (ctx.select([e.from]), ctx.reveal(e.from)), 'small'),
      button('Aller à la cible', () => (ctx.select([e.to]), ctx.reveal(e.to)), 'small'),
    ),
  );
  return out;
}

function multiPanel(ctx: Ctx, ids: string[]): HTMLElement[] {
  return [
    h('div', { class: 'panel-head' }, h('span', { class: 'kind' }, `${ids.length} nœuds`), h('span', { class: 'spacer' }), button('Dupliquer', () => ctx.duplicateSelection(), 'small'), button('Supprimer', () => ctx.removeSelection(), 'small danger')),
    h('ul', { class: 'plain' }, ...ids.map((id) => h('li', {}, button(nameOf(ctx.design, id), () => ctx.select([id]), 'link-name')))),
    h('p', { class: 'hint' }, 'Glissez l’un d’eux pour déplacer tout le groupe.'),
  ];
}

function documentPanel(ctx: Ctx): HTMLElement[] {
  const d = ctx.design;
  const p = ctx.analysis.pacing;
  const set = (key: string, fn: () => void, rebuild = false) => ctx.mutate(`doc:${key}`, fn, rebuild);
  const ages = d.ages.map((a, i) =>
    h(
      'div',
      { class: 'line' },
      h('input', { type: 'color', value: a.color, oninput: (e: Event) => set(`age-color:${a.id}`, () => (a.color = (e.target as HTMLInputElement).value)) }),
      text(a.name, (v) => set(`age-name:${a.id}`, () => (a.name = v))),
      button('↑', () => set('ages', () => d.ages.splice(i - 1, 0, ...d.ages.splice(i, 1)), true), 'icon', 'Plus tôt'),
      button(
        '×',
        () => {
          const used = d.nodes.filter((n) => (n.kind === 'tech' || n.kind === 'building') && n.age === a.id).length;
          if (used && !confirm(`${used} nœud${used > 1 ? 's' : ''} de l’âge « ${a.name} » n’auront plus d’âge. Supprimer ?`)) return;
          set('ages', () => d.ages.splice(i, 1), true);
        },
        'icon',
        'Supprimer cet âge',
      ),
    ),
  );
  const resourceName = (id: string) => nameOf(d, id).toLowerCase();
  const rows = p.ages.map((s) =>
    h(
      'tr',
      {},
      h('th', {}, s.age ? h('span', { class: 'chip age', style: `--c:${s.age.color}` }, s.age.name) : 'Sans âge'),
      h('td', {}, String(s.techs)),
      h('td', {}, String(s.buildings)),
      h('td', {}, fmt(s.days)),
      h('td', { class: 'costs' }, [...s.cost].map(([r, v]) => `${fmt(v)} ${resourceName(r)}`).join(', ') || '—'),
    ),
  );
  const counts = KINDS.map((k) => [k, d.nodes.filter((n) => n.kind === k).length] as const).filter(([, c]) => c > 0);
  return [
    h('div', { class: 'panel-head' }, h('span', { class: 'kind' }, 'Document')),
    field('Titre', text(d.title, (v) => set('title', () => (d.title = v)))),
    field('Notes', area(d.notes, (v) => set('notes', () => (d.notes = v)), 6)),
    section(
      'Âges',
      h('p', { class: 'hint' }, 'Les grandes périodes de la partie, de la première à la dernière.'),
      h('div', { class: 'lines' }, ...ages, button('+ Âge', () => set('ages', () => d.ages.push({ id: newId(d, 'age'), name: `Âge ${d.ages.length + 1}`, color: AGE_COLORS[d.ages.length % AGE_COLORS.length]! }), true), 'add')),
    ),
    section(
      'Rythme',
      h('table', { class: 'pacing' }, h('thead', {}, h('tr', {}, h('th', {}, 'Âge'), h('th', { title: 'Techniques' }, 'Tech.'), h('th', { title: 'Bâtiments' }, 'Bât.'), h('th', { title: 'Jours de recherche' }, 'Jours'), h('th', {}, 'Coûts'))), h('tbody', {}, ...rows)),
      h('p', {}, `Toutes les techniques à la suite : `, h('b', {}, `${fmt(p.totalResearch)} jours`), ' de recherche (un jour = une minute de jeu).'),
      p.critical ? h('p', {}, 'Si seule la recherche freinait, le dernier nœud serait ', h('b', {}, `« ${nameOf(d, p.critical.id)} »`), `, au jour ${fmt(Math.round(p.critical.days))} au plus tôt.`) : null,
      check('Afficher sur chaque nœud son jour au plus tôt', ctx.showPacing, (v) => ctx.setShowPacing(v)),
    ),
    section('Contenu', h('p', { class: 'hint' }, counts.map(([k, c]) => `${c} ${KIND_INFO[k].label.toLowerCase()}${c > 1 && !['OU', 'NON'].includes(KIND_INFO[k].label) ? 's' : ''}`).join(' · ') || 'Vide.')),
    section(
      'Mode d’emploi',
      h(
        'ul',
        { class: 'help' },
        h('li', {}, 'Un lien se lit « la source est requise pour la cible ». Plusieurs liens entrants : il les faut tous, sauf dans un OU.'),
        h('li', {}, 'Tirez depuis le rond de droite d’un nœud vers un autre nœud. Lâché dans le vide, il propose d’en créer un.'),
        h('li', {}, 'Double-clic dans le vide : ajouter un nœud. Maj + glisser : sélection par rectangle.'),
        h('li', {}, 'Glisser le fond ou la barre d’espace : déplacer la vue. Pincer ou Ctrl + molette : zoomer.'),
        h('li', {}, 'Suppr : effacer la sélection. ⌘Z / ⇧⌘Z : annuler, rétablir. ⌘D : dupliquer. F : cadrer. / : chercher. T : mode Essai.'),
        h('li', {}, 'Mode Essai : cliquez les techniques, bâtiments et événements pour jouer l’arbre à la main.'),
      ),
    ),
  ];
}

// ---------------------------------------------------------------------------------------------------
// Playtest

const STATE_LABEL: Record<TrialState, string> = { done: 'Acquis', open: 'Possible', locked: 'Verrouillé' };

function trialPanel(ctx: Ctx, n: DesignNode): HTMLElement[] {
  const d = ctx.design;
  const t = ctx.trial;
  const result = ctx.analysis.trial!;
  const state = result.state.get(n.id) ?? 'locked';
  const info = KIND_INFO[n.kind];
  const out: HTMLElement[] = [
    h('div', { class: 'panel-head', style: `--c:${info.color}` }, h('span', { class: 'kind' }, info.label), h('span', { class: `state s-${state}` }, n.kind === 'event' && state === 'done' ? 'Arrivé' : STATE_LABEL[state])),
    h('h2', { class: 'trial-name' }, labelOf(d, n)),
  ];
  const missing = result.missing.get(n.id);
  if (missing?.length) out.push(section('Il manque', h('ul', { class: 'issues' }, ...missing.map((m) => h('li', { class: 'warning' }, m)))));
  switch (n.kind) {
    case 'tech':
      if (n.start) out.push(h('p', { class: 'hint' }, 'Connue dès le départ.'));
      else if (t.researched.includes(n.id)) out.push(button('Oublier', () => ctx.trialDo((x) => (x.researched = x.researched.filter((id) => id !== n.id)))));
      else out.push(button(state === 'locked' ? 'Forcer la recherche' : 'Rechercher', () => ctx.trialDo((x) => x.researched.push(n.id)), 'primary'));
      break;
    case 'building': {
      const count = t.built[n.id] ?? 0;
      out.push(
        h(
          'div',
          { class: 'row' },
          button('Bâtir (+1)', () => ctx.trialDo((x) => (x.built[n.id] = count + 1)), 'primary'),
          count > 0 ? button('Démolir (−1)', () => ctx.trialDo((x) => (x.built[n.id] = count - 1))) : null!,
          h('span', { class: 'count' }, `${count} bâti${count > 1 ? 's' : ''}`),
        ),
      );
      break;
    }
    case 'event': {
      const happened = t.happened[n.id];
      const every = expectedDays(n, t);
      out.push(
        h(
          'p',
          {},
          every === null ? 'Arrive dès que ses conditions tiennent.' : every === Infinity ? 'Rien n’y est exposé pour l’instant.' : `Au rythme actuel : environ une fois tous les ${fmt(Math.round(every * 10) / 10)} jours.`,
        ),
      );
      if (n.message) out.push(h('blockquote', {}, n.message));
      out.push(
        h(
          'div',
          { class: 'row' },
          button(happened === undefined ? 'Déclencher' : 'Déclencher à nouveau', () => ctx.trialDo((x) => (x.happened[n.id] = x.day)), 'primary'),
          happened !== undefined ? button('Effacer', () => ctx.trialDo((x) => delete x.happened[n.id])) : null!,
        ),
      );
      if (happened !== undefined) out.push(h('p', { class: 'hint' }, `Arrivé au jour ${fmt(happened)}.`));
      break;
    }
    default:
      out.push(h('p', { class: 'hint' }, n.kind === 'resource' ? 'Une ressource se débloque seule, quand ce qui la produit est là.' : 'Se calcule seul, d’après la population, le jour, les stocks et ses entrées.'));
  }
  return out.filter(Boolean);
}

function trialHelp(ctx: Ctx): HTMLElement[] {
  const result = ctx.analysis.trial!;
  const count = (s: TrialState) => [...result.state.entries()].filter(([id, v]) => v === s && ['tech', 'building', 'event'].includes(ctx.design.nodes.find((n) => n.id === id)!.kind)).length;
  return [
    h('div', { class: 'panel-head' }, h('span', { class: 'kind' }, 'Essai')),
    h('p', {}, 'Jouez l’arbre à la main. Un clic sur un nœud possible (liseré vert) le recherche, le bâtit ou le déclenche ; un clic sur un autre montre ce qui lui manque. Réglez jour, population et stocks à gauche.'),
    h('ul', { class: 'legend' }, h('li', { class: 's-done' }, `Acquis : ${count('done')}`), h('li', { class: 's-open' }, `Possible : ${count('open')}`), h('li', { class: 's-locked' }, `Verrouillé : ${count('locked')}`)),
    h('p', { class: 'hint' }, 'Un nœud verrouillé peut être forcé depuis ce panneau, pour tester une branche sans tout débloquer.'),
  ];
}
