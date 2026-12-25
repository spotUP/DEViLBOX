/**
 * The klystrack song data the WASM engine extracts after a load (its 'songData' message), applied to the
 * format store. ONE builder and ONE writer: KlysView and the engine registry each wrote klysNative from
 * this message before, and only KlysView nested the FM fields the instrument editor reads (inst.fm), so
 * whichever ran last decided whether the instrument editor worked.
 */
import { useFormatStore } from '@stores/useFormatStore';
import type { useInstrumentStore as InstrumentStoreType } from '@stores/useInstrumentStore';
import { getInstrumentStoreRef } from '@stores/storeAccess';
import type { KlysNativeData, KlysNativeInstrument } from '@/types/tracker';
import { KlysEngine, type KlysSongData } from './KlysEngine';
import { klysStubInstrument } from '@/lib/import/formats/KlysParser';
import { klysInstrumentId } from './klysInstrumentFields';
import { markEdited } from '@/components/klystrack/klysEdit';

/** Late bound: KlysSynth reaches this module, and a static store import would close the store import cycle. */
const instrumentState = () => getInstrumentStoreRef().getState() as ReturnType<typeof InstrumentStoreType.getState>;

type EngineInstrument = NonNullable<KlysSongData['instruments'][number]>;

/** One engine instrument in the store's shape: the flat fm* fields nested under `fm`. */
export function klysInstrumentFromEngine(i: EngineInstrument): KlysNativeInstrument {
  const { fmFlags, fmModulation, fmFeedback, fmWave, fmHarmonic, fmAdsr, fmAttackStart, ...rest } = i;
  return {
    ...rest,
    fm: {
      flags: fmFlags, modulation: fmModulation, feedback: fmFeedback, wave: fmWave,
      harmonic: fmHarmonic, adsr: fmAdsr, attackStart: fmAttackStart,
    },
  };
}

/**
 * `current` with the engine's patterns, sequences and instruments.
 *
 * Instrument position IS the instrument index (InstrumentConfig.id - 1), so the list keeps every slot. The worklet
 * posts null for a slot whose klys_get_instrument_data read failed; that slot keeps what the store already holds
 * (the parser's placeholder), never shifts the later ones.
 *
 * A song whose instruments were edited ('edited', a reopened project) keeps them: the engine's copy is the original
 * file's, and applying it would throw the edits away. The same for the patterns, sequences and wavetables ('songEdited').
 */
export function klysNativeWithSongData(current: KlysNativeData, data: KlysSongData): KlysNativeData {
  const base = current.songEdited ? current : { ...current, patterns: data.patterns, sequences: data.sequences, wavetables: data.wavetables };
  if (current.instrumentsFrom === 'edited') return base;
  return {
    ...base,
    instrumentsFrom: 'engine',
    instruments: data.instruments.map((i, index) => (i ? klysInstrumentFromEngine(i) : current.instruments[index] ?? klysStubInstrument())),
  };
}

/** One store instrument in the engine's shape (the inverse of klysInstrumentFromEngine). */
export function klysInstrumentToEngine(i: KlysNativeInstrument): EngineInstrument {
  const { fm, ...rest } = i;
  return {
    ...rest,
    fmFlags: fm.flags, fmModulation: fm.modulation, fmFeedback: fm.feedback, fmWave: fm.wave,
    fmHarmonic: fm.harmonic, fmAdsr: fm.adsr, fmAttackStart: fm.attackStart,
  };
}

/** Send the engine the song edits its file does not hold: the steps and wavetables that differ, and the sequences. */
function pushSongEdits(edited: KlysNativeData, data: KlysSongData): void {
  const engine = KlysEngine.getInstance();
  edited.patterns.forEach((p, patIdx) => p.steps.forEach((s, stepIdx) => {
    const has = data.patterns[patIdx]?.steps[stepIdx];
    if (has && has.note === s.note && has.instrument === s.instrument && has.ctrl === s.ctrl && has.volume === s.volume && has.command === s.command) return;
    engine.setPatternStep(patIdx, stepIdx, s.note, s.instrument, s.ctrl, s.volume, s.command & 0xFF, (s.command >> 8) & 0xFF);
  }));
  engine.setSequences(edited);
  edited.wavetables?.forEach((w, i) => {
    const has = data.wavetables?.[i];
    if (JSON.stringify(has) !== JSON.stringify(w)) engine.setWavetableData(i, w);
  });
}

/** Write the engine's song data into the loaded song's klysNative (nothing loaded: nothing to update). */
export function applyKlysSongData(data: KlysSongData): void {
  const current = useFormatStore.getState().klysNative;
  if (!current) return;
  const klysNative = klysNativeWithSongData(current, data);
  if (current.songEdited) pushSongEdits(current, data);
  if (current.instrumentsFrom === 'edited') {
    // A reopened project: the edits live in the store; the engine holds the original file's instruments.
    const engine = KlysEngine.getInstance();
    current.instruments.forEach((inst, index) => engine.setInstrumentData(index, klysInstrumentToEngine(inst)));
    useFormatStore.setState({ klysNative });
  } else {
    useFormatStore.setState({ klysNative, klysInstrumentUndoStack: [], klysInstrumentRedoStack: [] });
  }
  // A reopened project: Play and the exporter must take the song from the engine, the file bytes lack the edits.
  if (current.songEdited || current.instrumentsFrom === 'edited') markEdited();
  // The instrument list shows the file's names: an unnamed instrument stays empty (the list shows its number).
  const { instruments, updateInstrument } = instrumentState();
  klysNative.instruments.forEach((inst, index) => {
    const config = instruments.find((c) => c.id === klysInstrumentId(index));
    if (config && config.name !== inst.name) updateInstrument(config.id, { name: inst.name });
  });
}
