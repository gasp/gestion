import { BUILDINGS } from './defs';
import { countBuilt, population } from './game';
import type { GameState } from './types';

export interface Objective {
  title: string;
  hint: string;
  /** Short progress readout, e.g. "7 / 10". */
  progress: string;
  done: boolean;
}

/** The road from five settlers to a village with its church; also the game's only tutorial. */
export function objectives(state: GameState): Objective[] {
  const people = population(state);
  const sawmills = countBuilt(state, 'scierie');
  const farms = countBuilt(state, 'ferme');
  const fields = countBuilt(state, 'champ');
  const churchPop = BUILDINGS.eglise.minPop;
  const townPop = BUILDINGS.maison.minPop;
  const list: Objective[] = [
    {
      title: 'Bâtir une scierie',
      hint: 'Elle est gratuite. Posez-la près d’une forêt : ses bûcherons rapportent le bois.',
      progress: `${Math.min(sawmills, 1)} / 1`,
      done: sawmills >= 1,
    },
    {
      title: 'Nourrir le village',
      hint: 'Bâtissez une ferme, puis des champs de blé à sa portée.',
      progress: `${Math.min(farms, 1) + Math.min(fields, 1)} / 2`,
      done: farms >= 1 && fields >= 1,
    },
    {
      title: `Atteindre ${townPop} habitants`,
      hint: 'Chaque chaumière loge trois habitants ; ils arrivent tant que les greniers sont pleins.',
      progress: `${Math.min(people, townPop)} / ${townPop}`,
      done: people >= townPop,
    },
    {
      title: `Atteindre ${churchPop} habitants`,
      hint: 'Plus de bouches à nourrir : ajoutez des champs avant d’ajouter des maisons.',
      progress: `${Math.min(people, churchPop)} / ${churchPop}`,
      done: people >= churchPop,
    },
    {
      title: 'Bâtir l’église',
      hint: `Il faut ${BUILDINGS.eglise.cost} bois : une forêt coupée repousse lentement, ouvrez des scieries près d’autres bois.`,
      progress: state.status === 'won' ? '1 / 1' : '0 / 1',
      done: state.status === 'won',
    },
  ];
  // A milestone reached stays behind: demolishing the sawmill does not send the player back to step one.
  for (let i = list.length - 2; i >= 0; i--) list[i]!.done ||= list[i + 1]!.done;
  return list;
}

/** Whole days elapsed, one day being a minute of game time. */
export const DAY_SECONDS = 60;

export function dayOf(time: number): number {
  return Math.floor(time / DAY_SECONDS) + 1;
}
