/**
 * SIDWizardParser.ts - SID-Wizard work files (.swm).
 *
 * The sidwizard wasm runs SID-Wizard's own SID-Maker (6502 code, assembled
 * from third-party/sid-wizard) and returns the PSID it would save. That PSID
 * goes through SIDParser, so C64SIDEngine plays SID-Wizard's own player.
 * The bundle is fetched from public/sidwizard/ and kept for the session
 * (same pattern as AyletWasmExtractor).
 *
 * The grid is SID-Wizard's own data, decoded by the same wasm (swm_decode):
 * one grid pattern per orderlist position of subtune 0, each voice showing the
 * SID-Wizard pattern its orderlist plays there. A grid edit is written into the
 * .swm by the wasm (swm_set_cell + swm_encode) and SID-Maker exports it again,
 * so the PSID that plays is always the edited file's own export.
 *
 * Native editor: SID-Wizard. Cell note = the SWM note value (1..$5F), the
 * mapping SID-Wizard's own XM converter uses (SWMconvert.c: SWM 49 = XM C-4);
 * gate-off ($7E) = note off. Orderlist transposes ($90..$9F) stay in the file
 * and are not added to the cell (docs/FORMAT_TYPED_NOTE_GRID.md).
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { InstrumentConfig } from '@/types/instrument';
import type { Pattern, TrackerCell } from '@/types/tracker';

export interface SIDWizardWasmModule {
  _malloc(n: number): number;
  _free(p: number): void;
  _swm_to_sid(p: number, n: number): number;
  _swm_result_ptr(): number;
  _swm_decode(p: number, n: number): number;
  _swm_set_cell(pattern: number, row: number, note: number, ins: number): number;
  _swm_encode(): number;
  HEAPU8: Uint8Array;
}

/** swm_decode result: orders[voice] = [swm pattern (1-based), transpose]; cells = [note, ins, fx, value] (-1 = absent). */
export interface SwmDecoded {
  orders: [number, number][][];
  patterns: { rows: number; cells: [number, number, number, number][] }[];
  instruments: string[];
  tempo: [number, number];
  frameSpeed: number;
}

/** One grid edit: grid pattern = orderlist position, channel = voice, note/instrument as shown in the grid. */
export interface SwmGridEdit { pattern: number; row: number; channel: number; note: number; instrument: number }

const SWM_GATE_OFF = 0x7e;
const SWM_MAX_NOTE = 0x5f;
const SWM_MAX_INSTRUMENT = 0x3e;

const gridNote = (n: number): number => (n === SWM_GATE_OFF ? 97 : n >= 1 && n <= SWM_MAX_NOTE ? n : 0);
const gridInstrument = (i: number): number => (i >= 1 && i <= SWM_MAX_INSTRUMENT ? i : 0);

function withInput<T>(m: SIDWizardWasmModule, bytes: Uint8Array, fn: (p: number) => T): T {
  const p = m._malloc(bytes.length);
  try {
    m.HEAPU8.set(bytes, p);
    return fn(p);
  } finally {
    m._free(p);
  }
}

const result = (m: SIDWizardWasmModule, len: number): Uint8Array =>
  m.HEAPU8.slice(m._swm_result_ptr(), m._swm_result_ptr() + len);

/** Decode a .swm in the wasm; leaves the wasm holding it for swm_set_cell / swm_encode. */
export function decodeSwm(m: SIDWizardWasmModule, swm: Uint8Array): SwmDecoded {
  const len = withInput(m, swm, (p) => m._swm_decode(p, swm.length));
  if (len <= 0) throw new Error(`SID-Wizard decode failed (code ${len})`);
  return JSON.parse(new TextDecoder().decode(result(m, len))) as SwmDecoded;
}

export function psidOfSwm(m: SIDWizardWasmModule, swm: Uint8Array): Uint8Array {
  const len = withInput(m, swm, (p) => m._swm_to_sid(p, swm.length));
  if (len <= 0) throw new Error(`SID-Wizard export failed (code ${len})`);
  return result(m, len);
}

/**
 * Write grid edits into the .swm. Returns the new file, or null when no edit
 * changes it. A field that still shows what the file holds keeps the file's
 * byte (note-column effects, legato/volume/chord instrument bytes).
 */
