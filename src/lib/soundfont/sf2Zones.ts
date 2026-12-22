/**
 * SoundFont 2 zones: read the key and velocity zones of a preset, write zone edits back into the
 * file, and take one zone's sample out. File work only: the edited bytes go to FluidSynth, which plays them.
 *
 * Layout (SoundFont 2.04 specification): RIFF sfbk { LIST INFO, LIST sdta { smpl }, LIST pdta { phdr pbag pmod
 * pgen inst ibag imod igen shdr } }. A preset zone names an instrument, an instrument zone names a sample.
 * Zone edits are written as generators of the instrument zone; the sample headers are never changed.
 */

const GEN = {
  startOffset: 0, endOffset: 1, loopStartOffset: 2, loopEndOffset: 3, startCoarse: 4, endCoarse: 12,
  instrument: 41, keyRange: 43, velRange: 44, loopStartCoarse: 45, loopEndCoarse: 50,
  coarseTune: 51, fineTune: 52, sampleId: 53, sampleModes: 54, rootKey: 58,
} as const;
const COARSE = 32768;

export type Sf2LoopMode = 'none' | 'sustain' | 'always';
/** sampleModes generator: 0 no loop, 1 loop always, 3 loop while the key is held then play to the end. */
const LOOP_MODE_VALUE: Record<Sf2LoopMode, number> = { none: 0, always: 1, sustain: 3 };

interface Chunk { id: string; data: Uint8Array }
interface List { type: string; chunks: Chunk[] }
interface SampleHeader { name: string; start: number; end: number; loopStart: number; loopEnd: number; sampleRate: number; pitch: number; correction: number; rom: boolean }
type Generators = Map<number, number>; // operator -> raw unsigned 16 bit amount, in file order

export interface Sf2 {
  lists: List[];
  presets: Array<{ bank: number; program: number; name: string; bag: number; bagEnd: number }>;
  samples: SampleHeader[];
}

export interface Sf2Zone {
  /** Index of the instrument zone in the file: the key of its edit. */
  id: number;
  sampleId: number;
  sampleName: string;
  /** Range as the preset plays it: the instrument zone inside its preset zone. */
  keyLow: number; keyHigh: number; velLow: number; velHigh: number;
  rootKey: number;
  semitones: number;
  cents: number;
  loopMode: Sf2LoopMode;
  /** Sample frames from the start of the zone's sample. */
  loopStart: number; loopEnd: number;
  length: number;
  sampleRate: number;
  /** First frame of the zone's sample in the file's sample data. */
  sampleStart: number;
}

export type Sf2ZoneEdit = Partial<Pick<Sf2Zone, 'sampleId' | 'keyLow' | 'keyHigh' | 'velLow' | 'velHigh' | 'rootKey' | 'semitones' | 'cents' | 'loopMode' | 'loopStart' | 'loopEnd'>>;
/** Edits by instrument zone index (a string key, as it is saved with the song). */
export type Sf2ZoneEdits = Record<string, Sf2ZoneEdit>;

const text = (b: Uint8Array, at: number, n: number): string => {
  let s = '';
  for (let i = at; i < at + n && b[i] !== 0; i++) s += String.fromCharCode(b[i]);
  return s.trim();
};
const u16 = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);
const u32 = (b: Uint8Array, at: number): number => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const s16 = (v: number): number => (v << 16) >> 16;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(v)));

