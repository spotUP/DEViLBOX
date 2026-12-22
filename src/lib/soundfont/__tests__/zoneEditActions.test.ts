/**
 * GF-7: zone edits and extract-to-sample go through the instrument store, each as an undo step, and the edits
 * sit in the instrument config that the song saves.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { parseSf2, sf2Zones } from '../sf2Zones';
import { editSoundFontZone, extractSoundFontZone } from '../zoneEditActions';

const sf = parseSf2(new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/fluidsynth/default.sf2'))));
const fluid = (id: number) => useInstrumentStore.getState().instruments.find((i) => i.id === id)?.fluidsynth;

describe('SoundFont zone edit actions', () => {
  beforeEach(() => { useHistoryStore.getState().clearHistory(); });

  it('keeps zone edits in the instrument config and undoes a knob drag as one step', () => {
    const id = useInstrumentStore.getState().createInstrument({ synthType: 'FluidSynth', name: 'Flute', fluidsynth: { program: 127, bank: 0 } });
    editSoundFontZone(id, 1, { rootKey: 58 });
    editSoundFontZone(id, 1, { rootKey: 59 });
    editSoundFontZone(id, 1, { rootKey: 60 });
    editSoundFontZone(id, 1, { cents: 12 });
    expect(fluid(id)).toMatchObject({ program: 127, zoneEdits: { '1': { rootKey: 60, cents: 12 } } });
    // What the song saves is plain data
    expect(JSON.parse(JSON.stringify(fluid(id))).zoneEdits).toEqual({ '1': { rootKey: 60, cents: 12 } });
    expect(useHistoryStore.getState().getUndoCount()).toBe(2);

    useTrackerStore.getState().undoEdit();
    expect(fluid(id)?.zoneEdits).toEqual({ '1': { rootKey: 60 } });
    useTrackerStore.getState().undoEdit();
    expect(Object.keys(fluid(id)?.zoneEdits ?? {})).toHaveLength(0);
    expect(fluid(id)).toMatchObject({ program: 127 });
    useTrackerStore.getState().redoEdit();
    expect(fluid(id)?.zoneEdits).toEqual({ '1': { rootKey: 60 } });
  });

  it('extracts a zone to a new sample instrument and leaves the SoundFont instrument alone', () => {
    const id = useInstrumentStore.getState().createInstrument({ synthType: 'FluidSynth', name: 'Flute', fluidsynth: { program: 127, bank: 0 } });
    const before = structuredClone(fluid(id));
    const made = extractSoundFontZone(sf, sf2Zones(sf, 0, 127)[0]);
    expect(made).toBeGreaterThanOrEqual(0);
    expect(made).not.toBe(id);
    const inst = useInstrumentStore.getState().instruments.find((i) => i.id === made);
    expect(inst).toMatchObject({ synthType: 'Sampler', name: 'FM4-0440', sample: { baseNote: 'A3', loop: true, loopStart: 30, loopEnd: 102, sampleRate: 32000 } });
    expect(fluid(id)).toEqual(before);
    useTrackerStore.getState().undoEdit();
    expect(useInstrumentStore.getState().instruments.some((i) => i.id === made)).toBe(false);
  });
});
