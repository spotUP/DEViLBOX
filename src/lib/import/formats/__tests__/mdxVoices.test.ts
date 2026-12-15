/** MDX instruments carry the song's FM voices from the voice block (what MDXmini plays), one per voice @n selects. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseMDXFile } from '../MDXParser';

const file = readFileSync(resolve(__dirname, '../../../../../public/data/songs/mdx/1943kaia.mdx'));
const song = parseMDXFile(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));

describe('MDX voices -> instruments', () => {
  it('instruments get distinct patches from the voice block, not an empty template', () => {
    const fm = song.instruments.filter((i) => i.name.startsWith('Voice '));
    expect(fm.length).toBeGreaterThan(1);
    const patches = new Set(fm.map((i) => JSON.stringify([i.furnace?.algorithm, i.furnace?.feedback, i.furnace?.operators.map((o) => [o.tl, o.ar, o.mult])])));
    expect(patches.size).toBeGreaterThan(1);
    // An all-TL-127 voice is silent: every FM instrument has at least one audible operator.
    for (const i of fm) expect(Math.min(...(i.furnace?.operators.map((o) => o.tl) ?? [127]))).toBeLessThan(127);
  });

  it('cell instrument numbers point at the instrument built for that voice', () => {
    const ids = new Set(song.instruments.map((i) => i.id));
    for (const p of song.patterns) for (const c of p.channels) for (const r of c.rows) {
      if (r.note > 0 && r.note < 97) expect(ids.has(r.instrument)).toBe(true);
    }
  });
});
