/**
 * The FastTracker 2 instrument body: note-to-sample map, two envelopes, auto-vibrato and fadeout.
 *
 * The same 208 bytes sit at offset 33 of an .xm instrument header and at offset 66 of an .xi header
 * (ft2_replayer.h xmInsHdr_t, ft2_inst_ed.c xiHdr_t). One reader and one writer serve both files, and
 * patchXmInstruments writes editor changes into a serialized module.
 */
import type { AutoVibrato, EnvelopePoints } from '@typedefs/tracker';

/** Bytes from the sample map to the fadeout. */
export const XM_BODY_SIZE = 208;
/** Where the body starts in an .xm instrument header. */
export const XM_BODY_OFFSET = 33;
export const XM_MAP_SIZE = 96;
export const XM_MAX_ENVELOPE_POINTS = 12;
export const XM_MAX_SAMPLES = 16;

const VIBRATO_TYPES = ['sine', 'square', 'rampDown', 'rampUp'] as const;
const FLAG_ON = 1;
const FLAG_SUSTAIN = 2;
const FLAG_LOOP = 4;

export interface XMInstrumentBody {
  sampleMap: number[];
  volumeEnvelope: EnvelopePoints;
  panningEnvelope: EnvelopePoints;
  autoVibrato: AutoVibrato;
  fadeout: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(v)));

/** Limits as in FT2's sanitizeInstrument. */
export function readXMInstrumentBody(view: DataView, at: number): XMInstrumentBody {
  const u8 = (o: number): number => view.getUint8(at + o);
  const envelope = (points: number, count: number, sustain: number, flags: number, maxValue: number): EnvelopePoints => {
    const n = Math.min(u8(count), XM_MAX_ENVELOPE_POINTS);
    const f = u8(flags);
    const index = (o: number, flag: number): number | null => ((f & flag) && u8(o) < n ? u8(o) : null);
    // A loop needs both ends.
    const loopStart = index(sustain + 1, FLAG_LOOP);
    const loopEnd = index(sustain + 2, FLAG_LOOP);
    return {
      enabled: (f & FLAG_ON) !== 0 && n > 0,
      points: Array.from({ length: n }, (_, i) => ({
        tick: Math.min(view.getUint16(at + points + i * 4, true), 32767),
        value: Math.min(view.getUint16(at + points + i * 4 + 2, true), maxValue),
      })),
      sustainPoint: index(sustain, FLAG_SUSTAIN),
      loopStartPoint: loopEnd === null ? null : loopStart,
      loopEndPoint: loopStart === null ? null : loopEnd,
    };
  };
  return {
    sampleMap: Array.from({ length: XM_MAP_SIZE }, (_, i) => Math.min(u8(i), XM_MAX_SAMPLES - 1)),
    volumeEnvelope: envelope(96, 192, 194, 200, 64),
    panningEnvelope: envelope(144, 193, 197, 201, 63),
    autoVibrato: {
      type: VIBRATO_TYPES[u8(202)] ?? 'sine',
      sweep: u8(203),
      depth: Math.min(u8(204), 0x0f),
      rate: Math.min(u8(205), 0x3f),
    },
    fadeout: view.getUint16(at + 206, true),
  };
}

