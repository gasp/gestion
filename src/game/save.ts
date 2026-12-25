import { openGame, type Game } from './game';
import type { SceneryShapes } from './scenery';
import type { GameState } from './types';
import { SAVE_VERSION, generateWorld } from './worldgen';

export function newGame(seed: number, shapes: SceneryShapes): Game {
  return openGame(generateWorld(seed, shapes), shapes);
}

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

/** Reopens a saved game; null when the text is not a save this version understands. */
export function deserialize(text: string, shapes: SceneryShapes): Game | null {
  let state: GameState;
  try {
    state = JSON.parse(text) as GameState;
  } catch {
    return null;
  }
  if (!state || state.version !== SAVE_VERSION || !Array.isArray(state.buildings) || !Array.isArray(state.villagers)) return null;
  return openGame(state, shapes);
}
