/**
 * Sonix sidecars with the store's edits applied: the one place an edited instrument becomes
 * the `.instr` / `.ss` bytes the Sonix WASM loads (memfs sidecars) and the SMUS export writes.
 *
 * The WASM plays sampled sounds from the `.ss` sidecar, not from the store sample, so a sample
 * edit must be written into the `.ss` bytes before the engine loads them. A `.ss` holds one
 * copy of the sample per octave (octave k is lengthOfOctaveOne * 2^k bytes, octaves stored
 * startOctave..endOctave back to back after a 62-byte header). The parser shows one octave
 * (parseSonixSampleFile); an edit of it rebuilds every octave from the edited PCM.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import {
  isSonixSynthInstr, isSonixSampledInstr, parseSonixSampleFile, SONIX_SAMPLED_VOLUME_OFFSET,
  SONIX_SAMPLED_PERIOD_OFFSET, SONIX_SAMPLED_EG_LEVEL_OFFSET, SONIX_SAMPLED_EG_RATE_OFFSET, type SonixSampledParams,
} from '@lib/import/formats/IffSmusParser';
import { readSonixSynthParams, serializeSonixSynthInstr } from '@engine/sonix/sonixInstrument';
import { samplePcm8 } from '@lib/export/chipRamSamplePatch';

const SS_HEADER_SIZE = 0x3E;

/** Lowercase file name without folder or extension (how the parser pairs a sidecar with an INS1 name). */
export function sonixSidecarBaseKey(pathOrName: string): string {
  const file = pathOrName.split('/').pop() ?? pathOrName;
  const dot = file.lastIndexOf('.');
  return (dot > 0 ? file.slice(0, dot) : file).toLowerCase();
}

/** The octave parseSonixSampleFile shows (same rule). */
function shownOctave(start: number, end: number): number {
  return start === end || start >= 8 ? start : Math.round((start + end) / 2);
}

/**
 * Rebuild a `.ss` from an edited sample of its shown octave. Every octave is resampled from the
 * edited PCM (nearest sample), the header's length and one-shot length rewritten, the rest of the
 * header kept. Loop: Sonix loops from the one-shot length to the end of the octave; no loop = one-shot
 * length equals the octave length.
 */
export function serializeSonixSampleFile(
  orig: Uint8Array, pcm: Int8Array, loopStart: number, loopEnd: number,
): Uint8Array {
  const start = orig[4];
  const end = Math.max(start, orig[5]);
  const shown = shownOctave(start, end);
  const scale = 1 << shown;
  const len1 = Math.max(1, Math.floor(pcm.length / scale));
  const loop1 = loopEnd > loopStart && loopStart > 0 ? Math.min(len1, Math.floor(loopStart / scale)) : len1;
  let total = 0;
  for (let k = start; k <= end; k++) total += len1 << k;
  const out = new Uint8Array(SS_HEADER_SIZE + total);
  out.set(orig.subarray(0, SS_HEADER_SIZE));
  out[0] = (len1 >> 8) & 0xFF; out[1] = len1 & 0xFF;
  out[2] = (loop1 >> 8) & 0xFF; out[3] = loop1 & 0xFF;
  out[5] = end;
  let off = SS_HEADER_SIZE;
  for (let k = start; k <= end; k++) {
    const n = len1 << k;
    const step = Math.pow(2, shown - k); // source samples per output sample
    for (let j = 0; j < n; j++) out[off + j] = pcm[Math.min(pcm.length - 1, Math.floor(j * step))] & 0xFF;
    off += n;
  }
  return out;
}

