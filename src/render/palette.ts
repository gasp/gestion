/** Colours picked from the sprites themselves, so everything the code draws belongs to the same art. */
export const PALETTE = {
  grass: '#84c573',
  grassMid: '#5a944a',
  grassDark: '#4a6b3a',
  sand: '#e8d45f',
  sandDark: '#c5ad31',
  cream: '#fffabc',
  soil: '#dba463',
  soilDark: '#95682a',
  bark: '#684634',
  wheat: '#f9dd3b',
  orange: '#f6aa09',
  skin: '#fa8072',
  blue: '#28509e',
  red: '#ed1c24',
  white: '#ffffff',
  stone: '#d2d2d2',
  ink: '#3c3c3c',
} as const;

export function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
