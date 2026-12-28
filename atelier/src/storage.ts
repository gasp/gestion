import { normalize, serialize, type Design } from './model';
import { seedDesign } from './seed';

/**
 * Under `npm run atelier` the tree lives in the repository, in atelier/public/arbre.json, through a
 * small endpoint of the dev server (see vite.config.ts). A built copy has no server to write to: it
 * starts from the arbre.json it was built with and keeps changes in the browser.
 */
export const FILE_LABEL = 'atelier/public/arbre.json';
const ENDPOINT = '/__atelier/arbre';
const LOCAL_KEY = 'atelier.arbre';

export type SaveState = 'saved' | 'pending' | 'saving' | 'error' | 'conflict' | 'blocked';

export interface DiskCopy {
  content: string;
  version: string | null;
}

export class Store {
  readonly mode: 'file' | 'browser' = import.meta.env.DEV ? 'file' : 'browser';
  state: SaveState = 'saved';
  message = '';
  /** The file on disk, when it changed behind our back and we have unsaved changes. */
  conflict: DiskCopy | null = null;
  onChange: () => void = () => {};

  /** Hash of the file as last read or written: the server refuses a write over anything else. */
  private version: string | null = null;
  private timer = 0;
  private latest: Design | null = null;

  async load(): Promise<{ design: Design; fresh: boolean }> {
    if (this.mode === 'browser') return this.loadBrowser();
    const disk = await this.read();
    if (!disk) return { design: seedDesign(), fresh: true };
    this.version = disk.version;
    try {
      return { design: normalize(JSON.parse(disk.content)), fresh: false };
    } catch (err) {
      // Never write over a file we could not read: it may hold work.
      this.set('blocked', `${FILE_LABEL} est illisible (${(err as Error).message}). Corrigez-le, ou écrasez-le avec l’arbre affiché.`);
      return { design: seedDesign(), fresh: true };
    }
  }

  /** Saves a little after the last change. */
  schedule(design: Design, delay = 500): void {
    this.latest = design;
    if (this.state === 'blocked' || this.state === 'conflict') return;
    this.set('pending');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), delay);
  }

  async flush(force = false): Promise<void> {
    clearTimeout(this.timer);
    const design = this.latest;
    if (!design) return;
    if (!force && (this.state === 'blocked' || this.state === 'conflict')) return;
    const content = serialize(design);
    if (this.mode === 'browser') {
      try {
        localStorage.setItem(LOCAL_KEY, content);
        this.set('saved');
      } catch {
        this.set('error', 'Le navigateur refuse d’enregistrer : exportez le fichier pour ne rien perdre.');
      }
      return;
    }
    this.set('saving');
    try {
      const res = await fetch(ENDPOINT, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content, base: force ? (this.conflict?.version ?? this.version) : this.version, force }),
      });
      const body = (await res.json()) as { version: string | null; content?: string };
      if (res.status === 409) {
        this.conflict = { content: body.content ?? '', version: body.version };
        this.set('conflict', `${FILE_LABEL} a changé sur le disque depuis son ouverture.`);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      this.version = body.version;
      this.conflict = null;
      // A change made while the request was in flight still has to go out.
      if (this.latest !== design) this.schedule(this.latest!);
      else this.set('saved');
    } catch (err) {
      this.set('error', `Échec de l’enregistrement (${(err as Error).message}) : nouvel essai à la prochaine modification.`);
    }
  }

  /** The file on disk if it changed since we last read or wrote it. */
  async changedOnDisk(): Promise<DiskCopy | null> {
    if (this.mode === 'browser' || this.state === 'saving') return null;
    const disk = await this.read().catch(() => null);
    if (!disk || disk.version === this.version) return null;
    return disk;
  }

  /** Takes a copy read from disk as the current document. */
  adopt(disk: DiskCopy): Design {
    const design = normalize(JSON.parse(disk.content));
    this.version = disk.version;
    this.conflict = null;
    this.latest = design;
    this.set('saved');
    return design;
  }

  /** Raises a conflict for a change found on disk while edits were waiting to be saved. */
  raiseConflict(disk: DiskCopy): void {
    this.conflict = disk;
    this.set('conflict', `${FILE_LABEL} a changé sur le disque depuis son ouverture.`);
  }

  /** Writes the current document over whatever is on disk. */
  async overwrite(design: Design): Promise<void> {
    this.latest = design;
    if (this.state === 'blocked') this.version = (await this.read().catch(() => null))?.version ?? null;
    this.state = 'pending';
    await this.flush(true);
  }

  get where(): string {
    return this.mode === 'file' ? FILE_LABEL : 'ce navigateur';
  }

  private async read(): Promise<DiskCopy | null> {
    const res = await fetch(ENDPOINT, { cache: 'no-store' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as DiskCopy;
  }

  private async loadBrowser(): Promise<{ design: Design; fresh: boolean }> {
    try {
      const saved = localStorage.getItem(LOCAL_KEY);
      if (saved) return { design: normalize(JSON.parse(saved)), fresh: false };
    } catch {
      // Unreadable or blocked storage: fall back to the shipped tree.
    }
    try {
      const res = await fetch('./arbre.json', { cache: 'no-store' });
      if (res.ok) return { design: normalize(await res.json()), fresh: false };
    } catch {
      // No shipped tree either.
    }
    return { design: seedDesign(), fresh: true };
  }

  private set(state: SaveState, message = ''): void {
    this.state = state;
    this.message = message;
    this.onChange();
  }
}

export function downloadJson(design: Design, name = 'arbre.json'): void {
  const blob = new Blob([serialize(design)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readJsonFile(file: File): Promise<Design> {
  return normalize(JSON.parse(await file.text()));
}
