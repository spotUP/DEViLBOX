// SID 303 knob performance (sid303Performance.ts): gesture rendering, the seeded performer, the compiler
// to GoatTracker filter programs, and the demo song
// public/data/songs/goat-tracker-ultra/test/sid303-acid-sweeps.sng, built with the GoatTracker WASM the
// same way as sid303AcidSong.test.ts. Regenerate: SID303_SONG_WRITE=1 npx vitest run sid303Performance.
//
// The register trace is the proof that the sweep reaches the chip: on every new 303 note the filter
// cutoff and resonance registers hold the values compiled from the knob positions at that step.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSid303, compileSidDrumKit, DEFAULT_SID303, SID303_GATETIMER, SID_DRUM_GATETIMER, sid303Names, sid303Step, type Sid303Rows } from '../sid303';
import { compileSid303Sweep, generateSid303Performance, renderSid303Performance, SID303_KNOBS, SID303_SWEEP_PRESETS, type Sid303SweepData } from '../sid303Performance';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-sweeps.sng');
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: unknown[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

// The line of sid303-acid-test.sng (LMan-style: a note on every 16th, octave jumps, accents before the kick).
const FIRST_303 = 1, KIT = 5, KICK = KIT, HAT = KIT + 1, TICK = KIT + 2, SOFT = KIT + 3, CLAP = KIT + 6;
const A1 = 21, G2 = 31, A2 = 33, C3 = 36, E3 = 40, G3 = 43, A3 = 45;
type Step = [note: number, accent: 0 | 1, slide: 0 | 1];
const HALF: Step[] = [[A1, 0, 0], [A2, 0, 0], [A1, 0, 0], [A2, 1, 0], [A3, 0, 1], [A1, 0, 0], [G2, 0, 0], [A2, 1, 0], [A1, 0, 0], [A3, 0, 0], [A2, 0, 0], [G3, 1, 0], [A2, 0, 1], [A1, 0, 0]];
const LINE: Step[] = [...HALF, [C3, 0, 0], [A3, 1, 0], ...HALF, [E3, 0, 0], [G3, 1, 0]];
const ROWS = LINE.length, PHRASES = 8, SEED = 303;
const SONG_LINE: Step[] = Array.from({ length: PHRASES }, (_, p) => LINE.map(([n, a, s]): Step => [p === 4 || p === 5 ? n - 4 : n, a, s])).flat(); // phrases 5 and 6 on F
const drums = (ch: number, r: number) => (ch === 1 ? (r % 4 === 0 ? KICK : 0) : r % 8 === 4 ? CLAP : r % 4 === 2 ? HAT : r === ROWS - 1 ? SOFT : r % 2 ? TICK : 0);
const performance = () => generateSid303Performance(DEFAULT_SID303, SID303_SWEEP_PRESETS.classic, SEED, PHRASES, ROWS);

interface Frame { cut: number; resRoute: number; mode: number }
async function build(): Promise<{ bytes: Uint8Array; sweep: Sid303SweepData; frames: Frame[] }> {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(48000, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, 1);
  c('gt_set_song_name', null, ['string'])('SID 303 Acid Sweeps');
  c('gt_set_author_name', null, ['string'])('DEViLBOX');
  c('gt_set_copyright', null, ['string'])('8580'); // chip tag: the loader plays this song on the 8580
  const setT = c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
  const next = [1, 1, 1, 1];
  const put = (t: number, r: Sid303Rows | null) => {
    if (!r) return 0;
    const start = next[t];
    r.left.forEach((l, i) => setT(t, start - 1 + i, l, r.right[i]));
    next[t] += r.left.length;
    return start;
  };
  const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
  const setIns = (ins: number, v: { ad: number; sr: number; firstwave: number; wave: Sid303Rows }, filterPtr: number, pulse: Sid303Rows | null, name: string, gatetimer: number) => {
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(ins, v.ad >> 4, v.ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(ins, v.sr >> 4, v.sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(ins, v.firstwave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(ins, gatetimer);
    tp(ins, 0, put(0, v.wave)); tp(ins, 1, put(1, pulse)); tp(ins, 2, filterPtr);
    c('gt_set_instrument_name', null, ['number', 'string'])(ins, name);
  };
  // The four instruments keep the filter programs of the knobs at rest (for jamming in the editor);
  // the two programs are stored once, the rest of the filter table belongs to the sweep.
  const patch = compileSid303(DEFAULT_SID303, 1, 1); // 8580, filter on voice 1
  const speedPtr = put(3, { left: [patch.slideSpeed >> 8], right: [patch.slideSpeed & 0xff] });
  const restFilter = [put(2, patch.voices[0].filter), put(2, patch.voices[1].filter)];
  const names = sid303Names(DEFAULT_SID303, 0);
  patch.voices.forEach((v, i) => { setIns(FIRST_303 + i, v, restFilter[i & 1], patch.pulse, names[i], SID303_GATETIMER); tp(FIRST_303 + i, 3, speedPtr); });
  // One SID filter: the kit plays unfiltered so a kick or clap does not take the sweep from the 303.
  compileSidDrumKit().forEach((v, i) => setIns(KIT + i, v, 0, v.pulse, v.name, SID_DRUM_GATETIMER));

  const knobs = renderSid303Performance(DEFAULT_SID303, performance().gestures, SONG_LINE.length);
  const sweep = compileSid303Sweep(knobs, SONG_LINE.map(([, accent, slide]) => ({ accent: !!accent, slide: !!slide })), {
    filterStart: next[2], maxFilterRows: 256 - next[2], speedStart: next[3], maxSpeedRows: 32, model: 1, voiceMask: 1,
  });
  put(2, sweep.filter);
  put(3, { left: sweep.speeds.map(s => s >> 8), right: sweep.speeds.map(s => s & 0xff) });

  const cell = c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number']);
  const len = c('gt_set_pattern_length', null, ['number', 'number']);
  const order = c('gt_insert_order', null, ['number', 'number', 'number', 'number']);
  // Patterns 0-5 stay empty: the engine saves 6 orderlists when channels 4-6 point at used patterns.
  const DRUMS = 6 + PHRASES;
  for (let p = 0; p < PHRASES; p++) {
    len(6 + p, ROWS);
    for (let r = 0; r < ROWS; r++) {
      const i = p * ROWS + r, [note, accent] = SONG_LINE[i];
      const s = sid303Step(FIRST_303, speedPtr, { accent: !!accent, nextSlides: !!SONG_LINE[(i + 1) % SONG_LINE.length][2] });
      cell(6 + p, r, 0x60 + note, s.instrument, sweep.cells[i]!.command, sweep.cells[i]!.data);
    }
    cell(6 + p, ROWS, 0xff, 0, 0, 0);
    order(0, 0, p, 6 + p); order(0, 1, p, DRUMS); order(0, 2, p, DRUMS + 1);
  }
  for (let ch = 1; ch < 3; ch++) {
    len(DRUMS + ch - 1, ROWS);
    for (let r = 0; r < ROWS; r++) { const inst = drums(ch, r); cell(DRUMS + ch - 1, r, inst ? 0x60 + 36 : 0xbd, inst, 0, 0); }
    cell(DRUMS + ch - 1, ROWS, 0xff, 0, 0, 0);
  }
  for (let ch = 0; ch < 3; ch++) c('gt_delete_order', null, ['number', 'number', 'number'])(0, ch, PHRASES); // the new song's own pattern 0 entry
  const play = c('gt_play', null, ['number', 'number', 'number']);
  play(0, 0, 0); // fills the unset editor settings that the save writes
  const out = m._malloc(65536);
  const n = c('gt_save_sng', 'number', ['number', 'number'])(out, 65536);
  expect(n).toBeGreaterThan(100);
  const bytes = m.HEAPU8.slice(out, out + n);

  const FRAME = 48000 / 50, regs = c('gt_get_sid_registers', 'number', ['number']), render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(FRAME * 4), R = m._malloc(FRAME * 4);
  play(0, 0, 0);
  const frames: Frame[] = [];
  for (let f = 0; f < SONG_LINE.length * 6 + 12; f++) {
    render(L, R, FRAME);
    const rp = regs(0), h = m.HEAPU8;
    frames.push({ cut: h[rp + 0x16], resRoute: h[rp + 0x17], mode: h[rp + 0x18] });
  }
  return { bytes, sweep, frames };
}

describe('SID 303 knob performance', () => {
  it('a knob stays where the last gesture left it, a wobble returns, values stay in 0..1', () => {
    const k = renderSid303Performance(DEFAULT_SID303, [
      { knob: 'cutoff', start: 4, length: 4, to: 0.5, curve: 'linear' },
      { knob: 'cutoff', start: 12, length: 2, to: 2, curve: 'step' },
      { knob: 'resonance', start: 0, length: 8, to: 0, curve: 'linear', wobble: { depth: 0.2, cycles: 1 } },
    ], 16);
    expect(k[3].cutoff).toBe(DEFAULT_SID303.cutoff);
    expect(k[5].cutoff).toBeCloseTo(DEFAULT_SID303.cutoff + (0.5 - DEFAULT_SID303.cutoff) / 2);
    expect(k[7].cutoff).toBe(0.5);
    expect(k[11].cutoff).toBe(0.5);
    expect(k[12].cutoff).toBe(1);
    expect(k[5].resonance).toBeCloseTo(1 - 0.2); // three quarters round the swing
    expect(k[7].resonance).toBe(DEFAULT_SID303.resonance);
    expect(k[9].decay).toBe(DEFAULT_SID303.decay);
  });

  it('the performer is repeatable per seed and ends with every knob back at rest', () => {
    for (const preset of Object.values(SID303_SWEEP_PRESETS)) {
      const a = generateSid303Performance(DEFAULT_SID303, preset, 7, 8), b = generateSid303Performance(DEFAULT_SID303, preset, 7, 8);
      expect(a).toEqual(b);
      expect(generateSid303Performance(DEFAULT_SID303, preset, 8, 8).gestures).not.toEqual(a.gestures);
      expect(a.states[0]).toBe('introduce');
      expect(a.states[7]).toBe('reset');
      const knobs = renderSid303Performance(DEFAULT_SID303, a.gestures, 8 * 32);
      for (const knob of SID303_KNOBS) expect(knobs[8 * 32 - 1][knob]).toBeCloseTo(DEFAULT_SID303[knob], 10);
      expect(new Set(knobs.map(s => s.cutoff)).size).toBeGreaterThan(8);
    }
  });

  it('every preset compiles into the filter table left beside one 303 set', () => {
    const notes = SONG_LINE.map(([, accent, slide]) => ({ accent: !!accent, slide: !!slide }));
    for (const preset of Object.values(SID303_SWEEP_PRESETS)) {
      const knobs = renderSid303Performance(DEFAULT_SID303, generateSid303Performance(DEFAULT_SID303, preset, SEED, PHRASES).gestures, notes.length);
      const d = compileSid303Sweep(knobs, notes, { filterStart: 60, maxFilterRows: 196, speedStart: 2, maxSpeedRows: 32 });
      expect(d.filter.left.length).toBeLessThanOrEqual(196);
      d.cells.forEach((cell, i) => {
        expect(cell!.command).toBe(notes[i].slide ? 3 : 0x0a);
        if (notes[i].slide) return;
        const row = cell!.data - 60;
        expect([d.filter.left[row], d.filter.left[row + 1], d.filter.left[row + 2]]).toEqual([0x90, 0x00, 0xff]);
        const target = d.filter.right[row + 2]; // a jump must not land on another jump: the player follows only one
        if (target) expect(d.filter.left[target - 60]).toBeLessThan(0x80);
      });
    }
    expect(() => compileSid303Sweep([DEFAULT_SID303], [{}], { filterStart: 1, maxFilterRows: 2, speedStart: 1, maxSpeedRows: 1 })).toThrow();
  });

  it('demo song: committed file is the generated song and every new note sets the swept cutoff and resonance on the chip', async () => {
    const { bytes, sweep, frames } = await build();
    if (process.env.SID303_SONG_WRITE === '1') writeFileSync(SONG, bytes);
    const notes = sweep.cells.map((cell, i) => ({ cell: cell!, i })).filter(n => n.cell.command === 0x0a);
    // One fixed delay from the row to the frame where the program's first two rows are on the chip.
    const delay = [...Array(12).keys()].find(k => notes.every(n => frames[n.i * 6 + k].cut === n.cell.peak && frames[n.i * 6 + k].resRoute === n.cell.ctrl));
    expect(delay).toBeDefined();
    expect(frames.every(f => (f.mode & 0x60) === 0)).toBe(true); // low pass throughout: no kit program ran
    expect(new Set(notes.map(n => n.cell.peak)).size).toBeGreaterThan(8); // the cutoff knob travels
    // Resonance stays at the top through the sweeps. The 8580's exponential shapes take more table rows, so the sweep
    // compiles at a coarser knob quantise and the top can land one step down (0xe1).
    expect(notes.every(n => (n.cell.ctrl ?? 0) >= 0xe1 && ((n.cell.ctrl ?? 0) & 0x0f) === 1)).toBe(true);
    const cuts = frames.slice(delay!).map(f => f.cut);
    expect(Math.min(...cuts)).toBeLessThanOrEqual(2); // the sweeps use the whole $D416 range (5..82 before the law was widened)
    expect(Math.max(...cuts)).toBeGreaterThanOrEqual(250);
    expect(existsSync(SONG)).toBe(true);
    expect(Buffer.from(readFileSync(SONG)).equals(Buffer.from(bytes))).toBe(true);
  }, 60000);
});
