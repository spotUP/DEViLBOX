/**
 * Zone edits and extract-to-sample for a FluidSynth instrument, written through the instrument store with one
 * undo step each. The edits live in the instrument's config (fluidsynth.zoneEdits), so the song carries them.
 */
import type { InstrumentConfig } from '@typedefs';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { createWavFile } from '@lib/import/InstrumentConverter';
import { extractSf2Zone, type ExtractedZone, type Sf2, type Sf2Zone, type Sf2ZoneEdit } from './sf2Zones';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** MIDI key as a note name, 60 = C4. */
export const keyName = (key: number): string => `${NAMES[Math.round(key) % 12]}${Math.floor(Math.round(key) / 12) - 1}`;

const instrumentOf = (id: number): InstrumentConfig | undefined => useInstrumentStore.getState().instruments.find((i) => i.id === id);

/** Change values of one zone. Edits of the same field in a row (a knob drag) are one undo step. */
export function editSoundFontZone(instrumentId: number, zoneId: number, patch: Sf2ZoneEdit): void {
  const before = instrumentOf(instrumentId);
  if (!before?.fluidsynth) return;
  const edits = before.fluidsynth.zoneEdits ?? {};
  const zoneEdits = { ...edits, [String(zoneId)]: { ...edits[String(zoneId)], ...patch } };
  useInstrumentStore.getState().updateInstrument(instrumentId, { fluidsynth: { ...before.fluidsynth, zoneEdits } });
  const after = instrumentOf(instrumentId);
  if (!after) return;
  useHistoryStore.getState().pushMultiAction('BULK_BLOCK_EDIT', 'Edit SoundFont zone', [], undefined,
    [{ id: instrumentId, before: structuredClone(before), after: structuredClone(after) }],
    `soundfont-zone:${instrumentId}:${zoneId}:${Object.keys(patch).join(',')}`);
}

/** A normal sample instrument holding the zone's sample data, root key, tuning and loop. */
export function zoneSampleInstrument(zone: ExtractedZone): Pick<InstrumentConfig, 'name' | 'synthType' | 'sample'> {
  return {
    name: zone.name.slice(0, 22) || 'SoundFont zone',
    synthType: 'Sampler',
    sample: {
      audioBuffer: createWavFile(zone.pcm, zone.sampleRate, zone.loop ?? undefined),
      url: '',
      baseNote: keyName(zone.rootKey),
      detune: zone.cents,
      loop: !!zone.loop,
      loopType: zone.loop ? 'forward' : 'off',
      loopStart: zone.loop?.start ?? 0,
      loopEnd: zone.loop?.end ?? zone.pcm.length,
      reverse: false,
      playbackRate: 1,
      sampleRate: zone.sampleRate,
    },
  };
}

/** Make a sample instrument from one zone; the SoundFont instrument stays as it is. Returns the new id, or -1. */
export function extractSoundFontZone(sf: Sf2, zone: Sf2Zone): number {
  const id = useInstrumentStore.getState().createInstrument(zoneSampleInstrument(extractSf2Zone(sf, zone)));
  const made = id >= 0 ? instrumentOf(id) : undefined;
  if (!made) return -1;
  useHistoryStore.getState().pushMultiAction('BULK_BLOCK_EDIT', 'Extract zone to sample', [], undefined, [{ id, before: null, after: structuredClone(made) }]);
  return id;
}
