/**
 * "Enhance All Samples" (Amiga Sound Enhancer card): run every sample-based
 * instrument of the current song through the neural enhancer, and restore the
 * exact originals when switched off.
 *
 * Persistence: the switch and the originals live in memory for this session
 * only. A project saved while it is on stores the enhanced samples; after a
 * reload the switch reads Off and those samples stay enhanced.
 */
import { create } from 'zustand';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { notify } from '@stores/useNotificationStore';
import { getToneEngine } from '@engine/ToneEngine';
import { UADEEngine } from '@engine/uade/UADEEngine';
import type { InstrumentConfig } from '@typedefs/instrument';
import { runNeuralEnhancement } from '@utils/audio/NeuralEnhancerWorker';
import { dequantizeWavIf8Bit } from '@utils/audio/dequantize8Bit';
import { isWavBuffer, parseWavToAudioBuffer } from '@utils/audio/wavParser';
import { persistSampleBuffer } from './persistSampleBuffer';

const LABEL = 'Enhanced';

interface Original {
  sample: InstrumentConfig['sample'];
  parameters: InstrumentConfig['parameters'];
  /** Url written by the enhancer; restore is skipped when the sample changed since. */
  enhancedUrl: string;
  chip?: { ptr: number; bytes: Uint8Array };
}

const originals = new Map<number, Original>();
/** Bumped by a song load: a run still in flight then stops before it writes into the new song. */
let generation = 0;
/** Session cache of neural output per instrument, valid while the original url is unchanged (survives Off). */
const enhancedCache = new Map<number, { originalUrl: string; buffer: AudioBuffer; original: AudioBuffer }>();

function sampleUrlOf(inst: InstrumentConfig): string | null {
  return inst.sample?.url || (inst.parameters?.sampleUrl as string | undefined) || null;
}

export type Eligibility = 'eligible' | 'notSample' | 'uadeOnly';

export function sampleEligibility(inst: InstrumentConfig): Eligibility {
  if (inst.synthType === 'GranularSynth' || !sampleUrlOf(inst)) return 'notSample';
  // UADE plays this sample straight from module bytes; only a chip RAM pointer makes an edit audible.
  if (inst.uadeChipRam != null && !inst.sample?.uadeSamplePtr) return 'uadeOnly';
  return 'eligible';
}

/** True while the instrument holds the enhancer's 16-bit output: persistSampleBuffer prefixes its sampleInfo name with LABEL. */
export function holdsEnhancedSample(inst: InstrumentConfig): boolean {
  const name = (inst.parameters?.sampleInfo as { name?: string } | undefined)?.name;
  return !!name && (name === LABEL || name.startsWith(LABEL + '_'));
}

export interface EnhanceAllResult { done: number; skipped: number; failed: number; total: number }

async function enhanceOne(inst: InstrumentConfig, chip: Original['chip'], gen: number): Promise<void> {
  const url = sampleUrlOf(inst)!;
  const cached = enhancedCache.get(inst.id)?.originalUrl === url ? enhancedCache.get(inst.id)! : null;
  let buffer = cached?.buffer ?? null;
  let original = cached?.original ?? null;
  if (!buffer || !original) {
    const response = await fetch(url);
    // Dequantize, then keep the native rate: the model regrows the band above the native Nyquist, which an
    // AudioContext decode (resampled to the context rate) would hide from it.
    const data = dequantizeWavIf8Bit(await response.arrayBuffer());
    const decoded = isWavBuffer(data) ? parseWavToAudioBuffer(data) : await getToneEngine().decodeAudioData(data);
    // sample.sampleRate and the loop stay as they are: loop frames count at sample.sampleRate and consumers
    // convert by duration, so the 48 kHz result keeps pitch and loop (sampleLoopView.ts).
    const s = inst.sample;
    const toFrames = decoded.sampleRate / (s?.sampleRate || decoded.sampleRate);
    const loop = s?.loop && s.loopType !== 'pingpong' && s.loopEnd > s.loopStart
      ? { start: Math.round(s.loopStart * toFrames), end: Math.round(s.loopEnd * toFrames) }
      : undefined;
    original = decoded;
    useEnhanceAllSamplesStore.setState((st) => ({ progress: st.progress && { ...st.progress, buffer: decoded, fraction: 0 } }));
    const onProgress = (done: number, total: number) =>
      useEnhanceAllSamplesStore.setState((st) => ({ progress: st.progress && { ...st.progress, fraction: done / total } }));
    buffer = (await runNeuralEnhancement(decoded, { modelType: 'resurrect', strength: 1.0, loop, onProgress })).buffer;
    enhancedCache.set(inst.id, { originalUrl: url, buffer, original });
  }
  if (gen !== generation) return; // a new song loaded while the model ran: inst.id now names its instrument
  const enhancedUrl = await persistSampleBuffer(inst, buffer, LABEL);
  originals.set(inst.id, { sample: inst.sample, parameters: inst.parameters, enhancedUrl, chip });
  rememberEnhanceOriginal(inst.id, enhancedUrl, original);
}

