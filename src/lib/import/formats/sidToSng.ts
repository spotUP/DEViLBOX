/**
 * SID -> GoatTracker .sng through the C converter in gtultra-wasm
 * (src/sidtosng.c: sid_to_sng / trace_to_sng). TypeScript only calls the wasm.
 */
import type { SidTrace, VoiceFrame } from './SIDParser';
import { loadGTUltraModule, type GTUltraModule } from '@/engine/gtultra/gtUltraModule';

export interface SidToSng {
  sng: Uint8Array;
  framesPerRow: number;
  /** Trace frame that GT replay frame 0 reproduces. */
  frameOffset: number;
  rows: number;
  noteCount: number;
  instrumentCount: number;
  /** Longest program length (frames) that fit the tables, and whether instruments fell back to shared programs. */
  programFrames: number;
  sharedPrograms: boolean;
  ntsc: boolean;
}

function convert(m: GTUltraModule, input: Uint8Array, name: string | undefined, call: (inPtr: number, namePtr: number, lenPtr: number) => number): SidToSng | null {
  const inPtr = m._malloc(Math.max(1, input.length));
  m.heap().set(input, inPtr);
  let namePtr = 0;
  if (name !== undefined) {
    namePtr = m._malloc(name.length + 1);
    const h = m.heap();
    for (let i = 0; i < name.length; i++) h[namePtr + i] = name.charCodeAt(i) & 0xff;
    h[namePtr + name.length] = 0;
  }
  const lenPtr = m._malloc(4);
  try {
    const out = call(inPtr, namePtr, lenPtr);
    if (!out) return null;
    const h = m.heap();
    const n = new DataView(h.buffer).getInt32(lenPtr, true);
    const sng = h.slice(out, out + n);
    m._free(out);
    const ip = m.cwrap('sid_to_sng_info', 'number', [])();
    const info = new Int32Array(m.heap().slice(ip, ip + 32).buffer);
    return {
      sng, framesPerRow: info[0], frameOffset: info[1], rows: info[2], noteCount: info[3],
      instrumentCount: info[4], programFrames: info[5], sharedPrograms: info[6] !== 0, ntsc: info[7] !== 0,
    };
  } finally {
    m._free(inPtr); m._free(lenPtr);
    if (namePtr) m._free(namePtr);
  }
}

/** A .sid (PSID/RSID) as .sng. Null when the tune cannot be traced or has no notes. name undefined = "Imported SID". */
export function sidToSngWith(m: GTUltraModule, sid: Uint8Array, name?: string): SidToSng | null {
  const f = m.cwrap('sid_to_sng', 'number', ['number', 'number', 'number', 'number', 'number', 'number']);
  return convert(m, sid, name, (p, np, lp) => f(p, sid.length, -1, 0, np, lp));
}

/** The trace_to_sng input layout: [voice][frame] records of 10 bytes. */
function packTrace(trace: Pick<SidTrace, 'voices'>): { buf: Uint8Array; nv: number; nf: number } {
  const nv = trace.voices.length, nf = trace.voices[0]?.length ?? 0;
  const buf = new Uint8Array(nv * nf * 10);
  trace.voices.forEach((frames, v) => frames.forEach((fr, f) => {
    buf.set([fr.freq & 0xff, fr.freq >> 8, fr.pulse & 0xff, fr.pulse >> 8, fr.control, fr.ad, fr.sr, fr.cutoff, fr.resRoute, fr.modeVol], (v * nf + f) * 10);
  }));
  return { buf, nv, nf };
}

/** A register trace as .sng (synthetic traces in tests; the .sid path traces in C). */
export function traceToSngWith(m: GTUltraModule, trace: SidTrace, name?: string): SidToSng | null {
  const { buf, nv, nf } = packTrace(trace);
  const f = m.cwrap('trace_to_sng', 'number', ['number', 'number', 'number', 'number', 'number', 'number']);
  return convert(m, buf, name, (p, np, lp) => f(p, nv, nf, trace.clock, np, lp));
}

/** Call a wasm export that takes (input, len-or-args..., outLen) and returns a malloc'd buffer; copy it out and free. */
function callBuffer(m: GTUltraModule, input: Uint8Array, call: (inPtr: number, lenPtr: number) => number): Uint8Array | null {
  const inPtr = m._malloc(Math.max(1, input.length));
  m.heap().set(input, inPtr);
  const lenPtr = m._malloc(4);
  try {
    const out = call(inPtr, lenPtr);
    if (!out) return null;
    const h = m.heap();
    const r = h.slice(out, out + new DataView(h.buffer).getInt32(lenPtr, true));
    m._free(out);
    return r;
  } finally {
    m._free(inPtr); m._free(lenPtr);
  }
}