/** Write the parts of `body` that are set; the bytes of a part left out stay as they are. */
export function writeXMInstrumentBody(body: Partial<XMInstrumentBody>, view: DataView, at: number): void {
  const envelope = (env: EnvelopePoints | undefined, points: number, count: number, sustain: number, flags: number, maxValue: number): void => {
    if (!env) return;
    const pts = env.points.slice(0, XM_MAX_ENVELOPE_POINTS);
    for (let i = 0; i < XM_MAX_ENVELOPE_POINTS; i++) {
      view.setUint16(at + points + i * 4, clamp(pts[i]?.tick ?? 0, 0, 32767), true);
      view.setUint16(at + points + i * 4 + 2, clamp(pts[i]?.value ?? 0, 0, maxValue), true);
    }
    const valid = (p: number | null): p is number => p !== null && p >= 0 && p < pts.length;
    const loops = valid(env.loopStartPoint) && valid(env.loopEndPoint);
    view.setUint8(at + count, pts.length);
    view.setUint8(at + sustain, valid(env.sustainPoint) ? env.sustainPoint : 0);
    view.setUint8(at + sustain + 1, loops ? env.loopStartPoint! : 0);
    view.setUint8(at + sustain + 2, loops ? env.loopEndPoint! : 0);
    view.setUint8(at + flags, (env.enabled && pts.length > 0 ? FLAG_ON : 0) | (valid(env.sustainPoint) ? FLAG_SUSTAIN : 0) | (loops ? FLAG_LOOP : 0));
  };
  if (body.sampleMap?.length) {
    for (let i = 0; i < XM_MAP_SIZE; i++) view.setUint8(at + i, clamp(body.sampleMap[i] ?? 0, 0, XM_MAX_SAMPLES - 1));
  }
  envelope(body.volumeEnvelope, 96, 192, 194, 200, 64);
  envelope(body.panningEnvelope, 144, 193, 197, 201, 63);
  if (body.autoVibrato) {
    view.setUint8(at + 202, Math.max(0, VIBRATO_TYPES.indexOf(body.autoVibrato.type)));
    view.setUint8(at + 203, clamp(body.autoVibrato.sweep, 0, 255));
    view.setUint8(at + 204, clamp(body.autoVibrato.depth, 0, 0x0f));
    view.setUint8(at + 205, clamp(body.autoVibrato.rate, 0, 0x3f));
  }
  if (body.fadeout !== undefined) view.setUint16(at + 206, clamp(body.fadeout, 0, 0xffff), true);
}

/** What a module instrument should hold: body parts to write, or a whole instrument block in place of its own. */
export interface XMInstrumentPatch {
  id: number;
  body?: Partial<XMInstrumentBody>;
  block?: Uint8Array;
}

interface BlockSpan { start: number; end: number; headerSize: number; numSamples: number }

/** The byte span of every instrument in a serialized .xm, and where they end. Null when the bytes are no .xm. */
function instrumentSpans(bytes: Uint8Array): { spans: BlockSpan[]; end: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 336 || String.fromCharCode(...bytes.subarray(0, 17)) !== 'Extended Module: ') return null;
  let at = 60 + view.getUint32(60, true);
  for (let p = view.getUint16(70, true); p > 0; p--) at += view.getUint32(at, true) + view.getUint16(at + 7, true);
  const spans: BlockSpan[] = [];
  for (let i = view.getUint16(72, true); i > 0; i--) {
    const start = at;
    const headerSize = view.getUint32(at, true);
    const numSamples = view.getUint16(at + 27, true);
    const sampleHeaderSize = numSamples > 0 ? view.getUint32(at + 29, true) : 0;
    let data = 0;
    for (let s = 0; s < numSamples; s++) data += view.getUint32(at + headerSize + s * sampleHeaderSize, true);
    at += headerSize + numSamples * sampleHeaderSize + data;
    spans.push({ start, end: at, headerSize, numSamples });
  }
  return { spans, end: at };
}

/** Every instrument body of a serialized .xm, by instrument number; an instrument without samples has none. */
export function readXmInstrumentBodies(data: ArrayBuffer): Map<number, XMInstrumentBody> {
  const bytes = new Uint8Array(data);
  const view = new DataView(data);
  const out = new Map<number, XMInstrumentBody>();
  instrumentSpans(bytes)?.spans.forEach((s, i) => {
    if (s.numSamples > 0 && s.headerSize >= XM_BODY_OFFSET + XM_BODY_SIZE) out.set(i + 1, readXMInstrumentBody(view, s.start + XM_BODY_OFFSET));
  });
  return out;
}

/** `code`: how the file spells it, reversed ('.APS' is OpenMPT's 'SPA.'). */
function songProperty(tail: Uint8Array, code: string): number | null {
  const text = new TextDecoder('latin1').decode(tail);
  const at = text.indexOf(code, Math.max(0, text.indexOf('STPM')));
  if (at < 0 || at + 10 > tail.length) return null;
  return new DataView(tail.buffer, tail.byteOffset + at + 6, 4).getUint32(0, true);
}

/** OpenMPT's MixLevels::CompatibleFT2, the mix mode of a song FastTracker 2 made. */
const MIX_LEVELS_FT2 = 5;
const MIX_LEVELS_COMPATIBLE = 4;

