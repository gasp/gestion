// Buildings and decor of the game, offered as thumbnails for building nodes. Animation frames other
// than the first are left out of the list.
const urls = import.meta.glob<string>(
  [
    '../../assets/sprites/{building,church,house,marche,universite,scierie}/*.png',
    '../../assets/sprites/elementdecord/{bloquant,nonbloquant}/*.png',
  ],
  { eager: true, query: '?url', import: 'default' },
);

const PREFIX = '../../assets/sprites/';

export const SPRITES = new Map<string, string>(
  Object.entries(urls)
    .map(([path, url]) => [path.slice(PREFIX.length, -'.png'.length), url] as const)
    .filter(([key]) => !/-(?:[1-9]\d*)$/.test(key))
    .sort(([a], [b]) => a.localeCompare(b, 'fr')),
);

export function spriteUrl(key: string): string | undefined {
  return key ? SPRITES.get(key) : undefined;
}
