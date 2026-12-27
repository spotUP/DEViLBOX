/**
 * AmigaUtils.ts — Shared utilities for Amiga tracker format parsers
 *
 * Period table, note mapping, WAV encoding for raw Amiga PCM samples.
 * Used by OktalyzerParser, MEDParser, DigiBoosterParser.
 */

import type { InstrumentConfig } from '@/types/instrument';
import { periodToPtNote } from '@/lib/amiga/periodNotes';

// ── Amiga period -> note ───────────────────────────────────────────────
// One table for every Amiga reader and writer: src/lib/amiga/periodNotes.ts
// (ProTracker naming, note 13 = C-1 = 856).

/**
 * An Amiga period as an index into ProTracker's three octaves (1 = C-1 ...
 * 36 = B-3), nearest match, clamped to that range; 0 for no period.
 */
export function periodToNoteIndex(period: number): number {
  if (period === 0) return 0;
  return periodToPtNote(period) - 12;
}

/**
 * ProTracker index (1 = C-1) to tracker note (13 = C-1).
 */
export function amigaNoteToXM(amigaNote: number): number {
  if (amigaNote === 0) return 0;
  return amigaNote + 12;
}

// ── 8-bit signed → WAV ArrayBuffer ───────────────────────────────────────

// Chrome also rejects WAV files with sample rates below ~3000 Hz.
// Amiga synthesis waveforms at period 856 play at ~2072 Hz — too low.
// Upsample by an integer factor so rate * factor >= MIN_WAV_RATE.
const MIN_WAV_RATE = 8000;
const upsampleFactorFor = (rate: number): number => (rate > 0 && rate < MIN_WAV_RATE ? Math.ceil(MIN_WAV_RATE / rate) : 1);

/**
 * The WAV of a sample with only the sample's own frames, at its own rate. pcm8ToWAV puts frames in between below
 * 8000 Hz for the browser's decoder, but sampleRate and the loop points keep counting the sample's own frames, so
 * every reader that takes WAV frames as sample bytes goes through here. Any other WAV (an edited or enhanced
 * sample at another rate, another encoding) comes back as it is.
 */
export function ownFramesWav(wav: ArrayBuffer, sampleRate: number | undefined): ArrayBuffer {
  const factor = upsampleFactorFor(sampleRate ?? 0);
  if (!sampleRate || factor === 1 || wav.byteLength < 44) return wav;
  const view = new DataView(wav);
  const isOurs = view.getUint32(0) === 0x52494646 && view.getUint32(36) === 0x64617461 // 'RIFF', 'data'
    && view.getUint16(22, true) === 1 && view.getUint16(34, true) === 16
    && Math.abs(view.getUint32(24, true) - sampleRate * factor) < factor; // the header holds whole Hz
  if (!isOurs) return wav;
  const frames = Math.ceil(Math.min(view.getUint32(40, true), wav.byteLength - 44) / 2 / factor);
  const own = new ArrayBuffer(44 + frames * 2);
  new Uint8Array(own).set(new Uint8Array(wav, 0, 44));
  const out = new DataView(own);
  out.setUint32(4, own.byteLength - 8, true);
  out.setUint32(24, sampleRate, true);
  out.setUint32(28, sampleRate * 2, true);
  out.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) out.setInt16(44 + i * 2, view.getInt16(44 + i * factor * 2, true), true);
  return own;
}

/** The song with ownFramesWav applied to its samples; the same object when no sample needs it. */
export function withOwnSampleFrames<T extends { instruments?: InstrumentConfig[] }>(song: T): T {
  const instruments = song.instruments?.map((inst) => {
    const wav = inst?.sample?.audioBuffer;
    if (!inst?.sample || !wav) return inst;
    const own = ownFramesWav(wav, inst.sample.sampleRate);
    return own === wav ? inst : { ...inst, sample: { ...inst.sample, audioBuffer: own } };
  });
  return instruments?.some((inst, i) => inst !== song.instruments![i]) ? { ...song, instruments } : song;
}

