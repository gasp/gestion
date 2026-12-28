import { BUILDINGS } from '../../src/game/defs';
import type { BuildingKind } from '../../src/game/types';
import type { BuildingNode, Choice, Cost, Design, DesignNode, Effect, EventNode, TechNode, ThresholdNode } from './model';

/**
 * A first tree for Perche Pixel, drawn from research/reports: the current game (hamlet to church) as
 * the first age, then stone, iron and tools as material tiers, merchants and newcomers as the real
 * unlocks, and events that grow with the village or ride on its opportunities. Times are game days
 * (one minute of play): a game currently reaches its church in 6 to 15 of them.
 */
export function seedDesign(): Design {
  const d: Design = {
    version: 1,
    title: 'Arbre de Perche Pixel',
    notes: [
      'Repères tirés de research/reports (Banished) :',
      '- Banished n’a pas d’arbre : ce sont les matériaux qui font les paliers (le fer coupe le menu en deux). Ici chaque palier passe aussi par une ressource : pierre, fer, puis outils.',
      '- Ses vrais déblocages sont ce qu’on ne peut pas bâtir : semences et bétail des marchands, une génération instruite, des immigrants (quatre conditions).',
      '- La critique récurrente : la pression retombe une fois la ville stable. D’où des événements qui grandissent avec le village (par habitant, par bâtiment) et des occasions qui portent leur propre risque (marchand → épidémie).',
      '- Fréquence « 1 fois tous les N jours par unité exposée » : c’est la lecture, déduite, des réglages de Banished.',
    ].join('\n'),
    ages: [
      { id: 'hameau', name: 'Hameau', color: '#5a944a' },
      { id: 'village', name: 'Village', color: '#c5ad31' },
      { id: 'bourg', name: 'Bourg', color: '#4f86b8' },
    ],
    nodes: [],
    edges: [],
  };
  const add = <T extends DesignNode>(n: T): string => {
    d.nodes.push(n);
    return n.id;
  };
  const link = (from: string, to: string, amount = 0, within = 0) => {
    d.edges.push({ id: `l${d.edges.length + 1}`, from, to, amount, within });
  };
  const base = (id: string, name: string, notes = '') => ({ id, name, notes, x: 0, y: 0 });
  const cost = (...pairs: [string, number][]): Cost[] => pairs.map(([resource, amount]) => ({ resource, amount }));
  const tech = (id: string, name: string, age: string, days: number, c: Cost[], effects: Effect[] = [], notes = ''): string =>
    add<TechNode>({ ...base(id, name, notes), kind: 'tech', age, start: false, cost: c, days, effects });
  const building = (id: string, name: string, age: string, c: Cost[], opts: Partial<BuildingNode> = {}): string =>
    add<BuildingNode>({ ...base(id, name), kind: 'building', age, start: false, game: null, sprite: '', cost: c, effects: [], ...opts });
  const event = (id: string, name: string, opts: Partial<EventNode>): string =>
    add<EventNode>({
      ...base(id, name),
      kind: 'event',
      message: '',
      every: 0,
      per: 'village',
      building: '',
      repeat: false,
      cooldown: 0,
      effects: [],
      choices: [],
      ...opts,
    });
  const threshold = (id: string, variable: ThresholdNode['variable'], value: number): string =>
    add<ThresholdNode>({ ...base(id, ''), kind: 'threshold', variable, ref: '', op: '>=', value });
  const modifier = (target: string, percent: number, days = 0): Effect => ({ kind: 'modifier', target, percent, days });
  const choice = (label: string, ...effects: Effect[]): Choice => ({ label, effects });

  // Resources
  const bois = add({ ...base('r-bois', 'Bois'), kind: 'resource', start: true, game: 'wood' });
  const nourriture = add({ ...base('r-nourriture', 'Nourriture'), kind: 'resource', start: true, game: 'food' });
  const pierre = add({ ...base('r-pierre', 'Pierre'), kind: 'resource', start: false, game: null });
  const fer = add({
    ...base('r-fer', 'Fer', 'Clin d’œil local : le Perche a eu ses forges.'),
    kind: 'resource',
    start: false,
    game: null,
  });
  const outils = add({
    ...base('r-outils', 'Outils', 'Banished : sans outil, un ouvrier est bien plus lent, et les outils s’usent. L’usure entretient la demande.'),
    kind: 'resource',
    start: false,
    game: null,
  });
  const pommes = add({ ...base('r-pommes', 'Pommes'), kind: 'resource', start: false, game: null });
  const cidre = add({ ...base('r-cidre', 'Cidre'), kind: 'resource', start: false, game: null });

  // The current game: everything open from the founding, except what asks for inhabitants.
  const fromGame = (kind: BuildingKind, sprite: string, start: boolean): string => {
    const def = BUILDINGS[kind];
    return building(`b-${kind}`, def.name, 'hameau', def.cost > 0 ? cost([bois, def.cost]) : [], { game: kind, sprite, start });
  };
  const mairie = fromGame('mairie', 'building/mairie', true);
  fromGame('scierie', 'scierie/idle-0', true);
  const ferme = fromGame('ferme', 'elementdecord/bloquant/LE BOULAY', true);
  const champ = fromGame('champ', 'elementdecord/nonbloquant/CHAMP BLE', true);
  const chaumiere = fromGame('chaumiere', 'house/H1', true);
  const maison = fromGame('maison', 'house/H4', false);
  const eglise = fromGame('eglise', 'church/church', false);
  const pop10 = threshold('s-pop10', 'population', BUILDINGS.maison.minPop);
  const pop20 = threshold('s-pop20', 'population', BUILDINGS.eglise.minPop);
  link(pop10, maison);
  link(pop20, eglise);

  // Stone: the second tier.
  const taille = tech(
    't-taille',
    'Taille de pierre',
    'hameau',
    3,
    cost([bois, 40]),
    [],
    'Banished : 11 des 22 bâtiments à prix fixe demandent du fer, qui fait office de palier. Ici, la pierre ouvre le deuxième.',
  );
  const carriere = building('b-carriere', 'Carrière', 'hameau', cost([bois, 30]));
  link(taille, carriere);
  link(carriere, pierre);
  const puits = building('b-puits', 'Puits', 'hameau', cost([pierre, 20]), {
    sprite: 'elementdecord/bloquant/citerne',
    effects: [modifier('Propagation des incendies', -50)],
  });
  link(pierre, puits);
  tech('t-assolement', 'Assolement', 'hameau', 3, cost([nourriture, 30]), [modifier('Risque de rouille', -50), modifier('Rendement des champs', 10)],
    'Banished a retiré la fertilité du sol : « la rotation virtuelle n’est pas amusante ». La garder comme parade à la rouille, pas comme corvée.');
  link(ferme, 't-assolement');

  // Village: what the church opens.
  const instruction = tech('t-instruction', 'Instruction', 'village', 4, cost([bois, 40]));
  link(eglise, instruction);
  const ecole = building('b-ecole', 'École', 'village', cost([bois, 50]), {
    sprite: 'universite/idle',
    effects: [modifier('Production des habitants instruits', 50)],
  });
  d.nodes.find((n) => n.id === ecole)!.notes =
    'Banished (lecture déduite) : l’instruction double ce que rapporte un geste pour les outils, le fer et la pierre, et ajoute 25 à 50 % à la plupart des autres ; elle coûte des années de travail par enfant.';
  link(instruction, ecole);

  const commerce = tech('t-commerce', 'Commerce', 'village', 4, cost([bois, 50]));
  link(eglise, commerce);
  const halle = building('b-halle', 'Halle', 'village', cost([bois, 60], [pierre, 40]), { sprite: 'marche/idle' });
  link(commerce, halle);
  link(pierre, halle);

  const simples = tech('t-simples', 'Herboristerie', 'village', 2, cost([nourriture, 20]));
  link(eglise, simples);
  const herboriste = building('b-herboriste', 'Herboriste', 'village', cost([bois, 30]), { effects: [modifier('Risque d’épidémie', -50)] });
  link(simples, herboriste);

  // Iron, then tools.
  const metal = tech('t-metal', 'Métallurgie', 'village', 5, cost([bois, 60], [pierre, 30]));
  link(taille, metal);
  link(pierre, metal);
  link(eglise, metal);
  const miniere = building('b-miniere', 'Minière de fer', 'village', cost([bois, 40], [pierre, 30]));
  link(metal, miniere);
  link(miniere, fer);
  const forge = building('b-forge', 'Forge', 'village', cost([bois, 30], [pierre, 40], [fer, 20]), { effects: [modifier('Vitesse de travail', 25)] });
  link(fer, forge);
  link(forge, outils);

  const maconnerie = tech('t-maconnerie', 'Maçonnerie', 'village', 4, cost([pierre, 40]));
  link(pierre, maconnerie);
  link(eglise, maconnerie);
  const maisonPierre = building('b-maison-pierre', 'Maison de pierre', 'village', cost([bois, 24], [pierre, 40], [fer, 10]), {
    effects: [modifier('Risque d’incendie', -50), { kind: 'note', text: 'Loge 6, comme la maison de bourg.' }],
  });
  d.nodes.find((n) => n.id === maisonPierre)!.notes = 'Coût calqué sur la maison de pierre de Banished (24 rondins, 40 pierres, 10 fers), qui brûle aussi un tiers de bois de chauffe en moins.';
  link(maconnerie, maisonPierre);
  link(fer, maisonPierre);

  // The merchant: the only door to new species, and to disease.
  const pop15 = threshold('s-pop15', 'population', 15);
  const marchand = event('e-marchand', 'Marchand ambulant', {
    message: 'Un marchand ambulant s’arrête à la halle.',
    every: 6,
    repeat: true,
    cooldown: 4,
    choices: [
      choice('Acheter des greffons de pommier', { kind: 'stock', resource: bois, amount: -60 }, { kind: 'note', text: 'Ouvre le verger' }),
      choice('Acheter un couple de percherons', { kind: 'stock', resource: nourriture, amount: -80 }, { kind: 'note', text: 'Ouvre l’élevage du percheron' }),
      choice('Le laisser repartir'),
    ],
    notes:
      'Banished : le comptoir est la seule source de semences et de bétail, et chaque passage de marchand ouvre une fenêtre de maladie de deux mois. L’occasion porte son propre risque.',
  });
  link(halle, marchand);
  link(pop15, marchand);
  const verger = building('b-verger', 'Verger', 'village', cost([bois, 10]), { sprite: 'elementdecord/bloquant/fermepomme' });
  link(marchand, verger);
  link(verger, pommes);
  const pressurage = tech('t-cidre', 'Pressurage', 'village', 3, cost([bois, 30]));
  link(pommes, pressurage);
  const pressoir = building('b-pressoir', 'Pressoir', 'village', cost([bois, 40], [pierre, 10]), { effects: [modifier('Délai entre deux arrivées', -20)] });
  link(pressurage, pressoir);
  link(pressoir, cidre);

  // Newcomers: four conditions, as Banished's nomads.
  const pop25 = threshold('s-pop25', 'population', 25);
  const colporteurs = event('e-colporteurs', 'Colporteurs et journaliers', {
    message: 'Une troupe de journaliers demande à s’installer.',
    every: 12,
    repeat: true,
    cooldown: 8,
    choices: [choice('Les accueillir', { kind: 'people', amount: 3 }), choice('Les renvoyer')],
    notes:
      'Banished : les nomades demandent mairie, marché, comptoir et 8 habitants ; un groupe fait 5 à 15 % de la population et arrive sans outils ni instruction.',
  });
  link(mairie, colporteurs);
  link(halle, colporteurs);
  link(eglise, colporteurs);
  link(pop25, colporteurs);

  const contagion = add({ ...base('ou-contagion', ''), kind: 'any' as const });
  link(marchand, contagion, 0, 2);
  link(colporteurs, contagion, 0, 4);
  const epidemie = event('e-epidemie', 'Épidémie', {
    message: 'Une fièvre venue d’ailleurs se répand.',
    every: 4,
    repeat: true,
    cooldown: 6,
    effects: [{ kind: 'people', amount: -2 }],
    notes: 'Banished : après un marchand ou des nomades, le risque de maladie est quarante fois celui d’une ville saine (lecture déduite).',
  });
  link(contagion, epidemie);

  // Hazards that grow with the village.
  const incendie = event('e-incendie', 'Incendie de chaumière', {
    message: 'Une chaumière a pris feu !',
    every: 120,
    per: 'building',
    building: chaumiere,
    repeat: true,
    cooldown: 3,
    effects: [{ kind: 'destroy', building: chaumiere, count: 1 }],
    notes: 'Banished : le feu ne part que des maisons et des ateliers, puis se propage aux voisins ; loin d’une rivière, un puits fournit l’eau pour l’éteindre.',
  });
  link(chaumiere, incendie, 4);
  const sansPuits = add({ ...base('non-puits', ''), kind: 'not' as const });
  link(puits, sansPuits);
  const grandIncendie = event('e-grand-incendie', 'Le feu gagne le hameau', {
    message: 'Faute d’eau à portée, le feu saute de toit en toit.',
    repeat: true,
    cooldown: 10,
    effects: [{ kind: 'destroy', building: chaumiere, count: 2 }],
  });
  link(incendie, grandIncendie, 0, 1);
  link(sansPuits, grandIncendie);

  event('e-rouille', 'Rouille du blé', {
    message: 'La rouille gagne les champs de blé.',
    every: 60,
    per: 'building',
    building: champ,
    repeat: true,
    cooldown: 5,
    effects: [modifier('Récolte des champs', -50, 3)],
    notes: 'Banished : l’infestation saute aux parcelles voisines de même culture ; changer de culture en réduit le retour.',
  });
  link(champ, 'e-rouille', 6);

  event('e-eboulement', 'Éboulement à la carrière', {
    message: 'Un bloc s’est détaché : un carrier y a laissé la vie.',
    every: 20,
    per: 'building',
    building: carriere,
    repeat: true,
    cooldown: 2,
    effects: [{ kind: 'people', amount: -1 }],
    notes: 'Banished : carrier, le métier le plus mortel (1 sur 30 par an, lecture déduite). Piste : un risque qui monte à mesure que la carrière s’enfonce.',
  });
  link(carriere, 'e-eboulement');

  const jour12 = threshold('s-jour12', 'day', 12);
  event('e-hiver', 'Hiver rigoureux', {
    message: 'Le gel prend les champs, le bois de chauffe file.',
    every: 15,
    repeat: true,
    cooldown: 8,
    effects: [{ kind: 'stock', resource: bois, amount: -30 }, modifier('Pousse des champs', -50, 2)],
  });
  link(jour12, 'e-hiver');

  // Bourg
  const percheron = tech('t-percheron', 'Élevage du percheron', 'bourg', 6, cost([nourriture, 80]), [], 'Le cheval de trait du Perche.');
  link(marchand, percheron);
  link(ferme, percheron);
  const haras = building('b-haras', 'Haras', 'bourg', cost([bois, 80], [pierre, 40]), { effects: [modifier('Vitesse de transport', 40)] });
  d.nodes.find((n) => n.id === haras)!.notes = 'Banished : sur les grandes cartes, des ouvriers mouraient de faim sur le chemin du retour. Le trait raccourcit les trajets.';
  link(percheron, haras);

  const pop40 = threshold('s-pop40', 'population', 40);
  event('e-foire', 'Foire aux percherons', {
    message: 'La foire attire éleveurs et acheteurs de tout le Perche.',
    every: 10,
    repeat: true,
    cooldown: 8,
    effects: [{ kind: 'people', amount: 4 }, { kind: 'stock', resource: nourriture, amount: 50 }],
  });
  link(haras, 'e-foire');
  link(cidre, 'e-foire', 20);
  link(pop40, 'e-foire');

  const charte = tech('t-charte', 'Charte de bourg', 'bourg', 8, cost([pierre, 150], [outils, 50]));
  link(pop40, charte);
  link(halle, charte);
  link(maisonPierre, charte, 4);
  link(outils, charte);
  event('e-charte', 'Le village devient bourg', {
    message: 'Le seigneur accorde au village sa charte de bourg.',
    effects: [{ kind: 'note', text: 'Nouvel objectif de partie, ou ouverture de l’âge suivant.' }],
  });
  link(charte, 'e-charte');

  return d;
}
