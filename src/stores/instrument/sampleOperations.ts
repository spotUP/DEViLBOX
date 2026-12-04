/**
 * Pure helper functions for sample-related operations.
 * These are called by useInstrumentStore actions — the store remains
 * the single Zustand store and the only export at its original path.
 */

import { WaveformProcessor } from '@/lib/audio/WaveformProcessor';
import { zeroCrossingAtOrBefore } from '@/lib/audio/BeatSliceAnalyzer';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';
import { DEFAULT_ENVELOPE, DEFAULT_DRUMKIT } from '@typedefs/instrument';
import { bufferToWav } from '@/utils/audio/SampleProcessing';
import { arrayBufferToBase64 } from '@/lib/import/InstrumentConverter';
import type { DrumKitKeyMapping } from '@typedefs/instrument/drums';
import type { FurnaceConfig, FurnaceUserSample } from '@/types/instrument/furnace';
import { DIV_INS_ADPCMA, DIV_INS_ADPCMB, resolveInsType } from '@/lib/export/FurnaceInstrumentEncoder';

// Minimal engine interface so callers can pass getToneEngine() without importing it here
export interface AudioEngine {
  decodeAudioData(buffer: ArrayBuffer): Promise<AudioBuffer>;
  encodeAudioData(buffer: AudioBuffer): Promise<ArrayBuffer>;
  bakeInstrument?(config: InstrumentConfig, duration: number, note: string): Promise<AudioBuffer>;
}

// ---------------------------------------------------------------------------
// Destructive editing helpers
// ---------------------------------------------------------------------------

export async function processSampleReverse(
  rawBuffer: ArrayBuffer,
  engine: AudioEngine,
): Promise<ArrayBuffer> {
  const audioBuffer = await engine.decodeAudioData(rawBuffer);
  const newBuffer = WaveformProcessor.reverse(audioBuffer);
  return engine.encodeAudioData(newBuffer);
}

export async function processSampleNormalize(
  rawBuffer: ArrayBuffer,
  engine: AudioEngine,
): Promise<ArrayBuffer> {
  const audioBuffer = await engine.decodeAudioData(rawBuffer);
  const newBuffer = WaveformProcessor.normalize(audioBuffer);
  return engine.encodeAudioData(newBuffer);
}

export async function processSampleInvertLoop(
  rawBuffer: ArrayBuffer,
  loopStart: number,
  loopEnd: number,
  engine: AudioEngine,
): Promise<ArrayBuffer> {
  const audioBuffer = await engine.decodeAudioData(rawBuffer);
  const newBuffer = WaveformProcessor.invertLoop(audioBuffer, loopStart, loopEnd);
  return engine.encodeAudioData(newBuffer);
}

// ---------------------------------------------------------------------------
// Beat-slice helpers
// ---------------------------------------------------------------------------

/** Compute the new slices array after removing a slice (merging neighbours). */
export function computeSliceRemoval(
  slices: BeatSlice[],
  sliceId: string,
): BeatSlice[] | null {
  const idx = slices.findIndex((s) => s.id === sliceId);
  if (idx === -1 || slices.length <= 1) return null;

  const result = slices.map((s) => ({ ...s }));
  const removedSlice = result[idx];

  if (idx > 0) {
    result[idx - 1].endFrame = removedSlice.endFrame;
    result[idx - 1].endTime = removedSlice.endTime;
  } else if (idx < result.length - 1) {
    result[idx + 1].startFrame = removedSlice.startFrame;
    result[idx + 1].startTime = removedSlice.startTime;
  }

  result.splice(idx, 1);
  return result;
}

/** What slice cutting reads from a decoded break: an AudioBuffer, or its shape in a test. */
export type SliceAudio = Pick<AudioBuffer, 'numberOfChannels' | 'sampleRate' | 'getChannelData'>;

/** Zero-crossing search radius for a cut, and the fade-out at a slice's end (click-free cuts). */
const CUT_SNAP_S = 0.001; // as the analyser: a longer reach lands in the previous hit's tail (Amen slice 18)
const CUT_FADE_S = 0.0015;

