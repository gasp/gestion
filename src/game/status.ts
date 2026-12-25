import { BUILDINGS, buildingRect } from './defs';
import { fieldHasFarm, fieldsInRange, forestsInRange, workersOf, type Game } from './game';
import type { Building } from './types';

export interface Issue {
  text: string;
  /** Worth a warning sign on the map: the building is useless until the player acts. */
  urgent: boolean;
}

/** What is wrong with a building, in the player's words; null when all is well. */
export function buildingIssue(game: Game, b: Building): Issue | null {
  const state = game.state;
  if (!b.built) {
    if (game.grid.ring(buildingRect(b)).length === 0) return { text: 'Chantier inaccessible : dégagez un passage.', urgent: true };
    return null;
  }
  if (b.kind === 'scierie') {
    const forests = forestsInRange(state, b);
    if (forests.length === 0) return { text: 'Aucune forêt à portée.', urgent: true };
    if (!forests.some((f) => f.wood > 0 && !f.resting)) return { text: 'Les forêts alentour repoussent : les bûcherons attendent.', urgent: false };
  } else if (b.kind === 'ferme') {
    if (fieldsInRange(state, b).length === 0) return { text: 'Aucun champ à portée.', urgent: true };
  } else if (b.kind === 'champ') {
    if (!fieldHasFarm(state, b)) return { text: 'Aucune ferme à portée pour le moissonner.', urgent: true };
  }
  if (BUILDINGS[b.kind].slots > 0 && b.slots > 0 && workersOf(state, b.id) === 0) return { text: 'Personne n’y travaille : il manque des bras.', urgent: false };
  return null;
}
