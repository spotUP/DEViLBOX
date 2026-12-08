/**
 * JochenHippelSTInstrument.ts - one Hippel ST instrument (volume sequence + the sound
 * sequence it names) read from and written into a playback image.
 *
 * A volume sequence is the Hippel/CoSo one: [volume speed, sound sequence (s8),
 * vibrato speed (s8), vibrato depth, vibrato delay, volume bytes...] ending in $E1..$E7
 * (or $E0 + loop offset). The sound sequence is the CoSo frequency sequence, so the
 * instrument has the HippelCoSoConfig shape and the CoSo editor edits it.
 * Layout: JochenHippelSTModule.ts (raw TFMX: 64-byte slots; COSO: pointer tables).
 */
import type { HippelCoSoConfig } from '@/types/instrument/exotic';
import { cosoSndSeqCommandLen } from './HippelCoSoParser';
import { decodeHstModule, encodeHstModule, hstHeader, type HstModule } from './JochenHippelSTModule';

const SEQ_SIZE = 64;
const VOL_HEADER = 5;

export type HippelStInstrumentConfig = Pick<HippelCoSoConfig, 'fseq' | 'vseq' | 'volSpeed' | 'vibSpeed' | 'vibDepth' | 'vibDelay'>;

const s8 = (v: number) => (v << 24) >> 24;
const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;

/** A sequence region and the [start, end) of sequence `i` inside it (end = the region's next sequence or its end). */
interface Slot { region: Uint8Array; start: number; end: number }

function slot(m: HstModule, kind: 'snd' | 'vol', i: number): Slot | null {
  const s = m.song;
  if (s.kind === 'raw') {
    const seqs = kind === 'snd' ? s.sndSeqs : s.volSeqs;
    return i >= 0 && i < seqs.length ? { region: seqs[i], start: 0, end: SEQ_SIZE } : null;
  }
  const h = hstHeader(m);
  const count = (kind === 'snd' ? u16(h, 4) : u16(h, 6)) + 1;
  if (i < 0 || i >= count) return null;
  const region = kind === 'snd' ? s.sndRegion : s.volRegion;
  const base = u32(s.head, kind === 'snd' ? 4 : 8);
  const ptr = (n: number) => (s.longPointers ? u32(region, n * 4) : u16(region, n * 2)) - base;
  const start = ptr(i);
  // Sequences follow each other in pointer order; the next higher pointer bounds this one.
  let end = region.length;
  for (let n = 0; n < count; n++) { const p = ptr(n); if (p > start && p < end) end = p; }
  return start >= 0 && start < region.length ? { region, start, end } : null;
}

/** Volume bytes up to and including the end command ($E1..$E7, or $E0 and its loop offset). */
function readVseq(b: Uint8Array, from: number, to: number): number[] {
  const out: number[] = [];
  for (let o = from; o < to; o++) {
    out.push(s8(b[o]));
    if (b[o] >= 0xe1 && b[o] <= 0xe7) break;
    if (b[o] === 0xe0) { if (o + 1 < to) out.push(s8(b[o + 1])); break; }
  }
  return out;
}

/** Sound-sequence commands, read whole, up to and including $E1 or $E0 (loop). */
function readFseq(b: Uint8Array, from: number, to: number): number[] {
  const out: number[] = [];
  for (let o = from; o < to;) {
    const c = b[o];
    const n = cosoSndSeqCommandLen(c);
    for (let k = 0; k < n && o + k < to; k++) out.push(s8(b[o + k]));
    o += n;
    if (c === 0xe1 || c === 0xe0) break;
  }
  return out;
}

/** Instrument `index` (volume sequence, 0-based) of the image, or null when the image has none. */
export function readHstInstrument(image: ArrayBuffer | Uint8Array, index: number): HippelStInstrumentConfig | null {
  let m: HstModule;
  try { m = decodeHstModule(image instanceof Uint8Array ? image : new Uint8Array(image)); } catch { return null; }
  const v = slot(m, 'vol', index);
  if (!v || v.end - v.start < VOL_HEADER) return null;
  const b = v.region, o = v.start;
  const snd = slot(m, 'snd', s8(b[o + 1]));
  return {
    volSpeed: b[o], vibSpeed: s8(b[o + 2]), vibDepth: b[o + 3], vibDelay: b[o + 4],
    vseq: readVseq(b, o + VOL_HEADER, v.end),
    fseq: snd ? readFseq(snd.region, snd.start, snd.end) : [],
  };
}

/** Write `bytes` into a slot. shortcut: a sequence never grows past its slot (cut there); a sequence relocator would lift that. */
function put(s: Slot, bytes: readonly number[]): void {
  const n = Math.min(bytes.length, s.end - s.start);
  for (let k = 0; k < n; k++) s.region[s.start + k] = bytes[k] & 0xff;
}

/** A new image with instrument `index` (and the sound sequence it names) set to `cfg`; null when the image has no such instrument. */
export function writeHstInstrument(image: ArrayBuffer | Uint8Array, index: number, cfg: HippelStInstrumentConfig): ArrayBuffer | null {
  let m: HstModule;
  try { m = decodeHstModule(new Uint8Array(image instanceof Uint8Array ? image : new Uint8Array(image)).slice()); } catch { return null; }
  const v = slot(m, 'vol', index);
  if (!v || v.end - v.start < VOL_HEADER) return null;
  const sndIndex = s8(v.region[v.start + 1]);
  put(v, [cfg.volSpeed, sndIndex, cfg.vibSpeed, cfg.vibDepth, cfg.vibDelay, ...cfg.vseq]);
  const snd = slot(m, 'snd', sndIndex);
  if (snd) put(snd, cfg.fseq);
  const out = encodeHstModule(m);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
}