/**
 * A cut [start, end) moved back to the zero crossings at or before each edge, within CUT_SNAP_S
 * (channel 0). Never forward: the end must not reach into the next hit's attack.
 */
export function snapCut(audio: SliceAudio, start: number, end: number): { start: number; end: number } {
  const radius = Math.round(audio.sampleRate * CUT_SNAP_S);
  const data = audio.getChannelData(0);
  const s = zeroCrossingAtOrBefore(data, start, radius);
  const e = zeroCrossingAtOrBefore(data, end, radius);
  return e > s ? { start: s, end: e } : { start, end };
}

/**
 * Frames [start, end) of `audio` as a 16-bit WAV, reversed when asked. A slice instrument owns
 * this audio: libopenmpt (tracker playback) and every exporter read a Sampler's own WAV bytes and
 * know nothing of a slice range, so a slice that pointed into the break played the whole break.
 * The cut snaps to zero crossings and fades out over CUT_FADE_S, so it does not click. (9xx slices
 * play from the source sample and never come here: their 256-frame snap wins.)
 */
export function sliceWav(audio: SliceAudio, start: number, end: number, reverse = false): ArrayBuffer {
  const cut = snapCut(audio, start, end);
  const fade = Math.min(Math.round(audio.sampleRate * CUT_FADE_S), Math.floor((cut.end - cut.start) / 2));
  const channels = Array.from({ length: audio.numberOfChannels }, (_, c) => {
    const data = audio.getChannelData(c).slice(cut.start, cut.end);
    for (let i = 1; i <= fade; i++) data[data.length - i] *= (i - 1) / fade;
    return reverse ? data.reverse() : data;
  });
  return bufferToWav({
    numberOfChannels: channels.length, sampleRate: audio.sampleRate,
    length: channels[0]?.length ?? 0, getChannelData: (c: number) => channels[c],
  });
}

const wavDataUrl = (wav: ArrayBuffer) => `data:audio/wav;base64,${arrayBufferToBase64(wav)}`;

/**
 * Build individual sliced-instrument configs from source + slices, each holding its slice's own
 * audio (sliceWav). sourceInstrumentId / sliceStart / sliceEnd stay as the slice's provenance, so a
 * generator can find the instrument again; the audio is already the slice.
 */
export function buildSlicedInstruments(
  sourceInstrument: InstrumentConfig,
  slices: BeatSlice[],
  newIds: number[],
  audio: SliceAudio,
  namePrefix = 'Slice',
  reverse = false,
): InstrumentConfig[] {
  return slices.map((slice, i) => {
    const sliceLength = slice.endFrame - slice.startFrame;
    const sliceName = slice.label || `${namePrefix} ${i + 1}`;
    const instrumentName = sourceInstrument.name
      ? `${sourceInstrument.name} - ${sliceName}`
      : sliceName;
    const wav = sliceWav(audio, slice.startFrame, slice.endFrame, reverse);

    return {
      id: newIds[i],
      name: instrumentName.slice(0, 22),
      type: 'sample' as const,
      synthType: 'Sampler' as const,
      sample: {
        url: wavDataUrl(wav),
        audioBuffer: wav,
        sourceInstrumentId: sourceInstrument.id,
        sliceStart: slice.startFrame,
        sliceEnd: slice.endFrame,
        baseNote: sourceInstrument.sample?.baseNote || 'C-4',
        detune: sourceInstrument.sample?.detune || 0,
        loop: false,
        loopStart: 0,
        loopEnd: sliceLength,
        sampleRate: audio.sampleRate,
        // Provenance only: the audio is already reversed.
        reverse,
        playbackRate: 1,
      },
      envelope: sourceInstrument.envelope || { ...DEFAULT_ENVELOPE },
      effects: [],
      volume: sourceInstrument.volume || -6,
      pan: sourceInstrument.pan || 0,
    } as InstrumentConfig;
  });
}

/** Frames of a Furnace voice's stored PCM per frame counted at `frameRate` (the slicer's decode rate). */
export function furnacePcmFrameRatio(pcm: Pick<FurnaceUserSample, 'rate'>, frameRate: number): number {
  return pcm.rate / frameRate;
}

