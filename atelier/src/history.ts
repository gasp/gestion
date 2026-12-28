/**
 * Undo by snapshots: before a change, the document as it was is pushed. Changes that share a key and
 * follow each other closely (typing a name, dragging a node) make a single step.
 */
export class History {
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private lastKey = '';
  private lastTime = 0;

  constructor(private readonly limit = 200) {}

  /** Call with the document as it is, right before changing it. */
  record(current: string, key = ''): void {
    const now = performance.now();
    const merge = key !== '' && key === this.lastKey && now - this.lastTime < 1200;
    this.lastKey = key;
    this.lastTime = now;
    if (merge) return;
    this.undoStack.push(current);
    if (this.undoStack.length > this.limit) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Ends a merge window, so the next change starts a new step even with the same key. */
  seal(): void {
    this.lastKey = '';
  }

  undo(current: string): string | null {
    const prev = this.undoStack.pop();
    if (prev === undefined) return null;
    this.redoStack.push(current);
    this.seal();
    return prev;
  }

  redo(current: string): string | null {
    const next = this.redoStack.pop();
    if (next === undefined) return null;
    this.undoStack.push(current);
    this.seal();
    return next;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.seal();
  }
}