/** The C register trace of a .sid (sid_trace_dump): voices [voice][frame], raw chip registers per frame. */
export function sidTraceDumpWith(m: GTUltraModule, sid: Uint8Array): { voices: VoiceFrame[][]; chipRegs: Uint8Array[]; clock: number; chips: number; frames: number } | null {
  const f = m.cwrap('sid_trace_dump', 'number', ['number', 'number', 'number']);
  const b = callBuffer(m, sid, (p, lp) => f(p, sid.length, lp));
  if (!b) return null;
  const hdr = new DataView(b.buffer);
  const frames = hdr.getInt32(0, true), nv = hdr.getInt32(4, true), clock = hdr.getInt32(8, true), chips = hdr.getInt32(12, true);
  const voices: VoiceFrame[][] = Array.from({ length: nv }, () => []);
  let o = 16;
  for (let fr = 0; fr < frames; fr++) for (let v = 0; v < nv; v++, o += 10) {
    voices[v].push({ freq: b[o] | (b[o + 1] << 8), pulse: b[o + 2] | (b[o + 3] << 8), control: b[o + 4], ad: b[o + 5], sr: b[o + 6], cutoff: b[o + 7], resRoute: b[o + 8], modeVol: b[o + 9] });
  }
  const chipRegs = Array.from({ length: frames }, (_, fr) => b.slice(o + fr * chips * 32, o + (fr + 1) * chips * 32));
  return { voices, chipRegs, clock, chips, frames };
}

/** One decoded note of the C decoder (sidtosng.c segmentNotes + inferInstruments). */
export interface SidDecodedNote {
  voice: number; start: number;
  /** Gate-off frame; null = held to the trace end. */
  end: number | null;
  note: number; instrument: number; ad: number; sr: number;
  /** Union of the waveform bits (tri 1, saw 2, pulse 4, noise 8) the note's program plays. */
  waves: number;
  ringSync: number; pulseStart: number; toFilter: boolean; filterMode: number; resonance: number;
  /** Filter cutoff high byte at the note start. */
  cutoff: number; restrike: boolean;
}

export interface SidDecode { framesPerRow: number; origin: number; frames: number; notes: SidDecodedNote[] }

function readDecode(b: Uint8Array | null): SidDecode | null {
  if (!b) return null;
  const a = new Int32Array(b.buffer, 0, b.length >> 2);
  const notes: SidDecodedNote[] = [];
  for (let i = 0, o = 4; i < a[3]; i++, o += 15) {
    notes.push({
      voice: a[o], start: a[o + 1], end: a[o + 2] < 0 ? null : a[o + 2], note: a[o + 3], instrument: a[o + 4],
      ad: a[o + 5], sr: a[o + 6], waves: a[o + 7], ringSync: a[o + 8], pulseStart: a[o + 9],
      toFilter: a[o + 10] !== 0, filterMode: a[o + 11], resonance: a[o + 12], cutoff: a[o + 13], restrike: a[o + 14] !== 0,
    });
  }
  return { framesPerRow: a[0], origin: a[1], frames: a[2], notes };
}

/** The .sid's notes on the fitted row grid, decoded in C (sid_decode_notes). Null when the tune cannot be traced. */
export function sidDecodeNotesWith(m: GTUltraModule, sid: Uint8Array): SidDecode | null {
  const f = m.cwrap('sid_decode_notes', 'number', ['number', 'number', 'number']);
  return readDecode(callBuffer(m, sid, (p, lp) => f(p, sid.length, lp)));
}

/**
 * Exact notes of a Rob Hubbard driver tune, read from its song data in C
 * (sid_hubbard.c): track/pattern bytes, 8-byte instrument records, the
 * driver's speed and release rules. Null when the tune is not that driver or
 * the subsong is a sound effect; the caller then uses the register trace.
 */
export function sidHubbardDecodeWith(m: GTUltraModule, sid: Uint8Array, subsong = 0, frames = 0): SidDecode | null {
  const f = m.cwrap('sid_hubbard_decode', 'number', ['number', 'number', 'number', 'number', 'number']);
  return readDecode(callBuffer(m, sid, (p, lp) => f(p, sid.length, subsong, frames, lp)));
}

/**
 * Exact notes of a JCH NewPlayer V20 tune, read from its song data in C
 * (sid_jch.c): orderlists, sequences, 8-byte instruments, wave table and the
 * player's speed/funktempo and hard-restart timing. Null when the player code
 * does not match; the caller then uses the register trace.
 */
export function sidJchDecodeWith(m: GTUltraModule, sid: Uint8Array, subsong = 0, frames = 0): SidDecode | null {
  const f = m.cwrap('sid_jch_decode', 'number', ['number', 'number', 'number', 'number', 'number']);
  return readDecode(callBuffer(m, sid, (p, lp) => f(p, sid.length, subsong, frames, lp)));
}

/** sidDecodeNotesWith for a register trace (synthetic traces in tests). */
export function traceDecodeNotesWith(m: GTUltraModule, trace: SidTrace): SidDecode | null {
  const { buf, nv, nf } = packTrace(trace);
  const f = m.cwrap('trace_decode_notes', 'number', ['number', 'number', 'number', 'number', 'number']);
  return readDecode(callBuffer(m, buf, (p, lp) => f(p, nv, nf, trace.clock, lp)));
}

/** Main-thread entry: load GTUltra, convert the .sid. */
export async function sidToGoatTrackerSng(sid: Uint8Array, name?: string): Promise<SidToSng | null> {
  return sidToSngWith(await loadGTUltraModule(), sid, name);
}