/**
 * Create a WAV ArrayBuffer from raw 8-bit signed Amiga PCM data.
 * @param pcm     - Raw 8-bit signed PCM bytes
 * @param rate    - Sample rate in Hz (default 8287 Hz = Amiga C-3)
 * @param loopStart - Loop start frame (0 = no loop)
 * @param loopEnd   - Loop end frame (0 = no loop)
 */
export function pcm8ToWAV(
  pcm: Uint8Array,
  rate: number = 8287,
  _loopStart: number = 0,
  _loopEnd: number = 0
): ArrayBuffer {
  // Chrome's decodeAudioData rejects WAV files shorter than ~128 samples.
  // For short looping waveforms (e.g. IS20 synth instruments), repeat the
  // waveform data to reach the minimum. This is semantically correct for
  // looping samples and harmless for one-shots.
  const MIN_SAMPLES = 512;
  const upsampleFactor = upsampleFactorFor(rate);
  if (upsampleFactor > 1) {
    const upLen = pcm.length * upsampleFactor;
    const upPcm = new Uint8Array(upLen);
    for (let i = 0; i < pcm.length; i++) {
      // Signed bytes: between -1 (0xff) and 1 lies 0, not 128.
      const a = (pcm[i] << 24) >> 24;
      const b = (pcm[(i + 1) % pcm.length] << 24) >> 24;
      for (let k = 0; k < upsampleFactor; k++) {
        upPcm[i * upsampleFactor + k] = Math.round(a + (b - a) * (k / upsampleFactor)) & 0xff;
      }
    }
    return pcm8ToWAV(upPcm, rate * upsampleFactor, _loopStart * upsampleFactor, _loopEnd * upsampleFactor);
  }
  const srcLen = pcm.length;
  if (srcLen === 0) {
    // Return a minimal valid silent WAV — browsers reject 0-sample WAVs
    const silentBuf = new ArrayBuffer(44 + MIN_SAMPLES * 2);
    const sv = new DataView(silentBuf);
    writeStr(sv, 0, 'RIFF');
    sv.setUint32(4, silentBuf.byteLength - 8, true);
    writeStr(sv, 8, 'WAVE');
    writeStr(sv, 12, 'fmt ');
    sv.setUint32(16, 16, true);
    sv.setUint16(20, 1, true);
    sv.setUint16(22, 1, true);
    sv.setUint32(24, rate, true);
    sv.setUint32(28, rate * 2, true);
    sv.setUint16(32, 2, true);
    sv.setUint16(34, 16, true);
    writeStr(sv, 36, 'data');
    sv.setUint32(40, MIN_SAMPLES * 2, true);
    return silentBuf;
  }
  const numSamples = srcLen < MIN_SAMPLES
    ? Math.ceil(MIN_SAMPLES / srcLen) * srcLen
    : srcLen;

  const dataSize = numSamples * 2;   // 16-bit output
  const fileSize = 44 + dataSize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);

  // RIFF header
  writeStr(view, 0, 'RIFF');
  view.setUint32(4, fileSize - 8, true);
  writeStr(view, 8, 'WAVE');

  // fmt chunk
  writeStr(view, 12, 'fmt ');
  view.setUint32(16, 16, true);   // chunk size
  view.setUint16(20, 1, true);    // PCM
  view.setUint16(22, 1, true);    // mono
  view.setUint32(24, rate, true); // sample rate
  view.setUint32(28, rate * 2, true); // byte rate
  view.setUint16(32, 2, true);    // block align
  view.setUint16(34, 16, true);   // bit depth

  // data chunk
  writeStr(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // Convert 8-bit signed (two's complement) → 16-bit signed.
  // Padding: a looping waveform repeats to the minimum length (the loop plays it again anyway); a one-shot is
  // padded with silence. Repeating a one-shot played it again after its end, so a key on a 179-word drum hit
  // sounded 1.4 times and rang 2.7 dB hot (uadeSamplerKeys.test.ts, Jeroen Tel stormlord title.jt).
  const looped = _loopEnd > _loopStart && _loopEnd > 2;
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    if (!looped && i >= srcLen) { view.setInt16(offset, 0, true); offset += 2; continue; }
    // Reinterpret unsigned byte as signed
    const s8 = (pcm[i % srcLen] < 128) ? pcm[i % srcLen] : pcm[i % srcLen] - 256;
    view.setInt16(offset, s8 * 256, true);
    offset += 2;
  }

  return buf;
}