/**
 * Cuts slices out of a Furnace voice's 16-bit PCM, like sliceWav: slice frames count at `frameRate`
 * (the slicer's decode) and scale to pcm.rate; zero-crossing snap, end fade, optional reverse.
 */
export function furnaceSliceCutter(
  pcm: FurnaceUserSample, frameRate = pcm.rate, reverse = false,
): (slice: BeatSlice) => Int16Array {
  // snapCut and the fade read float sample data; the sign test only needs the shape.
  const floats = Float32Array.from(pcm.data, (v) => v / 32768);
  const audio: SliceAudio = { numberOfChannels: 1, sampleRate: pcm.rate, getChannelData: () => floats };
  const toPcm = furnacePcmFrameRatio(pcm, frameRate);
  return (slice) => {
    const cut = snapCut(audio, Math.round(slice.startFrame * toPcm), Math.round(slice.endFrame * toPcm));
    const data = pcm.data.slice(cut.start, cut.end);
    const fade = Math.min(Math.round(pcm.rate * CUT_FADE_S), Math.floor(data.length / 2));
    for (let n = 1; n <= fade; n++) data[data.length - n] = Math.round(data[data.length - n] * (n - 1) / fade);
    if (reverse) data.reverse();
    return data;
  };
}

/**
 * Slice instruments of a Furnace PCM voice: each a copy of the source Furnace instrument (same chip,
 * same divInsType) whose `furnace.userSample` is the slice's 16-bit PCM at the source rate, so the
 * chip plays it and the .fur export writes it as SMP2. Cut like sliceWav (zero-crossing snap, end
 * fade, optional reverse). `sample` carries only the provenance findSliceInstrument matches on (no url:
 * the audio lives in userSample).
 */
/**
 * A DEViLBOX-made instrument cut from a module voice is a user instrument: drop the module's INS2 blob
 * (`rawBinaryData`) and `furnaceIndex`. With them it shares the source's chip slot and its INS2 upload
 * returns before the cut samples / note map are placed, so it plays the source voice (or nothing).
 */
export function userInstrumentFromModuleVoice(source: InstrumentConfig): InstrumentConfig {
  const { rawBinaryData: _raw, ...rest } = source;
  if (!rest.furnace) return rest;
  const { rawBinaryData: _ins2, furnaceIndex: _slot, ...furnace } = rest.furnace;
  return { ...rest, furnace };
}

/**
 * A Furnace voice that plays `sample`. ADPCM-A / ADPCM-B carry it as `userSample` (the live synth
 * places only those types' single userSample). Every other sample-chip type takes the one-sample kit
 * form of buildFurnaceDrumKit (`userSamples` + `amiga.initSample` 0, no note map), which the live synth
 * (placeUserSampleKit) and the .fur export (kitSamples / fileSampleIndex) place for any type.
 * No note map: the cell's note plays the sample, C-4 = its own rate (Furnace sample pitch, freq 108).
 */
function singleSampleVoice(furnace: FurnaceConfig, sample: FurnaceUserSample): FurnaceConfig {
  const type = resolveInsType(furnace);
  if (type === DIV_INS_ADPCMA || type === DIV_INS_ADPCMB) return { ...furnace, userSample: sample, userSamples: undefined };
  return {
    ...furnace,
    userSample: undefined,
    userSamples: [sample],
    amiga: { waveLen: furnace.amiga?.waveLen ?? 32, initSample: 0, useNoteMap: false, useSample: true, useWave: false, noteMap: [] },
  };
}

