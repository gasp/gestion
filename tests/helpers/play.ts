import { botTurn } from '../../src/game/bot';
import { TICK } from '../../src/game/constants';
import { housing, population, type Game } from '../../src/game/game';
import { step } from '../../src/game/sim';

export interface Snapshot {
  time: number;
  people: number;
  beds: number;
  wood: number;
  food: number;
  buildings: number;
}

/** Plays `seconds` of game time with the bot at the controls; stops early when the game is decided. */
export function playWithBot(game: Game, seconds: number, onMinute?: (s: Snapshot) => void): void {
  const ticks = Math.round(seconds / TICK);
  const perSecond = Math.round(1 / TICK);
  for (let i = 0; i < ticks && game.state.status === 'playing'; i++) {
    if (i % perSecond === 0) botTurn(game);
    step(game);
    if (onMinute && i % (perSecond * 60) === 0) onMinute(snapshot(game));
  }
}

export function snapshot(game: Game): Snapshot {
  const s = game.state;
  return {
    time: Math.round(s.time),
    people: population(s),
    beds: housing(s),
    wood: s.stock.wood,
    food: s.stock.food,
    buildings: s.buildings.length,
  };
}
