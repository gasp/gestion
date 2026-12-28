/**
 * `tools/horsstyle.json`, the hand-made tags that `tools/decompose.py` reads: what belongs to the map's
 * design and what does not. Shared by the editor in the viewer and the dev server that writes the file.
 */

/** [x0, y0, x1, y1] in map pixels, the end excluded. */
export type Boite = [number, number, number, number];
/** Vertices [x, y] in map pixels. */
export type Polygone = [number, number][];

/** An off-style drawing that touches the landscape, cut out as one flagged asset. */
export interface Decoupe {
  nom: string;
  note: string;
  /** Painted over the wall: the cut-out may take the wall's pixels. */
  surLeRempart?: boolean;
  /** Only these palette indices are taken (a plane over a wood). */
  couleurs?: number[];
  boites?: Boite[];
  polygones?: Polygone[];
}

/** A map pixel: the asset that paints it gets the tag. */
export interface PointEtiquete {
  point: [number, number];
  note: string;
}

export interface Etiquettes {
  note: string;
  decouper: Decoupe[];
  /** Off the design: the asset under the point is flagged, `note` saying why. */
  signaler: PointEtiquete[];
  /** Part of the design: the asset under the point is never flagged. */
  garder: PointEtiquete[];
}

const isInt = (v: unknown, min = 0): v is number => Number.isInteger(v) && (v as number) >= min;
const isPoint = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every((n) => isInt(n));

/** What is wrong with `doc`, empty when it is a valid tag file. */
export function problems(doc: unknown): string[] {
  const out: string[] = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return ['le fichier doit être un objet'];
  const d = doc as Record<string, unknown>;
  if (typeof d.note !== 'string') out.push('« note » doit être un texte');
  for (const key of ['decouper', 'signaler', 'garder']) if (!Array.isArray(d[key])) out.push(`« ${key} » doit être une liste`);
  if (out.length) return out;

  const names = new Set<string>();
  (d.decouper as unknown[]).forEach((raw, i) => {
    const at = `decouper[${i}]`;
    if (!raw || typeof raw !== 'object') return void out.push(`${at} doit être un objet`);
    const e = raw as Record<string, unknown>;
    if (typeof e.nom !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(e.nom)) out.push(`${at} : « nom » en minuscules et tirets (${String(e.nom)})`);
    else if (names.has(e.nom)) out.push(`${at} : le nom « ${e.nom} » est déjà pris`);
    else names.add(e.nom);
    if (typeof e.note !== 'string' || !e.note.trim()) out.push(`${at} : « note » manquante`);
    if (e.surLeRempart !== undefined && typeof e.surLeRempart !== 'boolean') out.push(`${at} : « surLeRempart » vrai ou faux`);
    if (e.couleurs !== undefined && !(Array.isArray(e.couleurs) && e.couleurs.every((c) => isInt(c, 1) && c < 64)))
      out.push(`${at} : « couleurs » liste d'indices 1 à 63`);
    const boites = e.boites ?? [];
    const polygones = e.polygones ?? [];
    if (!Array.isArray(boites) || !boites.every((b) => Array.isArray(b) && b.length === 4 && b.every((n) => isInt(n)) && b[0] < b[2] && b[1] < b[3]))
      out.push(`${at} : chaque boîte est [x0, y0, x1, y1] avec x0 < x1 et y0 < y1`);
    if (!Array.isArray(polygones) || !polygones.every((p) => Array.isArray(p) && p.length >= 3 && p.every(isPoint)))
      out.push(`${at} : chaque polygone a au moins trois sommets [x, y]`);
    if (Array.isArray(boites) && Array.isArray(polygones) && !boites.length && !polygones.length) out.push(`${at} : ni boîte ni polygone`);
  });
  for (const key of ['signaler', 'garder']) {
    (d[key] as unknown[]).forEach((raw, i) => {
      const e = raw as Record<string, unknown> | null;
      if (!e || !isPoint(e.point)) out.push(`${key}[${i}] : « point » doit être [x, y]`);
      else if (typeof e.note !== 'string') out.push(`${key}[${i}] : « note » doit être un texte`);
      // The note of an off-style point is the reason the viewer shows; empty, it would read as no flag.
      else if (key === 'signaler' && !e.note.trim()) out.push(`${key}[${i}] : il faut dire pourquoi c'est hors style`);
    });
  }
  return out;
}

/** JSON on one line, spaced like Python's json.dumps. */
function inline(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inline).join(', ')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)}: ${inline(v)}`).join(', ')}}`;
  return JSON.stringify(value);
}

/** Key order in the file; keys it does not know follow, as they come. */
const ORDER = ['nom', 'point', 'note', 'surLeRempart', 'couleurs', 'boites', 'polygones'];
const rank = (key: string) => (ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length);

/** One list entry per line, a cut-out's polygons each on a line of their own. */
function entry(value: unknown): string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return `  ${inline(value)}`;
  const fields = Object.entries(value).sort(([a], [b]) => rank(a) - rank(b));
  const parts = fields.map(([k, v]) =>
    k === 'polygones' && Array.isArray(v) && v.length
      ? `"polygones": [\n${v.map((p) => `   ${inline(p)}`).join(',\n')}]`
      : `${JSON.stringify(k)}: ${inline(v)}`,
  );
  return `  {${parts.join(', ')}}`;
}

/** The file's text, laid out as it is kept in the repository so that diffs stay readable. */
export function format(doc: Etiquettes): string {
  const fields = Object.entries(doc).map(([k, v]) => {
    if (!Array.isArray(v)) return ` ${JSON.stringify(k)}: ${inline(v)}`;
    if (!v.length) return ` ${JSON.stringify(k)}: []`;
    return ` ${JSON.stringify(k)}: [\n${v.map(entry).join(',\n')}\n ]`;
  });
  return `{\n${fields.join(',\n')}\n}\n`;
}

/** A name for a cut-out: lower case ASCII words joined by dashes. */
export function slug(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
