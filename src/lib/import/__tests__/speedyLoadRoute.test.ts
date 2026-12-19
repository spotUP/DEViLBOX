/**
 * The app's load entry point (parseModuleToSong) hands Speedy System (.ss) and Speedy A1 System (.sas) songs to their
 * own parsers, and the cells shown are the ones speedyTickExactNuade.test.ts proves against the replayers.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseModuleToSong } from '@lib/import/parseModuleToSong';
import { detectFormatFromContent } from '@lib/import/FormatRegistry';
import { parseSpeedySystemFile } from '@lib/import/formats/SpeedySystemParser';
import { parseSpeedyA1File } from '@lib/import/formats/SpeedyA1SystemParser';

const CASES: [string, string, (b: ArrayBuffer, n: string) => TrackerSong | Promise<TrackerSong>][] = [
  ['speedy-system/pauker_rap_2.ss', 'speedySystem', parseSpeedySystemFile],
  ['speedy-system/pauker rap 2.ss', 'speedySystem', parseSpeedySystemFile],
  ['speedy-a1-system/digital voyage.sas', 'sonicArrangerSas', parseSpeedyA1File],
];
const cells = (song: TrackerSong) => song.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument])));

describe('Speedy load path', () => {
  it.each(CASES)('%s', async (rel, key, parse) => {
    const name = basename(rel);
    const raw = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/songs', rel)));
    expect(detectFormatFromContent(name, raw)?.key).toBe(key);
    const song = await parseModuleToSong(new File([raw], name));
    expect(song.gridUnmatchedReason).toBeUndefined();
    expect(song.uadeVariableLayout?.formatId).toBe(key);
    expect(cells(song)).toEqual(cells(await parse(raw.slice().buffer, name)));
  });

  it('a .sas that fails the Speedy A1 check stays Sonic Arranger', () => {
    expect(detectFormatFromContent('x.sas', new Uint8Array(0x2000))?.key).toBe('sonicArranger');
  });

  it('a Speedy A1 song with an effect the grid cannot show says so', () => {
    const raw = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/songs/speedy-a1-system/digital voyage.sas')));
    const start = (raw[6] << 8) | raw[7];
    const first = (raw[0x10 + start * 8] << 8) | raw[0x11 + start * 8];
    raw[0x1010 + first * 0x30] = 0x52; // effect 0x52 sets the attack volume
    expect(parseSpeedyA1File(raw.buffer, 'x.sas').gridUnmatchedReason).toMatch(/effects the grid cannot show/);
  });
});
