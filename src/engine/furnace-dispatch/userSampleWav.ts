/**
 * Bridge between a Furnace ADPCM voice's `userSample` (16-bit PCM + rate) and the sample editor,
 * which edits a WAV data URL (`parameters.sampleUrl`). The editor's `bufferToDataUrl` always writes
 * 16-bit PCM WAV at the buffer's own rate, so a Resample edit changes `rate` here and the module's
 * SMP2 rate (C-4 rate) and the chip upload follow it.
 */
import type { FurnaceConfig, FurnaceUserSample } from '@/types/instrument/furnace';
import type { FurnaceModuleSample } from '@/types/tracker';
import type { SampleSlicing } from '@/types/beatSlicer';
import { parseWavToAudioBuffer } from '@/utils/audio/wavParser';
import { resample } from '@/lib/export/neogeo/neoGeoCompose';
import { DIV_INS_ADPCMA, DIV_INS_ADPCMB, resolveInsType } from '@/lib/export/FurnaceInstrumentEncoder';
import { furnaceSamplePcm } from '@/lib/furnace/furnaceSampleDecode';

/** YM2610 ADPCM-A plays every voice at a fixed 8 MHz / 432; the note does not change the rate. */
export const YM2610_ADPCMA_RATE = 8_000_000 / 432;

const WAV_HEADER = 44;

