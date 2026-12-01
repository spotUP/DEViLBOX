/**
 * A wavetable edit (setWavetableData, the message KlysEngine.setWavetableData sends) changes the engine's wavetable
 * entry, and klys_save_song (the exporter's path) writes the edited samples, loop points and loop flags.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, songBuffer } from './workletHarness';
import { klysTransform, type KlysSongData } from '@/engine/klystrack/KlysEngine';

type Worklet = Awaited<ReturnType<typeof startWorklet>>;
interface Msg { type?: string; data?: ArrayBuffer }
// Ocean Loader III has no wavetable entries (max_wt 0); StarChips uses them.
const SONG = 'public/StarChips.kt';

async function loaded(buffer: ArrayBuffer): Promise<{ w: Worklet; data: KlysSongData }> {
  const w = await startWorklet('klystrack', 'Klystrack', klysTransform);
  await w.send({ type: 'loadSong', buffer });
  return { w, data: (w.posted as unknown as Msg[]).find((m) => m.type === 'songData') as unknown as KlysSongData };
}

describe('klystrack wavetable edit', () => {
  it('an edited wavetable entry reads back from the engine and survives save and reload', { timeout: 120000 }, async () => {
    const { w, data } = await loaded(songBuffer(SONG));
    expect(data.wavetables.length).toBeGreaterThan(0);
    const wave = Array.from({ length: 48 }, (_, i) => ((i * 1367) % 65536) - 32768);
    await w.send({ type: 'setWavetableData', idx: 0, data: Int16Array.from(wave).buffer, loopBegin: 4, loopEnd: 40, flags: 1 | 2 });
    (w.posted as unknown as Msg[]).splice(0);
    await w.send({ type: 'serializeSong' });
    const saved = (w.posted as unknown as Msg[]).find((m) => m.type === 'serializeSongResult')!.data!;
    const entry = (await loaded(saved)).data.wavetables[0]!;
    expect(entry.data).toEqual(wave);
    expect({ samples: entry.samples, loopBegin: entry.loopBegin, loopEnd: entry.loopEnd, loopFlags: entry.flags & 3 })
      .toEqual({ samples: 48, loopBegin: 4, loopEnd: 40, loopFlags: 3 });
  });

  it('an empty entry edited on a song without wavetables survives save and reload', { timeout: 120000 }, async () => {
    const { w, data } = await loaded(songBuffer('public/data/songs/klystrack/Ocean Loader III.kt'));
    expect(data.wavetables.length).toBe(0);
    const wave = Array.from({ length: 32 }, (_, i) => ((i * 2053) % 65536) - 32768);
    await w.send({ type: 'setWavetableData', idx: 5, data: Int16Array.from(wave).buffer, loopBegin: 0, loopEnd: 32, flags: 1 });
    (w.posted as unknown as Msg[]).splice(0);
    await w.send({ type: 'serializeSong' });
    const saved = (w.posted as unknown as Msg[]).find((m) => m.type === 'serializeSongResult')!.data!;
    const tables = (await loaded(saved)).data.wavetables;
    expect(tables.length).toBe(6);
    expect(tables[5]!.data).toEqual(wave);
    // A fresh entry gets native klystrack's base note (C-4) so it plays at pitch, not at frequency 0.
    expect({ loopEnd: tables[5]!.loopEnd, loop: tables[5]!.flags & 1, baseNote: tables[5]!.baseNote }).toEqual({ loopEnd: 32, loop: 1, baseNote: 48 << 8 });
    expect(tables[0]!.samples).toBe(0);
  });
});
