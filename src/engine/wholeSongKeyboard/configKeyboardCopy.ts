/**
 * configKeyboardCopy.ts - what a format synth's key plays: the engine's keyboard copy of the loaded
 * song, or, with no song of that format loaded, a one-instrument module the format's OWN exporter
 * writes from the instrument's config (one empty pattern, the instrument as number 1). So a format
 * synth made in an empty song sounds, as StartrekkerAMSynth does with stamNtBlock.ts. An edit goes to
 * the held key at once (heldKeyEdits.ts); the next key plays a copy made from the edited config.
 * Playback stays in the format's WASM replayer; this only chooses the bytes its preview copy holds.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig, SynthType } from '@/types/instrument';
import type { Pattern } from '@/types/tracker';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';
import { useSongLoadStore } from '@/stores/useSongLoadStore';
import { releaseAfterAttack } from '@engine/wasm/afterVoiceSetup';
import { followEdits } from './heldKeyEdits';
import { applyPresetToPreview, livePresetParams, type PreviewParamTarget } from './presetBankParams';

export type ConfigExporter = (song: TrackerSong) => Promise<{ data: Blob | Uint8Array | ArrayBuffer }>;

interface KeyEngine {
  /** Without `key`: every key. */
  noteOff(time?: number, key?: number): void;
  /** Each instrument (`key`: its store id) has its own voice; without it a new key replaces the held one. */
  readonly keyVoicePerInstrument?: boolean;
}

export interface KeyboardCopy {
  /** The engine whose keyboard copy this is (one copy per engine, shared by its synths). */
  engine: KeyEngine & PreviewParamTarget & {
    /** `song`: with a copy made from the config, the song load it belongs to; a replayer that keeps a glide takes it over within it. */
    previewLoad(buffer: ArrayBuffer, song?: number): void;
  };
  /** The loaded song's module of this format, when one is loaded. */
  songData: () => ArrayBuffer | null | undefined;
  /** The instrument's index in that module, from 0; negative: not in it. */
  songInstrument: number;
  /** The instrument store id of the synth's instrument. */
  instrumentId: number;
  synthType: SynthType;
  /** The instrument with the format config its exporter reads (defaults filled in for a new instrument). */
  withConfig(inst: InstrumentConfig): InstrumentConfig;
  exporter: () => Promise<ConfigExporter>;
  /** The instrument as the replayer's own set_instrument_param() keys; `all`: every instrument, for shared waves. */
  params(inst: InstrumentConfig | undefined, all: InstrumentConfig[], fromConfig: boolean): Record<string, unknown>;
  /** A preset-bank voice's own keys (livePresetParams). */
  presetParams?: Record<string, unknown> | null;
}

/** A voice's newest key. `attack`: while it waits for its config copy. `stop`: ends the following of its edits. */
interface Key { attack: Promise<void> | null; stop?: () => void }

/** Preset-bank and picker replayer synth types (InstrumentFactory) and the format voice that plays them: such an
 *  instrument made in an empty song is that voice's instrument too. */
const BANK_PRESET_VOICE_TYPE: Readonly<Partial<Record<string, SynthType>>> = {
  DeltaMusic1WasmSynth: 'DeltaMusic1Synth', DeltaMusic2WasmSynth: 'DeltaMusic2Synth', DigMugWasmSynth: 'DigMugSynth',
  InStereo2WasmSynth: 'InStereo2Synth', SonicArrangerWasmSynth: 'SonicArrangerSynth', InStereo1WasmSynth: 'InStereo1Synth',
};

/** What each engine's keyboard copy holds now: the song's bytes or the instrument config object. */
const held = new WeakMap<object, unknown>();
const building = new WeakMap<InstrumentConfig, Promise<ArrayBuffer | null>>();
/** Per engine and voice, the newest key and, while it waits for its config copy, its attack: a key whose copy is still
 *  being built when a newer key of the voice arrives must not start late, and a release follows its attack. */
const newestKeys = new WeakMap<object, Map<number, Key>>();