function chunksOf(b: Uint8Array, at: number, end: number): Chunk[] {
  const out: Chunk[] = [];
  while (at + 8 <= end) {
    const size = u32(b, at + 4);
    if (at + 8 + size > end) throw new Error('SoundFont: a chunk runs past the end of the file');
    out.push({ id: text(b, at, 4), data: b.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size & 1);
  }
  return out;
}

const chunk = (sf: Sf2, list: string, id: string): Uint8Array => {
  const data = sf.lists.find((l) => l.type === list)?.chunks.find((c) => c.id === id)?.data;
  if (!data) throw new Error(`SoundFont: no ${id} chunk`);
  return data;
};

/** Read the chunk tree, the preset list and the sample headers. The sample data is not copied. */
export function parseSf2(bytes: Uint8Array): Sf2 {
  if (text(bytes, 0, 4) !== 'RIFF' || text(bytes, 8, 4) !== 'sfbk') throw new Error('Not a SoundFont 2 file');
  const lists = chunksOf(bytes, 12, Math.min(bytes.length, 8 + u32(bytes, 4)))
    .filter((c) => c.id === 'LIST')
    .map((c) => ({ type: text(c.data, 0, 4), chunks: chunksOf(c.data, 4, c.data.length) }));
  const sf: Sf2 = { lists, presets: [], samples: [] };
  const phdr = chunk(sf, 'pdta', 'phdr');
  // The last record of every pdta table is a terminator that only closes the one before it
  for (let i = 0; i + 1 < phdr.length / 38; i++) {
    const at = i * 38;
    sf.presets.push({ name: text(phdr, at, 20), program: u16(phdr, at + 20), bank: u16(phdr, at + 22), bag: u16(phdr, at + 24), bagEnd: u16(phdr, at + 62) });
  }
  const shdr = chunk(sf, 'pdta', 'shdr');
  for (let i = 0; i + 1 < shdr.length / 46; i++) {
    const at = i * 46;
    sf.samples.push({
      name: text(shdr, at, 20), start: u32(shdr, at + 20), end: u32(shdr, at + 24), loopStart: u32(shdr, at + 28), loopEnd: u32(shdr, at + 32),
      sampleRate: u32(shdr, at + 36), pitch: shdr[at + 40], correction: (shdr[at + 41] << 24) >> 24, rom: (u16(shdr, at + 44) & 0x8000) !== 0,
    });
  }
  return sf;
}

/** The generators of bag n of a bag/generator chunk pair. */
function generators(bags: Uint8Array, gens: Uint8Array, n: number): Generators {
  const out: Generators = new Map();
  for (let g = u16(bags, n * 4); g < u16(bags, (n + 1) * 4); g++) out.set(u16(gens, g * 4), u16(gens, g * 4 + 2));
  return out;
}

const range = (g: Generators, global: Generators | null, op: number): [number, number] => {
  const v = g.get(op) ?? global?.get(op);
  return v === undefined ? [0, 127] : [v & 0xff, v >> 8];
};

/** Instrument zone index range [first, end) of instrument n. */
const instrumentBags = (sf: Sf2, n: number): [number, number] => {
  const inst = chunk(sf, 'pdta', 'inst');
  return [u16(inst, n * 22 + 20), u16(inst, (n + 1) * 22 + 20)];
};

/** One zone from its generators (with the instrument's global zone behind them). */
function zoneOf(sf: Sf2, id: number, g: Generators, global: Generators | null): Sf2Zone | null {
  const sampleId = g.get(GEN.sampleId);
  const sample = sampleId === undefined ? undefined : sf.samples[sampleId];
  if (sampleId === undefined || !sample) return null;
  const get = (op: number): number => s16(g.get(op) ?? global?.get(op) ?? 0);
  const start = sample.start + get(GEN.startOffset) + COARSE * get(GEN.startCoarse);
  const end = sample.end + get(GEN.endOffset) + COARSE * get(GEN.endCoarse);
  const length = Math.max(0, end - start);
  const root = g.get(GEN.rootKey) ?? global?.get(GEN.rootKey);
  const mode = (g.get(GEN.sampleModes) ?? global?.get(GEN.sampleModes) ?? 0) & 3;
  const [keyLow, keyHigh] = range(g, global, GEN.keyRange);
  const [velLow, velHigh] = range(g, global, GEN.velRange);
  return {
    id, sampleId, sampleName: sample.name, keyLow, keyHigh, velLow, velHigh,
    // 0xFFFF (-1) and anything above 127 mean "use the pitch of the sample header"
    rootKey: root !== undefined && root <= 127 ? root : Math.min(127, sample.pitch),
    semitones: get(GEN.coarseTune), cents: get(GEN.fineTune),
    loopMode: mode === 1 ? 'always' : mode === 3 ? 'sustain' : 'none',
    loopStart: clamp(sample.loopStart + get(GEN.loopStartOffset) + COARSE * get(GEN.loopStartCoarse) - start, 0, length),
    loopEnd: clamp(sample.loopEnd + get(GEN.loopEndOffset) + COARSE * get(GEN.loopEndCoarse) - start, 0, length),
    length, sampleRate: sample.sampleRate, sampleStart: start,
  };
}

/**
 * The zones of one preset. A zone whose range does not meet its preset zone never plays and is left out;
 * overlapping zones are all returned (they sound together).
 */
export function sf2Zones(sf: Sf2, bank: number, program: number): Sf2Zone[] {
  const preset = sf.presets.find((p) => p.bank === bank && p.program === program);
  if (!preset) return [];
  const pbag = chunk(sf, 'pdta', 'pbag'), pgen = chunk(sf, 'pdta', 'pgen');
  const ibag = chunk(sf, 'pdta', 'ibag'), igen = chunk(sf, 'pdta', 'igen');
  const out: Sf2Zone[] = [];
  let presetGlobal: Generators | null = null;
  for (let pb = preset.bag; pb < preset.bagEnd; pb++) {
    const pg = generators(pbag, pgen, pb);
    const instrument = pg.get(GEN.instrument);
    if (instrument === undefined) { if (pb === preset.bag) presetGlobal = pg; continue; }
    const [pKeyLow, pKeyHigh] = range(pg, presetGlobal, GEN.keyRange);
    const [pVelLow, pVelHigh] = range(pg, presetGlobal, GEN.velRange);
    const [first, end] = instrumentBags(sf, instrument);
    let global: Generators | null = null;
    for (let ib = first; ib < end; ib++) {
      const g = generators(ibag, igen, ib);
      if (!g.has(GEN.sampleId)) { if (ib === first) global = g; continue; }
      const zone = zoneOf(sf, ib, g, global);
      if (!zone) continue;
      zone.keyLow = Math.max(zone.keyLow, pKeyLow); zone.keyHigh = Math.min(zone.keyHigh, pKeyHigh);
      zone.velLow = Math.max(zone.velLow, pVelLow); zone.velHigh = Math.min(zone.velHigh, pVelHigh);
      if (zone.keyLow <= zone.keyHigh && zone.velLow <= zone.velHigh) out.push(zone);
    }
  }
  return out;
}

/** Samples a zone can use (ROM samples have no data in the file). */
export const sf2SampleOptions = (sf: Sf2): Array<{ id: number; name: string }> =>
  sf.samples.map((s, id) => ({ id, name: s.name })).filter((s) => !sf.samples[s.id].rom);

/**
 * The same SoundFont with the edits written into its instrument zones. Values are clamped to what the format
 * holds: keys and velocities 0 to 127 with the high end never below the low end, loop points inside the sample.
 * Only the two zone tables are rebuilt; an edit of a zone that does not exist is ignored.
 */
export function withSf2ZoneEdits(sf: Sf2, edits: Sf2ZoneEdits): Sf2 {
  const ibag = chunk(sf, 'pdta', 'ibag'), igen = chunk(sf, 'pdta', 'igen'), inst = chunk(sf, 'pdta', 'inst');
  const bagCount = ibag.length / 4 - 1;
  const globalOf = new Map<number, number>(); // zone -> first zone of its instrument
  for (let n = 0; n + 1 < inst.length / 22; n++) {
    const [first, end] = instrumentBags(sf, n);
    for (let b = first; b < end; b++) globalOf.set(b, first);
  }
  const newBags = new Uint8Array(ibag.length);
  const out: number[] = [];
  for (let b = 0; b < bagCount; b++) {
    newBags.set(ibag.subarray(b * 4, b * 4 + 4), b * 4);
    newBags[b * 4] = (out.length / 4) & 0xff; newBags[b * 4 + 1] = (out.length / 4) >> 8;
    const g = generators(ibag, igen, b);
    const edit = edits[String(b)];
    if (edit && g.has(GEN.sampleId)) {
      const first = globalOf.get(b);
      const globalGens = first !== undefined && first !== b ? generators(ibag, igen, first) : null;
      const global = globalGens && !globalGens.has(GEN.sampleId) ? globalGens : null;
      if (edit.sampleId !== undefined && sf.samples[edit.sampleId] && !sf.samples[edit.sampleId].rom) {
        g.set(GEN.sampleId, edit.sampleId);
        // Address offsets belong to the old sample: the new one starts from its own header
        for (const op of [GEN.startOffset, GEN.endOffset, GEN.startCoarse, GEN.endCoarse, GEN.loopStartOffset, GEN.loopEndOffset, GEN.loopStartCoarse, GEN.loopEndCoarse]) g.set(op, 0);
      }
      const now = zoneOf(sf, b, g, global);
      if (now) {
        const [kl, kh] = range(g, global, GEN.keyRange), [vl, vh] = range(g, global, GEN.velRange);
        const setRange = (op: number, lo: number, hi: number, a: number | undefined, z: number | undefined): void => {
          if (a === undefined && z === undefined) return;
          const low = clamp(a ?? lo, 0, 127);
          g.set(op, low | (Math.max(low, clamp(z ?? hi, 0, 127)) << 8));
        };
        setRange(GEN.keyRange, kl, kh, edit.keyLow, edit.keyHigh);
        setRange(GEN.velRange, vl, vh, edit.velLow, edit.velHigh);
        if (edit.rootKey !== undefined) g.set(GEN.rootKey, clamp(edit.rootKey, 0, 127));
        if (edit.semitones !== undefined) g.set(GEN.coarseTune, clamp(edit.semitones, -120, 120) & 0xffff);
        if (edit.cents !== undefined) g.set(GEN.fineTune, clamp(edit.cents, -99, 99) & 0xffff);
        if (edit.loopMode !== undefined) g.set(GEN.sampleModes, LOOP_MODE_VALUE[edit.loopMode]);
        if (edit.loopStart !== undefined || edit.loopEnd !== undefined) {
          const sample = sf.samples[now.sampleId];
          const zoneStart = now.sampleStart;
          const loopStart = clamp(edit.loopStart ?? now.loopStart, 0, now.length);
          const loopEnd = Math.max(loopStart, clamp(edit.loopEnd ?? now.loopEnd, 0, now.length));
          const put = (fine: number, coarse: number, offset: number): void => {
            const c = Math.trunc(offset / COARSE);
            g.set(coarse, c & 0xffff); g.set(fine, (offset - c * COARSE) & 0xffff);
          };
          put(GEN.loopStartOffset, GEN.loopStartCoarse, zoneStart + loopStart - sample.loopStart);
          put(GEN.loopEndOffset, GEN.loopEndCoarse, zoneStart + loopEnd - sample.loopEnd);
        }
      }
    }
    // The format wants the key range first, the velocity range next and the sample last
    const ordered = ([GEN.keyRange, GEN.velRange] as number[]).filter((op) => g.has(op))
      .concat([...g.keys()].filter((op) => op !== GEN.keyRange && op !== GEN.velRange && op !== GEN.sampleId))
      .concat(g.has(GEN.sampleId) ? [GEN.sampleId] : []);
    for (const op of ordered) { const v = g.get(op) ?? 0; out.push(op & 0xff, op >> 8, v & 0xff, v >> 8); }
  }
  // Terminators: the last bag points at the last (empty) generator
  newBags.set(ibag.subarray(bagCount * 4), bagCount * 4);
  newBags[bagCount * 4] = (out.length / 4) & 0xff; newBags[bagCount * 4 + 1] = (out.length / 4) >> 8;
  out.push(0, 0, 0, 0);
  if (out.length / 4 > 0xffff) throw new Error('SoundFont: too many zone values for this file format');
  const swap = (c: Chunk): Chunk => (c.id === 'ibag' ? { id: c.id, data: newBags } : c.id === 'igen' ? { id: c.id, data: Uint8Array.from(out) } : c);
  return { ...sf, lists: sf.lists.map((l) => (l.type === 'pdta' ? { type: l.type, chunks: l.chunks.map(swap) } : l)) };
}

/** Write the chunk tree as a .sf2 file. */
export function serializeSf2(sf: Sf2): Uint8Array {
  const padded = (n: number): number => n + (n & 1);
  const listSize = (l: List): number => 4 + l.chunks.reduce((n, c) => n + 8 + padded(c.data.length), 0);
  const total = 12 + sf.lists.reduce((n, l) => n + 8 + listSize(l), 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let at = 0;
  const tag = (s: string): void => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); at += 4; };
  const size = (n: number): void => { view.setUint32(at, n, true); at += 4; };
  tag('RIFF'); size(total - 8); tag('sfbk');
  for (const l of sf.lists) {
    tag('LIST'); size(listSize(l)); tag(l.type);
    for (const c of l.chunks) { tag(c.id); size(c.data.length); out.set(c.data, at); at += padded(c.data.length); }
  }
  return out;
}

