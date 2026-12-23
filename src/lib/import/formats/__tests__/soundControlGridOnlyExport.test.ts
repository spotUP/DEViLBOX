/**
 * A Sound Control module written from the grid alone, without the module it came from (SOUNDCONTROL-GRID-ONLY-EXPORT,
 * 2026-12-23): it came back with other rows, another speed and notes missing, and the player refused it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { exportSoundControl } from '@/lib/export/SoundControlExporter';
import { paulaEventStream } from '@/engine/__tests__/gridOracle';
import { parseSoundControlFile } from '../SoundControlParser';

const NAME = 'north sea inferno ongame1.sc';
const bytes = new Uint8Array(readFileSync(`public/data/songs/soundcontrol/${NAME}`));
const gridOnly = (): TrackerSong => { const song = parseSoundControlFile(bytes, 'x.sc')!; delete song.soundControlFileData; return song; };
async function written(song: TrackerSong): Promise<{ data: Uint8Array; back: TrackerSong; warnings: string[] }> {
  const out = await exportSoundControl(song);
  const data = new Uint8Array(await out.data.arrayBuffer());
  return { data, back: parseSoundControlFile(data, 'x.sc')!, warnings: out.warnings };
}
const grid = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((ch) => ch.rows.map((c) => [c.note, c.instrument, c.volume].join(' '))));

describe('Sound Control export from the grid alone', { timeout: 120000 }, () => {
  it('every row, note, instrument and volume comes back at the same speed', async () => {
    const song = gridOnly();
    const { back, warnings } = await written(song);
    expect(warnings).toEqual([]);
    expect([back.initialSpeed, back.initialBPM]).toEqual([song.initialSpeed, song.initialBPM]);
    expect(back.patterns.map((p) => p.length)).toEqual(song.patterns.map((p) => p.length));
    expect(grid(back)).toEqual(grid(song));
    expect(new Set(grid(song).flat(2)).size).toBeGreaterThan(20);
  });

  it('the original player plays it like the original module', async () => {
    const { data } = await written(gridOnly());
    // Periods and volumes per voice in play order: sample addresses move with the tracks' size, and the player's own pace
    // shifts a write by 10 ms.
    const played = async (module: Uint8Array) => (await paulaEventStream(module, NAME, 10)).map((e) => e.split(':').slice(1).join(':')).filter((e) => /^\d:[34]:/.test(e)).sort((a, b) => Number(a[0]) - Number(b[0]));
    const was = await played(bytes);
    const now = await played(data);
    expect(was.length).toBeGreaterThan(20);
    expect(now).toEqual(was);
  });

  it('sample lengths and loops are bytes, and a loop comes back', async () => {
    const song = gridOnly();
    Object.assign(song.instruments[1].sample!, { loop: true, loopStart: 100, loopEnd: 900 });
    const { data, back } = await written(song);
    expect([back.instruments[1].sample!.loopStart, back.instruments[1].sample!.loopEnd]).toEqual([100, 900]);
    const view = new DataView(data.buffer);
    const samples = 64 + view.getUint32(16);
    const claps = samples + view.getUint32(samples + 4);
    expect([16, 18, 20].map((o) => view.getUint16(claps + o))).toEqual([2432, 100, 900]);
  });

  it('a row that is no whole number of steps keeps the tempo and is reported', async () => {
    const song = gridOnly();
    const ms = (s: TrackerSong) => (s.patterns[0].length * s.initialSpeed * 2500) / s.initialBPM;
    song.initialSpeed = 5;
    song.initialBPM = 125;
    const { back, warnings } = await written(song);
    expect(warnings.join()).toContain('nearest step');
    expect(Math.abs(ms(back) - ms(song))).toBeLessThanOrEqual(15);
    const notes = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((ch) => ch.rows.map((c) => c.note).filter((n) => n !== 0)));
    expect(notes(back)).toEqual(notes(song));
  });

  it('a row without a note of its own writes no note, and an empty first voice keeps the position its length', async () => {
    const song = gridOnly();
    const rows = song.patterns[0].channels[0].rows;
    rows.forEach((c, i) => { rows[i] = { ...c, note: 0, instrument: i === 3 ? 2 : 0, volume: 0 }; });
    const { back, warnings } = await written(song);
    expect(back.patterns[0].channels[0].rows.every((c) => c.note === 0)).toBe(true);
    expect(back.patterns[0].length).toBe(song.patterns[0].length);
    expect(warnings.join()).toContain('1 rows');
  });
});
