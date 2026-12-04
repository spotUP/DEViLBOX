/** Store wiring of createDrumKitFromSlices for a Furnace PCM voice: one new Furnace kit, source untouched. */
import { describe, it, expect, vi } from 'vitest';

const CTX = 48000;
vi.mock('@utils/audio-context', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getDevilboxAudioContext: () => ({ sampleRate: CTX }),
}));

import { useInstrumentStore } from '../useInstrumentStore';
import { DRUM_KIT_FIRST_MIDI } from '../instrument/sampleOperations';
import { readNoteMapEntry } from '@/lib/furnace/noteMap';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';

// FurnaceDispatchEngine.dispatchNoteOfMidi (not imported: it pulls the whole engine).
const dispatchNoteOfMidi = (midi: number) => midi + 48;
const RATE = 18519;
const data = Int16Array.from({ length: 9000 }, (_, i) => Math.round(Math.sin(i * 0.021) * 20000 + Math.sin(i * 0.17) * 5000));
const source = {
  id: 3, name: 'Break', type: 'synth', synthType: 'FurnaceOPNB', volume: -3, pan: 0, effects: [],
  furnace: { chipType: 9, divInsType: 37, algorithm: 0, feedback: 0, userSample: { name: 'Break', data, rate: RATE } },
} as unknown as InstrumentConfig;
const cut = (a: number, b: number): BeatSlice => ({
  id: `${a}`, startFrame: Math.round(a * CTX / RATE), endFrame: Math.round(b * CTX / RATE), startTime: 0, endTime: 0, confidence: 1,
});
const slices = [cut(0, 1500), cut(2200, 4100), cut(5000, 8800)];

describe('createDrumKitFromSlices on a Furnace PCM voice', () => {
  it('adds one Furnace kit with a sample and a note-map key per slice, source untouched', async () => {
    useInstrumentStore.setState({ instruments: [source], currentInstrumentId: 3 });
    const id = await useInstrumentStore.getState().createDrumKitFromSlices(3, slices);
    const { instruments } = useInstrumentStore.getState();
    expect(instruments).toHaveLength(2);
    const kit = instruments.find((i) => i.id === id)!;
    expect(kit.synthType).toBe('FurnaceOPNB');
    expect(kit.furnace!.userSamples).toHaveLength(slices.length);
    const map = kit.furnace!.amiga!.noteMap.map((e, n) => readNoteMapEntry(e, n));
    slices.forEach((_, i) => expect(map[dispatchNoteOfMidi(DRUM_KIT_FIRST_MIDI + i)].map).toBe(i));
    expect(instruments.find((i) => i.id === 3)).toBe(source);
    expect(source.furnace!.userSample!.data).toBe(data);
  });
});