function writeStr(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Create a Sampler InstrumentConfig from raw 8-bit Amiga PCM data.
 * `ft2Naming`: see createSamplerInstrumentFromWav.
 */
export function createSamplerInstrument(
  id: number,
  name: string,
  pcm: Uint8Array,
  volume: number,
  sampleRate: number,
  loopStart: number,
  loopEnd: number,
  ft2Naming = false,
): InstrumentConfig {
  const wavBuf = pcm8ToWAV(pcm, sampleRate, loopStart, loopEnd);
  return createSamplerInstrumentFromWav(id, name, wavBuf, pcm.length, volume, sampleRate, loopStart, loopEnd, 0, ft2Naming);
}

/** Paula's PAL rate at period 428, the C-2 an Amiga sampler instrument sounds at unshifted. */
export const AMIGA_RATE_AT_C2 = 8287;

/** An instrument volume in dB back to a format's 0-64 volume: the inverse of the dB value the importers store (20 log10(v / 64)). */
export function dbToVolume64(db: number): number {
  return Math.round(64 * Math.min(1, 10 ** (db / 20)));
}

/**
 * The instrument shape of createSamplerInstrument for a format whose samples
 * are already a WAV (16-bit or decoded PCM). Every sampler instrument a parser
 * builds goes through here, so the replayer and the exporters read one shape:
 * `sample.audioBuffer` + `sample.url`, loop points in sample frames, volume
 * 0-64 in `metadata.modPlayback.defaultVolume`.
 *
 * Default: an Amiga sample, played by period (ProTracker naming, base C3).
 * `ft2Naming`: a PC tracker's sample (MTM, RTM, C67 PCM ...), whose grid
 * names notes as FT2 / libopenmpt do: grid 49 = C-4 = OpenMPT C-5 = the sample
 * at its own rate, so base C4 and no Amiga period path.
 */
export function createSamplerInstrumentFromWav(
  id: number,
  name: string,
  wavBuf: ArrayBuffer,
  frames: number,
  volume: number,
  sampleRate: number,
  loopStart: number,
  loopEnd: number,
  finetune = 0,
  ft2Naming = false,
): InstrumentConfig {
  const hasLoop = loopEnd > loopStart && loopEnd > 2;

  // Convert WAV to base64 data URL so the sample survives project save/reload.
  // Persistence strips sample.audioBuffer (not JSON-serializable) but keeps
  // sample.url strings, and ToneEngine can load data URLs just like blob URLs.
  const wavBytes = new Uint8Array(wavBuf);
  let binary = '';
  const CHUNK = 8192;
  for (let i = 0; i < wavBytes.length; i += CHUNK) {
    binary += String.fromCharCode(...Array.from(wavBytes.subarray(i, Math.min(i + CHUNK, wavBytes.length))));
  }
  const dataUrl = `data:audio/wav;base64,${btoa(binary)}`;

  return {
    id,
    name: name.replace(/\0/g, '').trim(),
    type: 'sample' as const,
    synthType: 'Sampler' as const,
    effects: [],
    volume: volume > 0 ? 20 * Math.log10(volume / 64) : -60,
    pan: 0,
    sample: {
      audioBuffer: wavBuf,  // Used as fast-path for the current session
      url: dataUrl,         // Survives save/reload via IndexedDB (string is serializable)
      baseNote: ft2Naming ? 'C4' : 'C3',
      detune: 0,
      loop: hasLoop,
      loopType: hasLoop ? 'forward' as const : 'off' as const,
      loopStart: loopStart,
      loopEnd: loopEnd > 0 ? loopEnd : frames,
      sampleRate,
      reverse: false,
      playbackRate: 1.0,
    },
    metadata: {
      modPlayback: {
        usePeriodPlayback: !ft2Naming, // Amiga samples use period-based frequency (not note-name)
        periodMultiplier: 3546895,    // AMIGA_PALFREQUENCY_HALF (PAL: 3546895, NTSC: 3579545)
        finetune,
        defaultVolume: volume,        // Instrument default volume (0-64) for MOD channel init
      },
    },
  } as InstrumentConfig;
}