function keysOf(engine: object): Map<number, Key> {
  let keys = newestKeys.get(engine);
  if (!keys) { keys = new Map(); newestKeys.set(engine, keys); }
  return keys;
}

/** Releases the key of `instrumentId` (every key without it), behind a key still waiting for its config copy. An
 *  engine with one key voice has one key to release. */
export function releaseOnKeyboardCopy(engine: KeyEngine, time?: number, instrumentId?: number): void {
  const keys = keysOf(engine), perInstrument = engine.keyVoicePerInstrument;
  const voices = !perInstrument ? [0] : instrumentId !== undefined ? [instrumentId] : [...keys.keys()];
  for (const voice of voices) {
    const key = keys.get(voice);
    releaseAfterAttack(key?.attack ?? null, () => {
      if (keys.get(voice) !== key) return;
      key?.stop?.();
      if (perInstrument) engine.noteOff(time, voice);
      else engine.noteOff(time);
    });
  }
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
 * Loads the keyboard copy, puts the instrument's current parameters on it, then calls `play` with the instrument's
 * index in the copy (from 0; the config copy holds one instrument) and the store instrument. Until the key ends, an
 * edit of its instrument goes to it at once. A copy still being built plays when ready (the key's start time is then dropped).
 */
export function playOnKeyboardCopy(k: KeyboardCopy, play: (index: number, inst: InstrumentConfig | undefined, fromConfig: boolean) => void): void {
  const keys = keysOf(k.engine), voice = k.engine.keyVoicePerInstrument ? k.instrumentId : 0;
  const key: Key = { attack: null };
  keys.get(voice)?.stop?.();
  keys.set(voice, key);
  const instruments = () => getInstrumentStoreRefOrNull()?.getState().instruments ?? [];
  const inst = instruments().find((i) => i.id === k.instrumentId);
  const songData = k.songData() || null, fromConfig = !songData;
  const isVoice = (i: InstrumentConfig) => i.synthType === k.synthType || BANK_PRESET_VOICE_TYPE[i.synthType] === k.synthType;

  const start = () => {
    const index = fromConfig ? 0 : k.songInstrument;
    if (index < 0) return;
    const values = (now: InstrumentConfig | undefined, all: InstrumentConfig[]) => ({
      ...k.params(fromConfig && now ? k.withConfig(now) : now, all, fromConfig), ...livePresetParams(k.presetParams ?? null, now),
    });
    const atStart = values(inst, instruments());
    // The config copy already holds the instrument; only a bank preset is not in it.
    applyPresetToPreview(k.engine, index, fromConfig ? livePresetParams(k.presetParams ?? null, inst) : atStart);
    play(index, inst, fromConfig);
    key.stop = followEdits(atStart, (all) => {
      // Another song: its instrument of this number is not the one that sounds.
      if ((k.songData() || null) !== songData) return null;
      const now = all.find((i) => i.id === k.instrumentId);
      return now && isVoice(now) ? values(now, all) : null;
    }, (changed) => {
      // Every config copy is a module of its own, so the edit names its key; the song's copies are all one song.
      applyPresetToPreview(k.engine, index, changed, fromConfig ? k.instrumentId : undefined);
      // The copy no longer is what `inst` makes: an undo back to that same object must load it again.
      if (fromConfig && held.get(k.engine) === inst) held.delete(k.engine);
    });
  };

  if (songData) {
    if (held.get(k.engine) !== songData) {
      k.engine.previewLoad(songData.slice(0));
      held.set(k.engine, songData);
    }
    start();
    return;
  }
  if (!inst || !isVoice(inst)) return;
  if (held.get(k.engine) === inst) { start(); return; }
  let pending = building.get(inst);
  if (!pending) { pending = buildFromConfig(k, inst); building.set(inst, pending); }
  key.attack = pending.then((buffer) => {
    key.attack = null;
    if (!buffer) return;
    if (held.get(k.engine) !== inst) {
      k.engine.previewLoad(buffer.slice(0), useSongLoadStore.getState().generation);
      held.set(k.engine, inst);
    }
    if (keys.get(voice) === key) start();
  });
}
