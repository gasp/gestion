import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { format, problems, slug, type Etiquettes } from '../carte/src/etiquettes';

// The map tool's tag file (carte/tools/horsstyle.json): the checks the editor and the dev server
// run before writing it, and the layout they write it in.

const FILE = new URL('../carte/tools/horsstyle.json', import.meta.url);

function empty(): Etiquettes {
  return { note: '', decouper: [], signaler: [], garder: [] };
}

describe('horsstyle.json', () => {
  it('is valid and written back byte for byte', () => {
    const text = readFileSync(FILE, 'utf8');
    const doc = JSON.parse(text) as Etiquettes;
    expect(problems(doc)).toEqual([]);
    expect(format(doc)).toBe(text);
  });
});

describe('format', () => {
  it('puts a cut-out’s keys in the file’s order and each polygon on its own line', () => {
    const doc = empty();
    doc.decouper.push({ polygones: [[[1, 2], [3, 4], [5, 6]]], boites: [[0, 0, 4, 4]], note: 'n', nom: 'a' } as never);
    expect(format(doc)).toBe(
      '{\n "note": "",\n "decouper": [\n' +
        '  {"nom": "a", "note": "n", "boites": [[0, 0, 4, 4]], "polygones": [\n   [[1, 2], [3, 4], [5, 6]]]}\n ],\n' +
        ' "signaler": [],\n "garder": []\n}\n',
    );
  });

  it('keeps non-ASCII text as it is', () => {
    const doc = empty();
    doc.signaler.push({ point: [1, 2], note: 'une bannière « REJOINS NOUS ! »' });
    expect(format(doc)).toContain('{"point": [1, 2], "note": "une bannière « REJOINS NOUS ! »"}');
  });
});

describe('problems', () => {
  it('refuses a cut-out without a shape, a taken name or an upside-down box', () => {
    const doc = empty();
    doc.decouper.push({ nom: 'a', note: 'x' }, { nom: 'b', note: 'x', boites: [[5, 0, 2, 3]] }, { nom: 'a', note: 'x', boites: [[0, 0, 1, 1]] });
    expect(problems(doc)).toEqual([
      'decouper[0] : ni boîte ni polygone',
      'decouper[1] : chaque boîte est [x0, y0, x1, y1] avec x0 < x1 et y0 < y1',
      'decouper[2] : le nom « a » est déjà pris',
    ]);
  });

  it('wants a reason for what is off-style, not for what is kept', () => {
    const doc = empty();
    doc.signaler.push({ point: [1, 2], note: '  ' });
    doc.garder.push({ point: [1, 2], note: '' });
    expect(problems(doc)).toEqual(["signaler[0] : il faut dire pourquoi c'est hors style"]);
  });

  it('refuses names the asset ids could not carry, and points off the pixel grid', () => {
    const doc = empty();
    doc.decouper.push({ nom: 'Tour Eiffel', note: 'x', polygones: [[[0, 0], [1, 0], [0, 1]]] });
    doc.garder.push({ point: [1.5, 2] as [number, number], note: '' });
    expect(problems(doc)).toHaveLength(2);
  });
});

describe('slug', () => {
  it('makes a cut-out name from a note', () => {
    expect(slug('La tour Eiffel, autre échelle !')).toBe('la-tour-eiffel-autre-echelle');
  });
});
