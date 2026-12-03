/**
 * A Furnace note-map drum kit joins the module sample list after the samples already there, and its
 * initSample and note map are rewritten from kit-local index to module index (-1 stays -1).
 */
import { describe, it, expect } from 'vitest';
import { placeUserSampleKit, type PlacedSample } from '../opnbVoices';
import { FURNACE_NOTE_COUNT } from '@/lib/furnace/noteMap';
import type { FurnaceAmigaConfig } from '@typedefs/instrument';

const existing = (name: string): PlacedSample =>
  ({ data: new Int16Array([1, 2]), rate: 8000, depth: 16, loopStart: -1, loopEnd: -1, loopMode: 0, name });

describe('placeUserSampleKit', () => {
  it('places 3 kit samples after 2 module samples and points the note map at module indices', () => {
    const kit = [0, 1, 2].map((i) => ({ name: `s${i}`, data: new Int16Array([i + 10, i + 20]), rate: 18519 }));
    // Kit keys MIDI 36..38 = note-map index 84..86, kit-local samples 0..2.
    const noteMap = Array.from({ length: FURNACE_NOTE_COUNT }, (_, n) =>
      n >= 84 && n < 87 ? { freq: 108, map: n - 84 } : { freq: n, map: -1 });
    const amiga: FurnaceAmigaConfig = { initSample: 0, useNoteMap: true, useSample: true, useWave: false, waveLen: 32, noteMap };

    const r = placeUserSampleKit([existing('a'), existing('b')], kit, amiga);

    expect(r.list.map((s) => s.name)).toEqual(['a', 'b', 's0', 's1', 's2']);
    expect(r.list[3].data).toBe(kit[1].data);
    expect(r.amiga.initSample).toBe(2);
    expect(r.amiga.useNoteMap).toBe(true);
    expect(r.amiga.noteMap.slice(84, 87)).toEqual([{ freq: 108, map: 2 }, { freq: 108, map: 3 }, { freq: 108, map: 4 }]);
    expect(r.amiga.noteMap[83]).toEqual({ freq: 83, map: -1 });
    expect(r.amiga.noteMap.filter((e) => 'map' in e && e.map >= 0)).toHaveLength(3);
    // The caller's amiga block is not changed.
    expect(amiga.noteMap[84]).toEqual({ freq: 108, map: 0 });
  });

  it('places a kit sample already in the list once (same PCM buffer)', () => {
    const shared = existing('a');
    const kit = [{ name: 'a', data: shared.data as Int16Array, rate: 8000 }];
    const amiga: FurnaceAmigaConfig = { initSample: 0, useNoteMap: true, useSample: true, useWave: false, waveLen: 32, noteMap: [{ freq: 108, map: 0 }] };
    const r = placeUserSampleKit([existing('x'), shared], kit, amiga);
    expect(r.list).toHaveLength(2);
    expect(r.amiga.initSample).toBe(1);
    expect(r.amiga.noteMap[0]).toEqual({ freq: 108, map: 1 });
  });
});
