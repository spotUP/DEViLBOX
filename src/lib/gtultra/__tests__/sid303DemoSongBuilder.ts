// Shared builder for the SID 303 mode demo songs (sid303DevilFishSong.test.ts, sid303ScreamsSong.test.ts): same
// headless GoatTracker WASM path as sid303AcidSong.test.ts. Per section: one 303 set on channel 1 playing the acid
// line twice (on A, then on F), the SID drum kit on channel 2, channel 3 silent. The song is tagged 8580.
import { expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSid303, compileSidDrumKit, SID303_GATETIMER, SID_DRUM_GATETIMER, sid303KnobRows, sid303LiveEnvelope, sid303Names, sid303Step, SID303_KNOB_COMMAND, type Sid303Config, type Sid303Rows } from '../sid303';

const DIR = join(__dirname, '../../../../public/gtultra');
export const SONG_DIR = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test');
export const TEMPO = 6, SR = 48000, FRAME = SR / 50;
export interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: unknown[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

export async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

const A1 = 21, G2 = 31, A2 = 33, C3 = 36, E3 = 40, G3 = 43, A3 = 45;
type Step = [note: number, accent: 0 | 1, slide: 0 | 1]; // slide = glide in from the previous note
// The acid test line (sid303AcidSong.test.ts), then the same line on F.
const HALF: Step[] = [[A1, 0, 0], [A2, 0, 0], [A1, 0, 0], [A2, 1, 0], [A3, 0, 1], [A1, 0, 0], [G2, 0, 0], [A2, 1, 0], [A1, 0, 0], [A3, 0, 0], [A2, 0, 0], [G3, 1, 0], [A2, 0, 1], [A1, 0, 0]];
const LINE: Step[] = [...HALF, [C3, 0, 0], [A3, 1, 0], ...HALF, [E3, 0, 0], [G3, 1, 0]];
export const LINES: Step[][] = [LINE, LINE.map(([n, a, s]) => [n - 4, a, s])];
export const ROWS = LINE.length;

// Kit voices used (compileSidDrumKit indices): kick, hat, hat tick, hat soft, clap. Kick on 1 and 3, clap on 2 and 4 on
// channel 2; the hats on channel 3. On one channel every hat hard-restarted the kick and clap after one row (owner: "drums
// sound cut off").
const KIT_USED = [0, 1, 2, 3, 6];
const drum = (r: number) => (r % 8 === 0 ? 0 : r % 8 === 4 ? 4 : -1);
const hat = (r: number) => (r % 4 === 2 ? 1 : r === ROWS - 1 ? 3 : r % 2 ? 2 : -1);

export interface DemoSection { name: string; cfg: Sid303Config }

/** Flat set where the player runs the envelope, baked (303L) where sid303LiveEnvelope has no law for the config. */
export const flatCfg = (cfg: Sid303Config): Sid303Config => ({ ...cfg, flat: sid303LiveEnvelope({ ...cfg, flat: true }) !== null });
/** Flat copy of a demo (owner 2026-12-16: one SID 303 set, section changes by knob commands): the sections the knob
 *  commands can voice. Dropped: no live law (acid rise / riseFall / wah), or the same knob snapshot as an earlier
 *  section (the difference is in a non-live feature: Soft Attack, Sweep Speed, saw/pulse, tail or accent resonance). */
export function flatSections(sections: DemoSection[]): DemoSection[] {
  const seen = new Set<string>();
  return sections.filter(s => {
    const rows = sid303KnobRows(s.cfg);
    const key = JSON.stringify(rows);
    if (!rows || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(s => ({ ...s, cfg: flatCfg(s.cfg) }));
}
export const flatSongPath = (path: string) => path.replace(/\.sng$/, ' flat.sng');

/** What the app does on song load for a flat set (syncSid303LiveEnvelopes): hand the player the knob envelope of its 4 slots. */
export function pushLiveEnvelope(c: M['cwrap'], firstSlot: number, cfg: Sid303Config): void {
  const live = sid303LiveEnvelope(cfg);
  if (!live) return;
  const set = c('gt_set_live_envelope', null, ['number', 'number', 'number', 'number', 'number', 'number', 'number', 'number']);
  for (let i = 0; i < 4; i++) set(firstSlot + i, 1, i & 1, live.depth, live.accentDepth, live.decayFrames, live.accentDecayFrames, live.fm);
}

/** Name 1 of every SID 303 set in the engine's song, read back from the instrument records (name at +10). */
export function sid303SetNames(m: M, c: M['cwrap']): string[] {
  const ip = c('gt_get_instrument_ptr', 'number', ['number']);
  return Array.from({ length: 63 }, (_, i) => String.fromCharCode(...m.HEAPU8.subarray(ip(i + 1) + 10, ip(i + 1) + 26)).replace(/\0.*$/, ''))
    .filter(n => /^303[LF] [0-9A-F]{8}/.test(n)); // first slot of a set only; slot 3 may be "303L Slide"
}

/** Builds the song in a fresh engine; positions 2 * s and 2 * s + 1 are section s. `oneSet`: one flat set (section 0's
 *  knobs) for the whole song, and command B on row 0 of each section sets that section's knobs (sid303KnobRows). */
export async function buildDemoSong(title: string, sections: DemoSection[], oneSet = false): Promise<{ m: M; c: M['cwrap']; bytes: Uint8Array }> {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, 1);
  c('gt_set_song_name', null, ['string'])(title);
  c('gt_set_author_name', null, ['string'])('DEViLBOX');
  c('gt_set_copyright', null, ['string'])('8580'); // the loader reads this tag to pick the 8580
  const setT = c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
  const next = [1, 1, 1, 1];
  const tables = new Map<string, number>(); // identical programs share their table rows
  const put = (t: number, r: Sid303Rows | null) => {
    if (!r) return 0;
    const key = `${t} ${JSON.stringify(r)}`;
    const known = tables.get(key);
    if (known) return known;
    const start = next[t];
    r.left.forEach((l, i) => setT(t, start - 1 + i, l, r.right[i]));
    next[t] += r.left.length;
    tables.set(key, start);
    return start;
  };
  const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
  let nextIns = 1;
  const addIns = (v: { ad: number; sr: number; firstwave: number; wave: Sid303Rows; filter: Sid303Rows | null }, pulse: Sid303Rows | null, name: string, gatetimer: number) => {
    const ins = nextIns++;
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(ins, v.ad >> 4, v.ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(ins, v.sr >> 4, v.sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(ins, v.firstwave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(ins, gatetimer);
    tp(ins, 0, put(0, v.wave)); tp(ins, 1, put(1, pulse)); tp(ins, 2, put(2, v.filter));
    c('gt_set_instrument_name', null, ['number', 'string'])(ins, name);
    return ins;
  };
  // The SID has one filter: the kit plays unfiltered so it never takes the sweep from the 303 (sid303AcidSong.test.ts).
  const kitAll = compileSidDrumKit();
  const kit = KIT_USED.map(i => addIns({ ...kitAll[i], filter: null }, kitAll[i].pulse, kitAll[i].name, SID_DRUM_GATETIMER));
  const cell = c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number']);
  const len = c('gt_set_pattern_length', null, ['number', 'number']);
  const order = c('gt_insert_order', null, ['number', 'number', 'number', 'number']);
  // Patterns 0-5 stay empty (sid303AcidSong.test.ts). 6 = kick and clap, 7 = hats, 8+ = 303 lines.
  len(6, ROWS); len(7, ROWS);
  for (let r = 0; r < ROWS; r++) {
    const d = drum(r);
    cell(6, r, d >= 0 ? 0x60 + 36 : 0xbd, d >= 0 ? kit[d] : 0, 0, 0);
    const h = hat(r);
    cell(7, r, h >= 0 ? 0x60 + 36 : 0xbd, h >= 0 ? kit[h] : 0, 0, 0);
  }
  cell(6, ROWS, 0xff, 0, 0, 0); cell(7, ROWS, 0xff, 0, 0, 0);
  let pos = 0;
  const sets: Array<[number, Sid303Config]> = [];
  const addSet = (cfg: Sid303Config) => {
    const patch = compileSid303(cfg, 1, 1); // 8580, filter on voice 1
    const speedPtr = put(3, { left: [patch.slideSpeed >> 8], right: [patch.slideSpeed & 0xff] });
    const names = sid303Names(cfg, 0);
    const slots = patch.voices.map((v, i) => addIns(v, patch.pulse, names[i], SID303_GATETIMER));
    slots.forEach(i => tp(i, 3, speedPtr));
    sets.push([slots[0], cfg]);
    return { first: slots[0], speedPtr };
  };
  const shared = oneSet ? addSet(sections[0].cfg) : undefined;
  sections.forEach((s, b) => {
    const { first, speedPtr } = shared ?? addSet(s.cfg);
    const knobs = oneSet ? put(2, sid303KnobRows(s.cfg)) : 0;
    LINES.forEach((line, l) => {
      const pat = 8 + b * 2 + l;
      len(pat, ROWS);
      line.forEach(([note, accent, slide], r) => {
        const k = sid303Step(first, speedPtr, { accent: !!accent, slide: !!slide, nextSlides: !!line[r + 1]?.[2] });
        // row 0 of a section never slides, so its command column is free for the knob command
        const knob = knobs && l === 0 && r === 0;
        cell(pat, r, 0x60 + note, k.instrument, knob ? SID303_KNOB_COMMAND : k.command, knob ? knobs : k.data);
      });
      cell(pat, ROWS, 0xff, 0, 0, 0);
      [pat, 6, 7].forEach((p, ch) => order(0, ch, pos, p));
      pos++;
    });
  });
  for (let ch = 0; ch < 3; ch++) c('gt_delete_order', null, ['number', 'number', 'number'])(0, ch, pos); // the new song's own pattern 0 entry
  expect(nextIns - 1).toBeLessThanOrEqual(63);
  next.forEach((n, t) => expect(n, `table ${t} rows`).toBeLessThanOrEqual(256));
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0); // fills the unset editor settings that the save writes
  const out = m._malloc(65536);
  const n = c('gt_save_sng', 'number', ['number', 'number'])(out, 65536);
  expect(n).toBeGreaterThan(100);
  const bytes = m.HEAPU8.slice(out, out + n);
  sets.forEach(([first, cfg]) => pushLiveEnvelope(c, first, cfg)); // after the save: the envelope is player state, not song data
  return { m, c, bytes };
}

/** drumRun: longest run of gated frames on the kick/clap voice; gateHat: gated frames on the hat voice. */
export interface PosTrace { gate303: number; gateDrum: number; drumRun: number; gateHat: number; cutoffs: number[]; filterType: Set<number>; ad303: Set<number> }
/** Plays the built song from position 0 and records per song position what the 303 voice and the filter did. */
export function tracePositions(m: M, c: M['cwrap'], positions: number): PosTrace[] {
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(FRAME * 4), R = m._malloc(FRAME * 4);
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
  const out: PosTrace[] = [];
  for (let p = 0; p < positions; p++) {
    let run = 0;
    const t: PosTrace = { gate303: 0, gateDrum: 0, drumRun: 0, gateHat: 0, cutoffs: [], filterType: new Set(), ad303: new Set() };
    for (let f = 0; f < ROWS * TEMPO; f++) {
      render(L, R, FRAME);
      const h = m.HEAPU8, rp = regs(0);
      if (f < 2 * TEMPO) continue; // the first rows can still carry the position before
      t.gate303 += h[rp + 4] & 1; t.gateDrum += h[rp + 11] & 1; t.gateHat += h[rp + 18] & 1;
      run = h[rp + 11] & 1 ? run + 1 : 0; t.drumRun = Math.max(t.drumRun, run);
      t.cutoffs.push(h[rp + 0x16]); t.filterType.add(h[rp + 0x18] & 0x70); t.ad303.add(h[rp + 5]);
    }
    out.push(t);
  }
  return out;
}

// Kick (row 8) and clap (row 12) of position 0 against the 303 on the post-filter stems: RMS over 6 frames (120 ms)
// from the drum onset, drum / 303, and how many frames the drum stays above a quarter of its peak.
export interface DrumLevel { ratio: number; frames: number }
export function measureDrums(m: M, c: M['cwrap']): { kick: DrumLevel; clap: DrumLevel } {
  c('gt_enable_stems', null, ['number'])(1);
  const stem = c('gt_get_stem', 'number', ['number', 'number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(FRAME * 4), R = m._malloc(FRAME * 4);
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
  const pk: number[][] = [], ss: number[][] = [];
  for (let f = 0; f < ROWS * TEMPO; f++) {
    render(L, R, FRAME);
    const F = new Float32Array(m.HEAPU8.buffer);
    const at = [0, 1].map(v => stem(v, 0) >> 2);
    pk.push(at.map(o => { let x = 0; for (let i = 0; i < FRAME; i++) x = Math.max(x, Math.abs(F[o + i])); return x; }));
    ss.push(at.map(o => { let x = 0; for (let i = 0; i < FRAME; i++) x += F[o + i] ** 2; return x; }));
  }
  c('gt_enable_stems', null, ['number'])(0);
  const level = (row: number): DrumLevel => {
    const on = pk.findIndex((x, f) => f >= row * TEMPO && x[1] > 0.05);
    const rms = (v: number) => Math.sqrt(ss.slice(on, on + 6).reduce((s, x) => s + x[v], 0));
    const peak = Math.max(...pk.slice(on, on + 6).map(x => x[1]));
    const frames = pk.slice(on).findIndex(x => x[1] < peak / 4);
    return { ratio: rms(1) / rms(0), frames };
  };
  return { kick: level(8), clap: level(12) };
}

/** Per drum and hat hit of the first two positions: frames from the note-init frame (the frame the 303 note starts,
 *  where the kit writes its test-bit first wave $08) to the first stem sample above 0.05. */
export function measureDrumOnsets(m: M, c: M['cwrap']): number[] {
  c('gt_enable_stems', null, ['number'])(1);
  const stem = c('gt_get_stem', 'number', ['number', 'number']);
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(FRAME * 4), R = m._malloc(FRAME * 4);
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
  const ctrl: number[][] = [], first: number[][] = [];
  for (let f = 0; f < ROWS * TEMPO * 2; f++) {
    render(L, R, FRAME);
    const F = new Float32Array(m.HEAPU8.buffer), rp = regs(0);
    ctrl.push([1, 2].map(v => m.HEAPU8[rp + 7 * v + 4]));
    first.push([1, 2].map(v => { const o = stem(v, 0) >> 2; const i = F.subarray(o, o + FRAME).findIndex(x => Math.abs(x) > 0.05); return i < 0 ? Infinity : i / FRAME; }));
  }
  c('gt_enable_stems', null, ['number'])(0);
  const out: number[] = [];
  [0, 1].forEach(v => ctrl.forEach((x, f) => {
    if (!f || f > ctrl.length - TEMPO || x[v] !== 0x08 || ctrl[f - 1][v] === 0x08) return; // the first frame carries the last run's registers
    const j = first.slice(f).findIndex(y => y[v] < Infinity);
    out.push(j < 0 ? Infinity : Math.round((j + first[f + j][v]) * 100) / 100);
  }));
  return out;
}
