import type { Issue, Pacing, Trial, TrialResult } from './analysis';
import type { Design, NodeKind } from './model';

export interface Analysis {
  issues: Issue[];
  byNode: Map<string, Issue[]>;
  steps: Map<string, number>;
  pacing: Pacing;
  trial: TrialResult | null;
}

/** What the panels may read and do; main.ts implements it. */
export interface Ctx {
  readonly design: Design;
  readonly mode: 'edit' | 'trial';
  readonly trial: Trial;
  readonly analysis: Analysis;
  readonly selection: { nodes: string[]; edge: string | null };
  readonly showPacing: boolean;
  readonly search: string;
  /** Changes the document; `rebuild` also redraws the inspector (structural changes). */
  mutate(key: string, fn: () => void, rebuild?: boolean): void;
  trialDo(fn: (t: Trial) => void): void;
  select(nodes: string[], edge?: string | null): void;
  reveal(id: string): void;
  addNode(kind: NodeKind, at?: { x: number; y: number }, from?: string | null): void;
  connect(from: string, to: string): void;
  removeSelection(): void;
  duplicateSelection(): void;
  setSearch(text: string): void;
  setShowPacing(on: boolean): void;
  resetTrial(): void;
}
