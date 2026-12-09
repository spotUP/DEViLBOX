/**
 * SID -> GoatTracker .sng through the C converter in gtultra-wasm
 * (src/sidtosng.c: sid_to_sng / trace_to_sng). TypeScript only calls the wasm.
 */
import type { SidTrace } from './SIDParser';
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

/** A register trace as .sng (synthetic traces in tests; the .sid path traces in C). */
export function traceToSngWith(m: GTUltraModule, trace: SidTrace, name?: string): SidToSng | null {
  const nv = trace.voices.length, nf = trace.voices[0]?.length ?? 0;
  const buf = new Uint8Array(nv * nf * 10);
  trace.voices.forEach((frames, v) => frames.forEach((fr, f) => {
    buf.set([fr.freq & 0xff, fr.freq >> 8, fr.pulse & 0xff, fr.pulse >> 8, fr.control, fr.ad, fr.sr, fr.cutoff, fr.resRoute, fr.modeVol], (v * nf + f) * 10);
  }));
  const f = m.cwrap('trace_to_sng', 'number', ['number', 'number', 'number', 'number', 'number', 'number']);
  return convert(m, buf, name, (p, np, lp) => f(p, nv, nf, trace.clock, np, lp));
}

/** Main-thread entry: load GTUltra, convert the .sid. */
export async function sidToGoatTrackerSng(sid: Uint8Array, name?: string): Promise<SidToSng | null> {
  return sidToSngWith(await loadGTUltraModule(), sid, name);
}
