/** Every tunable number of the economy, in seconds, tiles and resource units. */
export const BALANCE = {
  startVillagers: 5,
  startWood: 30,
  startFood: 50,

  /** Tiles per second. */
  walkSpeed: 3,
  strollSpeed: 1.2,

  /** Seconds for one villager to eat one unit of food. */
  eatInterval: 30,
  /** Seconds of empty granaries before a villager dies (and between two deaths). */
  starveDelay: 25,

  /** A newcomer settles every `arrivalInterval` seconds while there is a free bed and enough food. */
  arrivalInterval: 15,
  arrivalFoodPerHead: 3,

  chopTime: 5,
  chopLoad: 2,
  maxChoppersPerForest: 2,
  /** Seconds for a forest to regrow one unit of wood. */
  forestRegrowInterval: 14,
  /** A clear-cut forest is left alone until it is back to this share of its wood. */
  forestRestUntil: 0.5,

  fieldGrowTime: 100,
  harvestTime: 6,
  fieldYield: 16,

  /** Share of the population that construction sites may borrow at once. */
  buildersShare: 0.5,
  /** Fraction of the cost handed back when a finished building is demolished. */
  demolishRefund: 0.5,
} as const;
