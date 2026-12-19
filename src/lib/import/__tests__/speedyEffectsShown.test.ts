/**
 * Speedy System and Speedy A1 System: no cell of a demo song is drawn as '?' or with another format's letter.
 * Owner report: pauker_rap_2.ss showed '?FF' in the effect columns. Those were the player's end and skip bytes
 * (FF FF FF, 00 FF FF), which do nothing on the voice that holds them (speedysystem.c run_cell).
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerCell } from '@/types';
import { decodeSpeedySystemCell, encodeSpeedySystemCell } from '@/engine/uade/encoders/SpeedySystemEncoder';
import { xmEffectToString } from '@/lib/xmConversions';
import { SS_FX } from '../formats/commandStreamEffectGlyphs';

const ROOT = join(process.cwd(), 'public/data/songs');
const SONGS = ['speedy-system', 'speedy-a1-system'].flatMap((dir) =>
  readdirSync(join(ROOT, dir)).filter((f) => !f.startsWith('.') && f !== 'SnareDrum.ss').map((f) => [dir, f] as const));

const load = async (dir: string, name: string) => {
  const { parseModuleToSong } = await import('../parseModuleToSong');
  return parseModuleToSong(new File([new Uint8Array(readFileSync(join(ROOT, dir, name)))], name));
};
const columns = (c: TrackerCell) => [[c.effTyp, c.eff], [c.effTyp2, c.eff2]].map(([t, e]) => [t ?? 0, e ?? 0] as const);
const text = (c: TrackerCell) => columns(c).map(([t, e]) => xmEffectToString(t, e)).join(' ');
/** The standard slides and the format's own letters: every other id belongs to another format. */
const OWN = new Set<number>([1, 2, ...Object.values(SS_FX)]);

describe('Speedy effect columns', () => {
  it.each(SONGS)('%s/%s draws only known effects', async (dir, name) => {
    const song = await load(dir, name);
    const wrong = new Set<string>();
    let notes = 0;
    for (const p of song.patterns) for (const c of p.channels) for (const r of c.rows) {
      if (r.note) notes++;
      for (const [typ, eff] of columns(r)) {
        if (!typ && !eff) continue;
        const token = xmEffectToString(typ, eff);
        if (!OWN.has(typ) || token.startsWith('?')) wrong.add(`${typ.toString(16)} ${token}`);
      }
    }
    expect(notes).toBeGreaterThan(0);
    expect([...wrong]).toEqual([]);
  }, 120_000); // the first song pays for loading the whole import module

  it('shows the end cells of pauker_rap_2.ss empty and the delays of a note as D', async () => {
    const song = await load('speedy-system', 'pauker_rap_2.ss');
    expect(text(song.patterns[0].channels[1].rows[0])).toBe('... ...');
    expect(text(song.patterns[8].channels[0].rows[1])).toBe('... ...');
    expect(text(song.patterns[2].channels[1].rows[12])).toBe('D0C ...');
  });

  it('keeps the bytes of every cell', () => {
    for (let first = 0; first < 256; first++) for (const second of [0, 1, 0x50, 0xff]) for (const third of [0, 2, 0x30, 0x31, 0xff]) {
      expect(Array.from(encodeSpeedySystemCell(decodeSpeedySystemCell([first, second, third])))).toEqual([first, second, third]);
    }
  });

  it('shows and takes a 16-bit slide amount, and a typed 2xx or 1xx is a slide', () => {
    expect(text(decodeSpeedySystemCell([0x50, 0x01, 0x23]))).toBe('223 H01');
    expect(text(decodeSpeedySystemCell([0x51, 0x00, 0x04]))).toBe('104 ...');
    expect(text(decodeSpeedySystemCell([0x52, 0, 0]))).toBe('E52 ...');
    const empty = decodeSpeedySystemCell([0xff, 0xff, 0xff]);
    expect(Array.from(encodeSpeedySystemCell({ ...empty, effTyp: 2, eff: 8 }))).toEqual([0x50, 0, 8]);
    expect(Array.from(encodeSpeedySystemCell({ ...empty, effTyp: 1, eff: 8 }))).toEqual([0x51, 0, 8]);
  });
});
