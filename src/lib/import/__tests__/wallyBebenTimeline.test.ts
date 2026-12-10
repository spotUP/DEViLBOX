/**
 * GRID-TIMELINE-WALLY-BEBEN: every Wally Beben grid note stands on the row of the replayer step it is read on.
 *
 * Oracle: third-party/nuade/players/wallybeben/wb_replay.c run natively on wicked.wb subsong 1 (log hook before
 * start_note). Its tick line: start_song (l.1141-1165) is tick 1, the first events are read on tick 2; output()
 * (l.1112) reloads tempo_ctr = tempo, so voice_tick (l.1014-1056) reads events every tempo + 1 = 4 ticks; an event
 * lasts duration + 1 steps (timer-- then read when negative, l.1036-1046); read_event (l.622-737) and load_pattern
 * (l.392-425) give the byte grammar; list_end (l.376-388) ends the song once all four voices met their list end, on
 * tick 7170. So tick = 2 + 4 * step and one grid row = one step (event gaps are 4 and 8 ticks).
 * The C run read 1478 events before tick 7170: voice 0 896, voice 1 246, voice 2 230, voice 3 106. The hash below is
 * sha1 over "voice,step,noteFileOffset;" of all of them, sorted by voice then step.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { parseWallyBebenFile } from '@lib/import/formats/WallyBebenParser';

const raw = readFileSync(join(process.cwd(), 'public/data/songs/wally-beben/wicked.wb'));

describe('Wally Beben grid rows are replayer steps (wicked.wb subsong 1)', () => {
  const song = parseWallyBebenFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'wicked.wb');
  const lay = song.uadePatternLayout!;
  const notes: [number, number, number][] = [];
  for (let c = 0; c < 4; c++) for (let p = 0; p < song.patterns.length; p++) for (let r = 0; r < song.patterns[p].length; r++) {
    const off = lay.getCellFileOffset!(p, r, c);
    if (off >= 0) notes.push([c, p * 64 + r, off]);
  }

  it('has one row per step up to the song end, at the replayer speed', () => {
    expect(song.patterns.reduce((n, p) => n + p.length, 0)).toBe((7170 - 2) / 4);
    expect(song.initialSpeed).toBe(4);
  });

  it('puts each voice note on the row of the C replayer tick', () => {
    expect([0, 1, 2, 3].map((v) => notes.filter((n) => n[0] === v).length)).toEqual([896, 246, 230, 106]);
    const tick = (v: number, off: number) => notes.filter((n) => n[0] === v && n[2] === off).map((n) => 2 + 4 * n[1]);
    expect(tick(1, 4907)[0]).toBe(2);
    expect(tick(1, 4699)[0]).toBe(14);
    expect(tick(3, 5885).at(-1)).toBe(7106);
    const sig = createHash('sha1').update(notes.map((n) => n.join(',') + ';').join('')).digest('hex').slice(0, 16);
    expect(sig).toBe('fb3e99093ff6a9cb');
  });
});
