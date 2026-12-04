/**
 * Drum Kit of a Furnace PCM voice: ONE Furnace instrument (same chip, same divInsType as the source)
 * whose note map plays a different slice on each key, as Furnace's own "Drum Kit" instrument does
 * (gui.cpp makeDrumkitMode: useNoteMap, freq 108 = C-4 = the sample's own rate). The slice PCM lives
 * in `furnace.userSamples`; noteMap `map` indexes that list until the synth / exporter place it.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';
import type { FurnaceUserSample } from '@/types/instrument/furnace';
import { FURNACE_NOTE_COUNT, type NoteMapEntry } from '@/lib/furnace/noteMap';
import { DRUM_KIT_FIRST_MIDI, furnaceSliceCutter, userInstrumentFromModuleVoice } from './sampleOperations';

/** Furnace note-map index of a MIDI key (dispatchNoteOfMidi: MIDI 60 = Furnace 108 = C-4). */
const FURNACE_NOTE_OF_MIDI = 48;
/** Note a mapped key plays its sample at: C-4, the sample's own rate (Furnace drum kit default). */
const NATIVE_FREQ = 108;

export function buildFurnaceDrumKit(
  sourceInstrument: InstrumentConfig,
  slices: BeatSlice[],
  newId: number,
  pcm: FurnaceUserSample,
  namePrefix = 'Kit',
  /** Rate the slice frames count in (the slicer's decode, at the context rate); the PCM is at pcm.rate. */
  frameRate = pcm.rate,
): InstrumentConfig {
  const userSource = userInstrumentFromModuleVoice(sourceInstrument);
  const furnace = userSource.furnace;
  if (!furnace) throw new Error('buildFurnaceDrumKit: the source is not a Furnace instrument');
  const cutSlice = furnaceSliceCutter(pcm, frameRate);
  // Same keys as the Sampler kit (buildDrumKitFromSlices): slice i on MIDI 36 + i, up to MIDI 127.
  const kept = slices.slice(0, 128 - DRUM_KIT_FIRST_MIDI);
  const userSamples: FurnaceUserSample[] = kept.map((slice, i) => ({
    name: slice.label || `Slice ${i + 1}`, data: cutSlice(slice), rate: pcm.rate,
  }));
  const first = DRUM_KIT_FIRST_MIDI + FURNACE_NOTE_OF_MIDI;
  const noteMap: NoteMapEntry[] = Array.from({ length: FURNACE_NOTE_COUNT }, (_, n) =>
    n >= first && n < first + userSamples.length ? { freq: NATIVE_FREQ, map: n - first } : { freq: n, map: -1 });
  const kitName = sourceInstrument.name ? `${sourceInstrument.name} ${namePrefix}` : `Sliced ${namePrefix}`;
  return {
    ...userSource,
    id: newId,
    name: kitName.slice(0, 22),
    furnace: {
      ...furnace,
      userSample: undefined,
      userSamples,
      amiga: { waveLen: furnace.amiga?.waveLen ?? 32, initSample: 0, useNoteMap: true, useSample: true, useWave: false, noteMap },
    },
    // The source's sample record (and any slice provenance) is not the kit's.
    sample: undefined,
    effects: [],
  };
}