/** Keep `original` for the sample editor's old/new view of instrument `id` while it plays `enhancedUrl`. */
export function rememberEnhanceOriginal(id: number, enhancedUrl: string, original: AudioBuffer): void {
  useEnhanceAllSamplesStore.setState((st) => ({ compare: new Map(st.compare).set(id, { enhancedUrl, original }) }));
}

/** The original of instrument `id`, or null once its sample is no longer the enhanced one (restored, edited, new song). */
export function enhanceOriginalFor(compare: CompareMap, id: number, currentUrl: string | null): AudioBuffer | null {
  const pair = compare.get(id);
  return pair && pair.enhancedUrl === currentUrl ? pair.original : null;
}

export async function enhanceAllSamples(): Promise<EnhanceAllResult> {
  const all = useInstrumentStore.getState().instruments;
  const targets = all.filter((i) => sampleEligibility(i) === 'eligible' && !originals.has(i.id));
  const skipped = all.filter((i) => sampleEligibility(i) === 'uadeOnly').length;
  const result: EnhanceAllResult = { done: 0, skipped, failed: 0, total: targets.length };
  const gen = generation;
  // Snapshot every chip sample before the first write, so Off restores clean bytes whatever a write did.
  const chips = new Map<number, Original['chip']>();
  for (const inst of targets) {
    const ptr = inst.sample?.uadeSamplePtr, length = inst.sample?.uadeSampleLength;
    if (ptr && length && UADEEngine.hasInstance()) chips.set(inst.id, { ptr, bytes: await UADEEngine.getInstance().readMemory(ptr, length) });
  }
  for (const [n, inst] of targets.entries()) {
    if (gen !== generation) break;
    useEnhanceAllSamplesStore.setState({ progress: { id: inst.id, n: n + 1, total: targets.length, buffer: null, fraction: 0 } });
    try {
      await enhanceOne(inst, chips.get(inst.id), gen);
      result.done++;
    } catch (err) {
      result.failed++;
      notify.error(`Could not enhance "${inst.name}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return result;
}

/** Put every enhanced sample back exactly as it was. Returns how many were restored. */
export function restoreAllSamples(): number {
  const { instruments, updateInstrument } = useInstrumentStore.getState();
  let restored = 0;
  for (const [id, orig] of originals) {
    const inst = instruments.find((i) => i.id === id);
    if (inst && sampleUrlOf(inst) === orig.enhancedUrl) {
      // Explicit keys: the store spreads one level deep, so a key the original lacked must be named to clear it.
      // Sample first: a sample.url write makes the store drop parameters.sampleUrl, which the second write puts back.
      if (orig.sample) updateInstrument(id, { sample: { ...orig.sample, url: orig.sample.url, audioBuffer: orig.sample.audioBuffer } });
      updateInstrument(id, {
        parameters: { ...orig.parameters, sampleUrl: orig.parameters?.sampleUrl, sampleInfo: orig.parameters?.sampleInfo },
      });
      if (orig.chip && UADEEngine.hasInstance()) UADEEngine.getInstance().setInstrumentSample(orig.chip.ptr, orig.chip.bytes);
      restored++;
    }
  }
  originals.clear();
  return restored;
}

type CompareMap = ReadonlyMap<number, { enhancedUrl: string; original: AudioBuffer }>;

interface EnhanceAllSamplesState {
  enabled: boolean;
  busy: boolean;
  /** Sample n of total; buffer is its original while the model runs, fraction the model chunks done. */
  /** id: the instrument being enhanced, so its Sample Editor shows the progress too. */
  progress: { id: number; n: number; total: number; buffer: AudioBuffer | null; fraction: number } | null;
  /** Original audio per enhanced instrument id, for the old/new waveform view. */
  compare: CompareMap;
  setEnabled: (on: boolean) => Promise<void>;
  /** A new song loaded: the switch reads Off; the outgoing song's originals are dropped, not restored. */
  resetForNewSong: () => void;
}

export const useEnhanceAllSamplesStore = create<EnhanceAllSamplesState>((set, get) => ({
  enabled: false,
  busy: false,
  progress: null,
  compare: new Map(),
  setEnabled: async (on) => {
    if (get().busy || on === get().enabled) return;
    set({ busy: true, enabled: on });
    try {
      if (on) {
        const r = await enhanceAllSamples();
        const skippedNote = r.skipped ? `, ${r.skipped} skipped (played by UADE from the module)` : '';
        const failedNote = r.failed ? `, ${r.failed} failed` : '';
        notify.success(`Enhanced ${r.done} of ${r.total} samples${skippedNote}${failedNote}`);
      } else {
        notify.success(`Restored ${restoreAllSamples()} original samples`);
      }
    } finally {
      set({ busy: false, progress: null });
    }
  },
  resetForNewSong: () => {
    generation++;
    originals.clear();
    set({ enabled: false, busy: false, progress: null, compare: new Map() });
  },
}));