/** The file with the edits applied, in the form FluidSynth loads. */
export const applySf2ZoneEdits = (bytes: Uint8Array, edits: Sf2ZoneEdits): Uint8Array => serializeSf2(withSf2ZoneEdits(parseSf2(bytes), edits));

export interface ExtractedZone {
  name: string;
  /** The zone's own 16 bit sample data, as stored in the file. */
  pcm: Int16Array;
  sampleRate: number;
  /** Key the sample plays unchanged at, with the zone's whole semitones of tuning folded in. */
  rootKey: number;
  /** Tuning left over, in cents (-50 to 50). */
  cents: number;
  loop: { start: number; end: number } | null;
}

/** One zone's sample with its root key, tuning and loop. shortcut: the 16 bit data only, the optional 24 bit low bytes (sm24) are left out. */
export function extractSf2Zone(sf: Sf2, zone: Sf2Zone): ExtractedZone {
  const sample = sf.samples[zone.sampleId];
  const smpl = chunk(sf, 'sdta', 'smpl');
  const first = Math.max(0, Math.min(zone.sampleStart, smpl.length / 2));
  const frames = Math.max(0, Math.min(zone.length, smpl.length / 2 - first));
  const pcm = new Int16Array(smpl.slice(first * 2, (first + frames) * 2).buffer);
  const total = zone.semitones * 100 + zone.cents + sample.correction;
  const whole = Math.round(total / 100);
  return {
    name: zone.sampleName, pcm, sampleRate: zone.sampleRate,
    // A zone tuned n semitones up sounds like a sample whose root lies n semitones lower
    rootKey: clamp(zone.rootKey - whole, 0, 127), cents: total - whole * 100,
    loop: zone.loopMode !== 'none' && zone.loopEnd > zone.loopStart ? { start: zone.loopStart, end: Math.min(zone.loopEnd, frames) } : null,
  };
}