export function editSwm(m: SIDWizardWasmModule, swm: Uint8Array, edits: readonly SwmGridEdit[]): Uint8Array | null {
  const d = decodeSwm(m, swm);
  let changed = false;
  for (const e of edits) {
    const entry = d.orders[e.channel]?.[e.pattern];
    const pat = entry ? d.patterns[entry[0] - 1] : undefined;
    const cell = pat?.cells[e.row];
    if (!entry || !cell) continue;
    const note = e.note === gridNote(cell[0]) ? cell[0]
      : e.note === 97 ? SWM_GATE_OFF : e.note >= 0 && e.note <= SWM_MAX_NOTE ? e.note : -1;
    const ins = e.instrument === gridInstrument(Math.max(cell[1], 0)) ? -1
      : e.instrument >= 0 && e.instrument <= SWM_MAX_INSTRUMENT ? e.instrument : -1;
    if (note < 0 || (note === cell[0] && ins < 0)) continue;
    if (m._swm_set_cell(entry[0], e.row, note, ins) === 0) changed = true;
  }
  if (!changed) return null;
  const len = m._swm_encode();
  if (len <= 0) throw new Error(`SID-Wizard encode failed (code ${len})`);
  return result(m, len);
}

function emptyCell(): TrackerCell {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

/** The grid of subtune 0: one pattern per orderlist position, voices side by side. */
function buildGrid(d: SwmDecoded, filename: string): Pattern[] {
  // shortcut: positions line up by index; voices whose patterns differ in length drift apart in the grid
  // (SID-Wizard plays each orderlist on its own), upgrade to per-voice tracks if a song needs it.
  const positions = Math.max(1, ...d.orders.map((o) => o.length));
  const patterns: Pattern[] = [];
  for (let pos = 0; pos < positions; pos++) {
    const voices = d.orders.map((o) => {
      const pat = o[pos] ? d.patterns[o[pos][0] - 1] : undefined;
      return (pat?.cells ?? []).map((c) => ({ ...emptyCell(), note: gridNote(c[0]), instrument: gridInstrument(c[1]) }));
    });
    const length = Math.max(1, ...voices.map((v) => v.length));
    patterns.push({
      id: `pat-${pos}`,
      name: `Position ${pos}`,
      length,
      channels: voices.map((rows, v) => {
        while (rows.length < length) rows.push(emptyCell());
        return {
          id: `ch-${v}`, name: `Voice ${v + 1}`, shortName: `V${v + 1}`, rows,
          muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
        };
      }),
      importMetadata: {
        sourceFormat: 'SID', sourceFile: filename, importedAt: new Date().toISOString(),
        originalChannelCount: 3, originalPatternCount: d.patterns.length, originalInstrumentCount: d.instruments.length,
      },
    });
  }
  return patterns;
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
  return psidOfSwm(await getModule(), new Uint8Array(buffer));
}

/** The SID-Wizard wasm, loaded once per session. */
export const getSIDWizardModule = (): Promise<SIDWizardWasmModule> => getModule();

export async function parseSIDWizardFile(buffer: ArrayBuffer, filename: string): Promise<TrackerSong> {
  const m = await getModule();
  const swm = new Uint8Array(buffer);
  const psid = psidOfSwm(m, swm);
  const d = decodeSwm(m, swm);
  const patterns = buildGrid(d, filename);
  const instruments: InstrumentConfig[] = d.instruments.map((name, i) => ({
    id: i + 1, name: name.replace(/\0+$/, '').trim(), type: 'synth', synthType: 'C64SID', effects: [], volume: 0, pan: 0,
  }));
  if (instruments.length === 0) {
    instruments.push({ id: 1, name: 'Instrument 1', type: 'synth', synthType: 'C64SID', effects: [], volume: 0, pan: 0 });
  }
  const readStr = (o: number) => String.fromCharCode(...psid.subarray(o, o + 32).filter((c) => c !== 0)).trim();
  // shortcut: rows advance at the first funktempo value; songs that alternate two tempos scroll at the first one
  const speed = Math.max(1, d.tempo[0] & 0x7f) * Math.max(1, d.frameSpeed);
  return {
    name: readStr(22) || filename.replace(/\.swm$/i, ''),
    author: readStr(54) || undefined,
    format: 'SID',
    patterns,
    instruments,
    songPositions: patterns.map((_, i) => i),
    songLength: patterns.length,
    restartPosition: 0,
    numChannels: 3,
    initialSpeed: speed,
    initialBPM: 125 * Math.max(1, d.frameSpeed),
    c64SidFileData: psid,
    sidWizardFileData: buffer.slice(0),
  };
}
