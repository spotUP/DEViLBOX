/**
 * New Song templates must not carry song titles, author names or messages copied from other people's songs
 * (TEMPLATE-BORROWED-NAMES, 2026-12-16). The raw-byte check covers every template; the parse checks prove the
 * stripped files still go through their real importer.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseComposer667File } from '../Composer667Parser';
import { parseSawteethFile } from '../SawteethParser';
import { parseFuturePlayerFile } from '../FuturePlayerParser';

const BORROWED: Record<string, string[]> = {
  'berotracker.brt': ['Wonderful dream', 'Benjamin'],
  'digiBoosterPro.dbm': ['Invisibility', 'AceMan', 'Jakub'],
  'digitalMugician.dmu': ['BELIEVE'],
  'furnace.fur': ['Eternally Doomed', 'psxdominator', 'Doom', 'Fantasia', 'Toccata'],
  'futurePlayer.fp': ['Hybris', 'Paul van der Valk', 'Don Adan'],
  'kris.kris': ['chuckrock', 'simmonds'],
  'sawteeth.st': ['oklahoma'],
  'sonicArranger.sa': ['baal of manitou', 'almighty', 'semanjah'],
  't0ast.t0ast': ['Popcorn', 'BeRo'],
  'unic.unic': ['african dreams', 'laxity', 'impressed'],
  'composer667.667': ['Brother Mike', 'Fighter'],
  'benDaglish.bd': ['Gajits'],
};

const load = (f: string): Uint8Array => new Uint8Array(readFileSync(`public/templates/${f}`));

describe('New Song templates carry no borrowed names', () => {
  for (const [file, words] of Object.entries(BORROWED)) {
    it(`${file} holds none of ${words.length} borrowed strings`, () => {
      const text = Buffer.from(load(file)).toString('latin1');
      for (const w of words) expect(text.includes(w), `${file} still holds "${w}"`).toBe(false);
    });
  }

  it('composer667 still imports', () => {
    const song = parseComposer667File(load('composer667.667'), 'composer667.667');
    expect(song).not.toBeNull();
    expect(song!.name).toBe('DEViLBOX Template');
  });

  it('sawteeth still imports with the neutral title', () => {
    const song = parseSawteethFile(load('sawteeth.st'), 'sawteeth.st');
    expect(song).not.toBeNull();
    expect(song!.name.trim()).toBe('DEViLBOX Template');
  });

  it('futurePlayer still imports', () => {
    const b = load('futurePlayer.fp');
    const song = parseFuturePlayerFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'futurePlayer.fp');
    expect(song.name).not.toMatch(/Hybris/);
  });
});