/**
 * The level at which libopenmpt plays a full-scale centred sample at volume 64, read from an .xm the OpenMPT soundlib
 * wrote (its song extension names the pre-amp and the mix mode). The mixer takes pre-amp / 256; FastTracker 2's pan law
 * puts a centred note 3 dB higher. Null for another mix mode or an .xm without the extension.
 */
export function xmVoiceLevel(data: ArrayBuffer): number | null {
  const bytes = new Uint8Array(data);
  const found = instrumentSpans(bytes);
  if (!found) return null;
  const tail = bytes.subarray(found.end);
  const preAmp = songProperty(tail, '.APS');
  const mix = songProperty(tail, '.MMP');
  if (!preAmp || (mix !== MIX_LEVELS_COMPATIBLE && mix !== MIX_LEVELS_FT2)) return null;
  return (preAmp / 256) * (mix === MIX_LEVELS_FT2 ? Math.SQRT2 : 1);
}

/** An instrument without samples (29-byte header). */
const emptyInstrument = (): Uint8Array => { const b = new Uint8Array(29); b[0] = 29; return b; };

/**
 * OpenMPT's 'XTPM' block after the instruments holds one value per instrument and property
 * (InstrumentExtensions.cpp). Added instruments repeat the last value, else every later value is misread.
 */
function growExtensions(tail: Uint8Array, had: number, added: number): Uint8Array[] {
  if (added === 0 || had === 0 || String.fromCharCode(...tail.subarray(0, 4)) !== 'XTPM') return [tail];
  const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  const out: Uint8Array[] = [tail.subarray(0, 4)];
  let at = 4;
  while (at + 6 <= tail.length) {
    const code = view.getUint32(at, true);
    const song = tail[at] === 0x53 && tail[at + 1] === 0x54 && tail[at + 2] === 0x50 && tail[at + 3] === 0x4d; // 'STPM'
    if (song || (code & 0x80808080) || !(code & 0x60606060)) break;
    const size = view.getUint16(at + 4, true);
    const end = at + 6 + size * had;
    if (end > tail.length) break;
    out.push(tail.subarray(at, end));
    for (let i = 0; i < added; i++) out.push(tail.subarray(end - size, end));
    at = end;
  }
  out.push(tail.subarray(at));
  return out;
}

/**
 * Put editor changes into a serialized .xm. A body is written only when it differs from the one the file
 * holds, so a song without changes comes back as the same buffer.
 */
export function patchXmInstruments(data: ArrayBuffer, patches: readonly XMInstrumentPatch[]): ArrayBuffer {
  const bytes = new Uint8Array(data);
  const found = patches.length > 0 ? instrumentSpans(bytes) : null;
  if (!found) return data;
  const blocks: Uint8Array[] = found.spans.map((s) => bytes.subarray(s.start, s.end));
  let changed = false;
  for (const { id, body, block } of patches) {
    if (id < 1 || id > 128) continue;
    if (block) {
      while (blocks.length < id) blocks.push(emptyInstrument());
      const old = blocks[id - 1];
      if (old.length === block.length && old.every((b, i) => b === block[i])) continue;
      blocks[id - 1] = block;
      changed = true;
      continue;
    }
    const span = found.spans[id - 1];
    if (!body || !span || span.numSamples === 0 || span.headerSize < XM_BODY_OFFSET + XM_BODY_SIZE) continue;
    const next = blocks[id - 1].slice();
    const view = new DataView(next.buffer);
    const before = JSON.stringify(readXMInstrumentBody(view, XM_BODY_OFFSET));
    writeXMInstrumentBody(body, view, XM_BODY_OFFSET);
    if (JSON.stringify(readXMInstrumentBody(view, XM_BODY_OFFSET)) === before) continue;
    blocks[id - 1] = next;
    changed = true;
  }
  if (!changed) return data;
  const firstInstrument = found.spans[0]?.start ?? found.end;
  const head = bytes.slice(0, firstInstrument);
  new DataView(head.buffer).setUint16(72, blocks.length, true);
  const tail = growExtensions(bytes.subarray(found.end), found.spans.length, blocks.length - found.spans.length);
  const parts = [head, ...blocks, ...tail];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out.buffer;
}