export function buildFurnaceSlicedInstruments(
  sourceInstrument: InstrumentConfig,
  slices: BeatSlice[],
  newIds: number[],
  pcm: FurnaceUserSample,
  namePrefix = 'Slice',
  reverse = false,
  /** Rate the slice frames count in (the slicer cuts its own decode, at the context rate); the PCM is at pcm.rate. */
  frameRate = pcm.rate,
): InstrumentConfig[] {
  const userSource = userInstrumentFromModuleVoice(sourceInstrument);
  const furnace = userSource.furnace;
  if (!furnace) throw new Error('buildFurnaceSlicedInstruments: the source is not a Furnace instrument');
  const cutSlice = furnaceSliceCutter(pcm, frameRate, reverse);
  return slices.map((slice, i) => {
    const sliceName = slice.label || `${namePrefix} ${i + 1}`;
    const instrumentName = sourceInstrument.name ? `${sourceInstrument.name} - ${sliceName}` : sliceName;
    const data = cutSlice(slice);
    const cut: FurnaceUserSample = { name: sliceName, data, rate: pcm.rate };
    return {
      ...userSource,
      id: newIds[i],
      name: instrumentName.slice(0, 22),
      furnace: singleSampleVoice(furnace, cut),
      sample: {
        url: '', baseNote: 'C-4', detune: 0, loop: false, loopStart: 0, loopEnd: data.length,
        sampleRate: pcm.rate, playbackRate: 1,
        sourceInstrumentId: sourceInstrument.id, sliceStart: slice.startFrame, sliceEnd: slice.endFrame,
        // Provenance only: the PCM is already reversed.
        reverse,
      },
      effects: [],
    };
  });
}

/** MIDI key of a slice kit's first slice; slice i sits on this key + i, up to MIDI 127. */
export const DRUM_KIT_FIRST_MIDI = 36;

/** Build a DrumKit instrument + its individual slice instruments. */
export function buildDrumKitFromSlices(
  sourceInstrument: InstrumentConfig,
  slices: BeatSlice[],
  audioBuffer: SliceAudio,
  sliceIds: number[],
  drumKitId: number,
  namePrefix = 'Kit',
): { kit: InstrumentConfig; sliceInstruments: InstrumentConfig[] } {
  const sliceInstruments: InstrumentConfig[] = [];
  const keymap: DrumKitKeyMapping[] = [];

  for (let i = 0; i < slices.length; i++) {
    const slice = slices[i];
    const sliceLength = slice.endFrame - slice.startFrame;
    const sampleRate = audioBuffer.sampleRate;
    // A real WAV: engine.encodeAudioData returns raw float PCM, which no WAV reader decodes.
    const sliceArrayBuffer = sliceWav(audioBuffer, slice.startFrame, slice.endFrame);
    const dataUrl = wavDataUrl(sliceArrayBuffer);

    const sliceName = slice.label || `Slice ${i + 1}`;

    sliceInstruments.push({
      id: sliceIds[i],
      name: `(Slice ${i + 1})`.slice(0, 22),
      type: 'sample',
      synthType: 'Sampler',
      sample: {
        url: dataUrl,
        audioBuffer: sliceArrayBuffer,
        baseNote: 'C-4',
        detune: 0,
        loop: false,
        loopStart: 0,
        loopEnd: sliceLength,
        sampleRate,
        reverse: false,
        playbackRate: 1,
      },
      envelope: { ...DEFAULT_ENVELOPE, sustain: 100 },
      effects: [],
      volume: -6,
      pan: 0,
    } as InstrumentConfig);

    const midiNote = DRUM_KIT_FIRST_MIDI + i;
    if (midiNote <= 127) {
      keymap.push({
        id: `mapping-${sliceIds[i]}`,
        noteStart: midiNote,
        noteEnd: midiNote,
        sampleId: String(sliceIds[i]),
        sampleUrl: dataUrl,
        sampleName: sliceName,
        pitchOffset: 0,
        fineTune: 0,
        volumeOffset: 0,
        panOffset: 0,
        baseNote: 'C-4',
      });
    }
  }

  const kitName = sourceInstrument.name
    ? `${sourceInstrument.name} ${namePrefix}`
    : `Sliced ${namePrefix}`;

  const kit: InstrumentConfig = {
    id: drumKitId,
    name: kitName.slice(0, 22),
    type: 'synth',
    synthType: 'DrumKit',
    drumKit: { ...DEFAULT_DRUMKIT, keymap },
    envelope: { ...DEFAULT_ENVELOPE, sustain: 100 },
    effects: [],
    volume: 0,
    pan: 0,
  } as InstrumentConfig;

  return { kit, sliceInstruments };
}
