/**
 * New Song templates must not carry song titles, author names or messages copied from other people's songs
 * (TEMPLATE-BORROWED-NAMES, 2026-12-16). The raw-byte check covers every template; the parse checks prove the
 * stripped files still go through their real importer.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseAs } from '@/lib/export/__tests__/exporterHarness.shared';
import { parseBeRoTrackerFile } from '../BeRoTrackerParser';
import { parseT0astFile } from '../T0astParser';
import { parseFurnaceSong } from '../FurnaceSongParser';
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

  // TEMPLATE-IMPORT-CHECK: the blanked file must import with the same instrument, pattern and order
  // shape as the file before cfeb4f3fff (read from git; skipped when that history is not present).
  const BLANKED_FROM = 'cfeb4f3fff';
  const before = (f: string): Uint8Array | null => {
    try { return new Uint8Array(execFileSync('git', ['show', `${BLANKED_FROM}^:public/templates/${f}`], { maxBuffer: 1 << 24 })); } catch { return null; }
  };
  const shape = (s: { instruments: unknown[]; patterns: unknown[]; songPositions: unknown[]; numChannels: number }) =>
    ({ ins: s.instruments.length, pats: s.patterns.length, order: s.songPositions.length, ch: s.numChannels });
  const root = process.cwd();
  const wasm = (dir: string, mod: string) => async () =>
    (await import(/* @vite-ignore */ join(root, 'public', dir, `${mod}.js`))).default({ locateFile: (f: string) => join(root, 'public', dir, f) });
  const importers: Record<string, (b: Uint8Array, n: string) => Promise<ReturnType<typeof shape>>> = {
    'berotracker.brt': async (b, n) => shape((await parseBeRoTrackerFile(b, n, wasm('berotracker', 'BeRoTrackerEdit')))!),
    't0ast.t0ast': async (b, n) => shape((await parseT0astFile(b, n, wasm('t0ast', 'T0astEdit')))!),
    'digiBoosterPro.dbm': async (b, n) => shape(await parseAs(n, b)),
    'sonicArranger.sa': async (b, n) => shape(await parseAs(n, b)),
    'unic.unic': async (b, n) => shape(await parseAs(n, b)),
    'kris.kris': async (b, n) => shape(await parseAs(n, b)),
    'digitalMugician.dmu': async (b, n) => shape(await parseAs(n, b)),
    'furnace.fur': async (b) => {
      const m = await parseFurnaceSong(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
      return { ins: m.instruments.length, pats: m.patterns.size, order: m.subsongs[0].ordersLen, ch: m.chans } as ReturnType<typeof shape>;
    },
  };
  for (const [file, run] of Object.entries(importers)) {
    it(`${file} still imports with its pre-blanking shape`, async () => {
      const old = before(file);
      const now = await run(load(file), file);
      // BeRoTracker and T0AST import no instrument list (the engine owns them), so ins is compared, not required.
      expect(now.pats).toBeGreaterThan(0);
      if (old) expect(now).toEqual(await run(old, file));
    }, 60000);
  }
});
