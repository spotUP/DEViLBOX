/**
 * SIDWizardParser.ts - SID-Wizard work files (.swm).
 *
 * The sidwizard wasm runs SID-Wizard's own SID-Maker (6502 code, assembled
 * from third-party/sid-wizard) and returns the PSID it would save. That PSID
 * goes through SIDParser, so C64SIDEngine plays SID-Wizard's own player.
 * The bundle is fetched from public/sidwizard/ and kept for the session
 * (same pattern as AyletWasmExtractor).
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { parseSIDFile } from './SIDParser';

interface SIDWizardWasmModule {
  _malloc(n: number): number;
  _free(p: number): void;
  _swm_to_sid(p: number, n: number): number;
  _swm_result_ptr(): number;
  HEAPU8: Uint8Array;
}

let wasmModule: SIDWizardWasmModule | null = null;
let wasmLoading: Promise<SIDWizardWasmModule> | null = null;

async function getModule(): Promise<SIDWizardWasmModule> {
  if (wasmModule) return wasmModule;
  if (wasmLoading) return wasmLoading;
  wasmLoading = (async () => {
    const baseUrl = import.meta.env.BASE_URL || '/';
    const [jsText, wasmBinary] = await Promise.all([
      fetch(`${baseUrl}sidwizard/SIDWizard.js`).then((r) => r.text()),
      fetch(`${baseUrl}sidwizard/SIDWizard.wasm`).then((r) => r.arrayBuffer()),
    ]);
    const factory = new Function(jsText + '; return createSIDWizard;')() as
      (opts?: Record<string, unknown>) => Promise<SIDWizardWasmModule>;
    const m = await factory({ wasmBinary, print: () => {}, printErr: () => {} });
    wasmModule = m;
    return m;
  })();
  try {
    return await wasmLoading;
  } catch (err) {
    wasmLoading = null;
    throw err;
  }
}

/** A .swm is a C64 PRG file with "SWM1" after the 2-byte load address. */
export function isSIDWizardFile(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 6) return false;
  const d = new Uint8Array(buffer, 2, 4);
  return d[0] === 0x53 && d[1] === 0x57 && d[2] === 0x4d && d[3] === 0x31;
}

/** The PSID SID-Wizard's SID-Maker writes for this .swm (byte-identical to its own export). */
export async function swmToPsid(buffer: ArrayBuffer): Promise<Uint8Array> {
  const m = await getModule();
  const src = new Uint8Array(buffer);
  const p = m._malloc(src.length);
  try {
    m.HEAPU8.set(src, p);
    const len = m._swm_to_sid(p, src.length);
    if (len <= 0) throw new Error(`SID-Wizard export failed (code ${len})`);
    const out = m._swm_result_ptr();
    return m.HEAPU8.slice(out, out + len);
  } finally {
    m._free(p);
  }
}

export async function parseSIDWizardFile(buffer: ArrayBuffer, filename: string): Promise<TrackerSong> {
  const psid = await swmToPsid(buffer);
  return parseSIDFile(psid.buffer as ArrayBuffer, filename);
}