/** The `.ss` bytes for a Sampler instrument, or the original bytes when its sample and loop are unchanged. */
function editedSampleFile(orig: Uint8Array, inst: InstrumentConfig): Uint8Array {
  const parsed = parseSonixSampleFile(orig);
  const pcm = samplePcm8(inst.sample);
  if (!parsed || !pcm) return orig;
  const loopOn = inst.sample?.loop ?? false;
  const loopStart = loopOn ? (inst.sample?.loopStart ?? 0) : 0;
  const loopEnd = loopOn ? (inst.sample?.loopEnd ?? 0) : 0;
  const same = pcm.length === parsed.pcm.length
    && loopStart === parsed.loopStart && (loopEnd > loopStart) === (parsed.loopEnd > parsed.loopStart)
    && pcm.every((v, i) => (v & 0xFF) === parsed.pcm[i]);
  return same ? orig : serializeSonixSampleFile(orig, pcm, loopStart, loopEnd);
}

/**
 * The SampledSound `.instr` with the store volume (dB, 0 = full) written into its u16BE volume
 * (0-255) field; the original bytes when the volume rounds to the stored value.
 */
function editedSampledInstr(orig: Uint8Array, inst: InstrumentConfig): Uint8Array {
  const v = Math.max(0, Math.min(255, Math.round(255 * Math.pow(10, (inst.volume ?? 0) / 20))));
  const writes: Array<[number, number]> = [[SONIX_SAMPLED_VOLUME_OFFSET, v]];
  const sampled = (inst.parameters as { sonixSampled?: SonixSampledParams } | undefined)?.sonixSampled;
  if (sampled) {
    for (let j = 0; j < 4; j++) {
      writes.push([SONIX_SAMPLED_EG_LEVEL_OFFSET + 2 * j, sampled.egLevels[j]]);
      writes.push([SONIX_SAMPLED_EG_RATE_OFFSET + 2 * j, sampled.egRates[j]]);
    }
  }
  let out = orig;
  const put = (at: number, bytes: number[]) => {
    if (bytes.every((b, k) => orig[at + k] === b)) return;
    if (out === orig) out = orig.slice();
    bytes.forEach((b, k) => { out[at + k] = b; });
  };
  for (const [at, raw] of writes) {
    const val = Math.max(0, Math.min(0xFFFF, Math.round(raw ?? 0)));
    put(at, [val >> 8, val & 0xFF]);
  }
  // Period is q24.8 at 0x20: write the integer part, keep the original fraction byte.
  if (sampled) {
    const p = Math.max(0, Math.min(0xFFFFFF, Math.round(sampled.basePeriod)));
    put(SONIX_SAMPLED_PERIOD_OFFSET, [(p >> 16) & 0xFF, (p >> 8) & 0xFF, p & 0xFF]);
  }
  return out;
}

/**
 * Apply the instruments' edits to the Sonix sidecars: an edited SonixSynth re-serializes its
 * `.instr`, an edited Sampler rebuilds its `.ss` and writes its volume into its `.instr`; everything else is copied byte-for-byte, so an
 * unedited song loads and exports identical bytes. Instruments pair with sidecars by name.
 */
export function applyStoreEditsToSonixSidecars(
  sidecars: Array<{ path: string; data: ArrayBuffer }>,
  instruments: InstrumentConfig[],
): Array<{ path: string; data: ArrayBuffer }> {
  const byName = new Map<string, InstrumentConfig>();
  for (const inst of instruments) {
    const key = (inst.name || '').toLowerCase();
    if (!byName.has(key)) byName.set(key, inst);
  }
  return sidecars.map(({ path, data }) => {
    const bytes = new Uint8Array(data);
    const inst = byName.get(sonixSidecarBaseKey(path));
    let out: Uint8Array = bytes;
    if (inst?.synthType === 'SonixSynth' && /\.instr$/i.test(path) && isSonixSynthInstr(bytes)) {
      const params = readSonixSynthParams(inst);
      if (params) out = serializeSonixSynthInstr(bytes, params);
    } else if (inst?.synthType === 'Sampler' && /\.ss$/i.test(path)) {
      out = editedSampleFile(bytes, inst);
    } else if (inst?.synthType === 'Sampler' && /\.instr$/i.test(path) && isSonixSampledInstr(bytes)) {
      out = editedSampledInstr(bytes, inst);
    }
    return { path, data: out === bytes ? data : out.slice().buffer as ArrayBuffer };
  });
}
