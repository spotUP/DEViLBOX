/**
 * configKeyboardCopy.ts - what a format synth's key plays: the engine's keyboard copy of the loaded
 * song, or, with no song of that format loaded, a one-instrument module the format's OWN exporter
 * writes from the instrument's config (one empty pattern, the instrument as number 1). So a format
 * synth made in an empty song sounds, and an edit is heard on the next key (the config object is
 * replaced on edit, so the copy is rebuilt), as StartrekkerAMSynth does with stamNtBlock.ts.
 * Playback stays in the format's WASM replayer; this only chooses the bytes its preview copy holds.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, SynthType } from '@/types/instrument';
import type { Pattern } from '@/types/tracker';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';

export type ConfigExporter = (song: TrackerSong) => Promise<{ data: Blob | Uint8Array | ArrayBuffer }>;

export interface KeyboardCopy {
  /** The engine whose keyboard copy this is (one copy per engine, shared by its synths). */
  engine: { previewLoad(buffer: ArrayBuffer): void; noteOff(time?: number): void };
  /** The loaded song's module of this format, when one is loaded. */
  songData: ArrayBuffer | null | undefined;
  /** The instrument store id of the synth's instrument. */
  instrumentId: number;
  synthType: SynthType;
  /** The instrument with the format config its exporter reads (defaults filled in for a new instrument). */
  withConfig(inst: InstrumentConfig): InstrumentConfig;
  exporter: () => Promise<ConfigExporter>;
}

/** Preset-bank and picker replayer synth types (InstrumentFactory) and the format voice that plays them: such an
 *  instrument made in an empty song is that voice's instrument too. */
const BANK_PRESET_VOICE_TYPE: Readonly<Partial<Record<string, SynthType>>> = {
  DeltaMusic1WasmSynth: 'DeltaMusic1Synth', DeltaMusic2WasmSynth: 'DeltaMusic2Synth', DigMugWasmSynth: 'DigMugSynth',
  InStereo2WasmSynth: 'InStereo2Synth', SonicArrangerWasmSynth: 'SonicArrangerSynth', InStereo1WasmSynth: 'InStereo1Synth',
};

/** What each engine's keyboard copy holds now: the song's bytes or the instrument config object. */
const held = new WeakMap<object, unknown>();
const building = new WeakMap<InstrumentConfig, Promise<ArrayBuffer | null>>();
/** Per engine, bumped by every key: a key whose copy is still being built when a newer key arrives must not start late. */
const keyGen = new WeakMap<object, number>();
/** Per engine, the key still waiting for its config copy: its release follows it. */
const waiting = new WeakMap<object, Promise<void>>();

/** Releases the engine's key, behind a key still waiting for its config copy. */
export function releaseOnKeyboardCopy(engine: { noteOff(time?: number): void }, time?: number): void {
  const gen = keyGen.get(engine);
  releaseAfterAttack(waiting.get(engine) ?? null, () => { if (keyGen.get(engine) === gen) engine.noteOff(time); });
}

export function previewSong(inst: InstrumentConfig): TrackerSong {
  const rows = 64;
  const pattern: Pattern = {
    id: 'preview', name: 'Preview', length: rows,
    channels: Array.from({ length: 4 }, (_, i) => ({
      id: `ch${i}`, name: `Channel ${i + 1}`, muted: false, solo: false, collapsed: false,
      volume: 100, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: rows }, () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })),
    })),
  };
  return {
    name: 'preview', format: 'MOD', patterns: [pattern], instruments: [{ ...inst, id: 1 }],
    songPositions: [0], songLength: 1, restartPosition: 0, numChannels: 4, initialSpeed: 6, initialBPM: 125,
  };
}

async function buildFromConfig(k: KeyboardCopy, inst: InstrumentConfig): Promise<ArrayBuffer | null> {
  try {
    // The copy is the voice's own instrument: a mapped type (BANK_PRESET_VOICE_TYPE) exports as the voice type.
    const out = await (await k.exporter())(previewSong({ ...k.withConfig(inst), synthType: k.synthType }));
    const d = out.data;
    if (d instanceof Blob) return d.arrayBuffer();
    if (d instanceof ArrayBuffer) return d;
    return d.slice().buffer as ArrayBuffer;
  } catch (err) {
    console.error(`[configKeyboardCopy] ${k.synthType}: export from config failed`, err);
    return null;
  }
}

/**
 * Loads the keyboard copy, then calls `play(fromConfig, inst)`: false = the song's copy (play the song's own
 * instrument number), true = the config copy (play its instrument 1). `inst` is the store instrument as it
 * is now (its edited parameters). A copy still being built plays when ready (the key's start time is then dropped).
 */
export function playOnKeyboardCopy(k: KeyboardCopy, play: (fromConfig: boolean, inst?: InstrumentConfig) => void): void {
  const gen = (keyGen.get(k.engine) ?? 0) + 1;
  keyGen.set(k.engine, gen);
  waiting.delete(k.engine);
  const inst = getInstrumentStoreRefOrNull()?.getState().instruments.find((i) => i.id === k.instrumentId);
  if (k.songData) {
    if (held.get(k.engine) !== k.songData) {
      k.engine.previewLoad(k.songData.slice(0));
      held.set(k.engine, k.songData);
    }
    play(false, inst);
    return;
  }
  if (!inst || (inst.synthType !== k.synthType && BANK_PRESET_VOICE_TYPE[inst.synthType] !== k.synthType)) return;
  if (held.get(k.engine) === inst) { play(true, inst); return; }
  let pending = building.get(inst);
  if (!pending) { pending = buildFromConfig(k, inst); building.set(inst, pending); }
  waiting.set(k.engine, pending.then((buffer) => {
    const newest = keyGen.get(k.engine) === gen;
    if (newest) waiting.delete(k.engine);
    if (!buffer) return;
    if (held.get(k.engine) !== inst) {
      k.engine.previewLoad(buffer.slice(0));
      held.set(k.engine, inst);
    }
    if (newest) play(true, inst);
  }));
}