function base64Of(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Mono 16-bit PCM WAV data URL of a user sample, at the sample's own rate. */
export function userSampleToWavDataUrl(sample: FurnaceUserSample): string {
  const dataSize = sample.data.length * 2;
  const wav = new Uint8Array(WAV_HEADER + dataSize);
  const v = new DataView(wav.buffer);
  const tag = (o: number, t: string) => { for (let i = 0; i < 4; i++) wav[o + i] = t.charCodeAt(i); };
  const rate = Math.round(sample.rate);
  tag(0, 'RIFF'); v.setUint32(4, 36 + dataSize, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, dataSize, true);
  for (let i = 0; i < sample.data.length; i++) v.setInt16(WAV_HEADER + i * 2, sample.data[i], true);
  return `data:audio/wav;base64,${base64Of(wav)}`;
}

/** The sample editor's WAV data URL (16-bit PCM, any channel count) as a mono user sample: channel 0, the WAV's rate. */
export function userSampleFromWavDataUrl(url: string, name: string): FurnaceUserSample {
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const v = new DataView(bytes.buffer);
  if (bytes.length < WAV_HEADER || v.getUint16(34, true) !== 16) throw new Error('The edited sample is not 16-bit PCM WAV');
  const channels = v.getUint16(22, true);
  const frames = Math.floor(v.getUint32(40, true) / (2 * channels));
  const data = new Int16Array(frames);
  for (let i = 0; i < frames; i++) data[i] = v.getInt16(WAV_HEADER + i * 2 * channels, true);
  return { name, data, rate: v.getUint32(24, true) };
}

/**
 * The user sample after a sample editor change (the editor's InstrumentConfig update on its Sampler view):
 * a new WAV (`parameters.sampleUrl`) replaces data and rate, new beat slicer slices / sliceConfig on
 * `sample` replace the saved ones, and the rest stays. Undefined when neither changed (nothing to save).
 */
export function userSampleWithEdit(
  prev: FurnaceUserSample, update: { parameters?: unknown; sample?: SampleSlicing },
): FurnaceUserSample | undefined {
  const url = (update.parameters as { sampleUrl?: unknown } | undefined)?.sampleUrl;
  const audio = typeof url === 'string' ? userSampleFromWavDataUrl(url, prev.name) : undefined;
  const s = update.sample;
  const slicing = !!s && (s.slices !== prev.slices || s.sliceConfig !== prev.sliceConfig);
  if (!audio && !slicing) return undefined;
  return { ...prev, ...audio, ...(slicing ? { slices: s.slices, sliceConfig: s.sliceConfig } : {}) };
}

/**
 * A WAV file (8/16/24/32-bit PCM, any channel count) as a mono 16-bit user sample: channel 0 at the
 * WAV's own rate. The one loader for an ADPCM voice's sample (instrument editor Load Sample and the
 * MCP set_instrument_sample tool). The chip codec (ADPCM-A / ADPCM-B) runs in the WASM at upload.
 */
export function userSampleFromWavFile(wav: ArrayBuffer, name: string, divInsType?: number): FurnaceUserSample {
  const audio = parseWavToAudioBuffer(wav);
  const floats = audio.getChannelData(0);
  const data = Int16Array.from(floats, (x) => Math.max(-32768, Math.min(32767, Math.round(x * 32767))));
  // ADPCM-A has no pitch: a WAV left at 44.1 kHz would play 2.4 times slower and lower, so store it at the chip rate.
  if (divInsType === DIV_INS_ADPCMA && Math.round(audio.sampleRate) !== Math.round(YM2610_ADPCMA_RATE)) {
    return { name, data: resample(data, audio.sampleRate, YM2610_ADPCMA_RATE), rate: Math.round(YM2610_ADPCMA_RATE) };
  }
  return { name, data, rate: audio.sampleRate };
}

/** True for a module sample the sample editor can edit: raw 8-bit or 16-bit PCM (compressed depths hold codec bytes). */
export function isEditableModuleSample(s: FurnaceModuleSample): boolean {
  return s.data instanceof Int16Array || s.data instanceof Int8Array;
}

/**
 * A module sample as the editor's mono 16-bit user sample (8-bit PCM scaled by 256; ADPCM-A / ADPCM-B decoded
 * read-only, ADPCM-A at its fixed chip rate). Undefined for a codec with no decoder.
 */
export function moduleSampleToUserSample(s: FurnaceModuleSample): FurnaceUserSample | undefined {
  const pcm = isEditableModuleSample(s) ? s.data as Int16Array | Int8Array
    : furnaceSamplePcm({ data: s.data, depth: s.depth, length: s.samples ?? s.data.length * 2 });
  if (!pcm) return undefined;
  const data = pcm instanceof Int16Array ? pcm : Int16Array.from(pcm, (v) => v * 256);
  const rate = s.depth === 5 ? Math.round(YM2610_ADPCMA_RATE) : s.rate;
  return { name: s.name, data, rate, slices: s.slices, sliceConfig: s.sliceConfig };
}

/**
 * The module sample after an edit: the edited PCM at 16 bit and the edited rate; the loop points stay when
 * they still fit inside the edited length, else the sample plays without a loop.
 */
export function moduleSampleWithEdit(prev: FurnaceModuleSample, edited: FurnaceUserSample): FurnaceModuleSample {
  // Codec bytes (ADPCM-A / ADPCM-B) are never overwritten with PCM: only the slice marks are saved.
  // shortcut: an audio edit (trim, normalize...) on a codec sample is dropped; re-encode here if that is wanted.
  if (!isEditableModuleSample(prev)) return { ...prev, slices: edited.slices, sliceConfig: edited.sliceConfig };
  const frames = edited.data.length;
  const keepLoop = prev.loopStart >= 0 && prev.loopEnd > prev.loopStart && prev.loopEnd <= frames;
  return {
    ...prev,
    data: edited.data,
    rate: edited.rate,
    slices: edited.slices,
    sliceConfig: edited.sliceConfig,
    depth: 16,
    samples: frames,
    loopStart: keepLoop ? prev.loopStart : -1,
    loopEnd: keepLoop ? prev.loopEnd : -1,
  };
}

/**
 * The PCM a Furnace voice plays, as a user sample: its own `userSample`; else the one sample of a
 * single-sample kit (a slice of a sample-chip voice, buildFurnaceSlicedInstruments); else for a module
 * voice that plays a sample (ADPCM-A / ADPCM-B, or any type with `amiga.useSample`, as FurnaceEditor
 * shows the module sample editor) the module sample its `amiga.initSample` names (`useFormatStore.furnaceSamples`).
 * Same precedence as the live synth and the .fur export (`fileSampleIndex`). Undefined when there is none,
 * for a note-map drum kit (many samples), or when its codec has no decoder. The beat slicer's Furnace slice path reads this.
 */
export function furnaceVoicePcm(
  furnace: FurnaceConfig | undefined, moduleSamples: readonly FurnaceModuleSample[] | null | undefined,
): FurnaceUserSample | undefined {
  if (!furnace) return undefined;
  if (furnace.userSample) return furnace.userSample;
  if (furnace.userSamples?.length) return furnace.userSamples.length === 1 && !furnace.amiga?.useNoteMap ? furnace.userSamples[0] : undefined;
  const type = resolveInsType(furnace);
  // VERA (chipType 24) is excluded as in FurnaceEditor: its amiga block is not a sample voice.
  const playsSample = type === DIV_INS_ADPCMA || type === DIV_INS_ADPCMB || (furnace.chipType !== 24 && !!furnace.amiga?.useSample);
  if (!playsSample) return undefined;
  const sample = moduleSamples?.[furnace.amiga?.initSample ?? -1];
  return sample && sample.data.length > 0 ? moduleSampleToUserSample(sample) : undefined;
}
