/**
 * SynTracker: every command of the demo songs is drawn as the letter the module stores.
 * The raw ASCII byte used to be the effTyp, so U and V showed '?' and the other letters another format's glyph.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeSynTrackerCell, encodeSynTrackerCell, parseSynTrackerFile } from '../formats/SynTrackerParser';
import { xmEffectToString } from '@/lib/xmConversions';
import { describeEffectCell } from '@/utils/effectCellDescription';

const DIR = join(process.cwd(), 'public/data/songs/syntracker');
const SONGS = readdirSync(DIR).filter((f) => f.endsWith('.synmod'));
const PATTERN_BASE = 0x0a14;

describe('SynTracker effect column', () => {
  it.each(SONGS)('%s shows the letters of its module', (name) => {
    const raw = new Uint8Array(readFileSync(join(DIR, name)));
    const song = parseSynTrackerFile(raw.slice().buffer as ArrayBuffer, name);
    const wrong = new Set<string>();
    let commands = 0;
    song.patterns.forEach((pattern, pos) => pattern.channels.forEach((channel, ch) => channel.rows.forEach((cell, row) => {
      const off = PATTERN_BASE + raw[0x614 + ch * 128 + pos] * 128 + row * 4;
      if (!raw[off + 2]) return; // command 0: the player ignores it
      commands++;
      const want = String.fromCharCode(raw[off + 2]) + raw[off + 3].toString(16).toUpperCase().padStart(2, '0');
      const shown = xmEffectToString(cell.effTyp ?? 0, cell.eff ?? 0);
      if (shown !== want) wrong.add(`${want} drawn as ${shown}`);
      if (!describeEffectCell(cell.effTyp ?? 0, cell.eff ?? 0)?.meaning.startsWith('SynTracker')) wrong.add(`${want} has no meaning`);
    })));
    expect(commands).toBeGreaterThan(0);
    expect([...wrong]).toEqual([]);
  });

  it('keeps the bytes of every command, and a byte the player ignores stays unknown', () => {
    for (let command = 0; command < 256; command++) for (const param of [0, 0x1f, 0xff]) {
      expect(Array.from(encodeSynTrackerCell(decodeSynTrackerCell(Uint8Array.of(0, 0, command, param))))).toEqual([0, 0, command, param]);
    }
    const unknown = decodeSynTrackerCell(Uint8Array.of(0, 0, 0x43, 0x12));
    expect(xmEffectToString(unknown.effTyp!, unknown.eff!)).toBe('?12');
  });

  it('a tracker effect outside the importer table keeps its grid letter (S is type 28)', () => {
    expect(xmEffectToString(28, 6)).toBe('S06');
  });

  it('a letter typed in the effect column is stored as that letter', () => {
    const typedS = { ...decodeSynTrackerCell(Uint8Array.of(0, 0, 0, 0)), effTyp: 28, eff: 6 };
    expect(Array.from(encodeSynTrackerCell(typedS))).toEqual([0, 0, 'S'.charCodeAt(0), 6]);
  });
});
