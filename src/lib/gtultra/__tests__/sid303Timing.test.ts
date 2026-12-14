// SID 303 timing in a clean GoatTracker song with a drum channel: rows land every `tempo` frames,
// the filter envelope peaks on the gate-on frame, a slide glides without retriggering gate or
// filter, and the drum voice never touches the filter.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSid303, DEFAULT_SID303, resonanceRegister, SID303_GATETIMER, sid303Step } from '../sid303';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, TICK = SR / 50;

interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array; HEAPF32: Float32Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

// steps: note, accent, slide (slide = glide from the previous note)
const LINE = [[24, 1, 0], [24, 0, 0], [36, 0, 1], [24, 0, 0], [27, 1, 0], [24, 0, 0], [31, 0, 0], [24, 0, 0]];

async function trace(model: 0 | 1) {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, model);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, model);
  const patch = compileSid303(DEFAULT_SID303, model, 1);
  const setT = c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
  const rows = [1, 1, 1, 1];
  const put = (t: number, r: { left: number[]; right: number[] }) => {
    const start = rows[t];
    r.left.forEach((l, i) => setT(t, start - 1 + i, l, r.right[i]));
    rows[t] += r.left.length;
    return start;
  };
  const speedPtr = put(3, { left: [patch.slideSpeed >> 8], right: [patch.slideSpeed & 0xff] });
  const pulsePtr = patch.pulse ? put(1, patch.pulse) : 0;
  const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
  const setIns = (ins: number, ad: number, sr: number, wave: number, gt: number) => {
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(ins, ad >> 4, ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(ins, sr >> 4, sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(ins, wave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(ins, gt);
  };
  patch.voices.forEach((v, i) => {
    setIns(1 + i, v.ad, v.sr, v.firstwave, SID303_GATETIMER);
    tp(1 + i, 0, put(0, v.wave));
    tp(1 + i, 1, pulsePtr);
    tp(1 + i, 2, put(2, v.filter));
    tp(1 + i, 3, speedPtr);
  });
  setIns(5, 0x00, 0x09, 0x81, 2); // drum: noise hit, no filter program
  const pat = c('gt_get_pattern_ptr', 'number', ['number']);
  c('gt_set_pattern_length', null, ['number', 'number'])(0, LINE.length);
  c('gt_set_pattern_length', null, ['number', 'number'])(1, LINE.length);
  const p0 = pat(0), p1 = pat(1);
  LINE.forEach(([n, a, s], r) => {
    const cell = sid303Step(1, speedPtr, { accent: !!a, slide: !!s, nextSlides: !!LINE[r + 1]?.[2] });
    m.HEAPU8.set([0x60 + n, cell.instrument, cell.command, cell.data], p0 + r * 4);
    m.HEAPU8.set(r % 4 === 0 ? [0x60 + 36, 5, 0, 0] : [0xbd, 0, 0, 0], p1 + r * 4);
  });
  m.HEAPU8[p0 + LINE.length * 4] = 0xff;
  m.HEAPU8[p1 + LINE.length * 4] = 0xff;
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
  const frames: Array<{ freq: number; gate: number; cut: number; route: number }> = [];
  for (let f = 0; f < 6 * LINE.length + 6; f++) {
    render(L, R, TICK);
    const rp = regs(0), h = m.HEAPU8;
    frames.push({ freq: h[rp] | (h[rp + 1] << 8), gate: h[rp + 4] & 1, cut: h[rp + 0x16], route: h[rp + 0x17] & 0x0f });
  }
  return frames;
}

describe.each([0, 1] as const)('SID 303 in a clean song with drums (model %i)', (model) => {
  it('plays one row every 6 frames, peaks the filter one frame after note init, slides without retrigger, drums stay off the filter', async () => {
    const f = await trace(model);
    const patch = compileSid303(DEFAULT_SID303, model, 1);
    const rises = f.flatMap((x, i) => (i > 0 && x.gate && !f[i - 1].gate ? [i] : []));
    const first = rises[0];
    // Note init plays first wave 09 (test bit + gate) on the row frame after a two-frame hard restart;
    // a slide (tone portamento, no init) keeps the gate and has no rise.
    expect(rises.filter((i) => i < first + 6 * LINE.length)).toEqual(LINE.flatMap(([, , s], r) => (s ? [] : [first + 6 * r])));
    LINE.forEach(([, a, s], r) => {
      if (s) return;
      const on = first + 6 * r + 1; // GoatTracker starts wave and filter programs one frame after note init
      expect(f[on].cut).toBe(patch.voices[a].filter.right[1]); // envelope peak lands with the waveform
      expect(f[on].cut).toBeGreaterThan(f[on - 1].cut); // every note sweeps, accents from a higher peak
    });
    const slide = first + 12; // step 2 slides from the held step 1
    expect(f[slide - 1].gate).toBe(1); // no hard restart before a slide
    expect(f[slide].freq).not.toBe(f[slide - 1].freq); // the pitch moves on the row frame
    expect(f[slide + 5].freq).toBe(f[slide + 4].freq); // and arrives within the row
    expect(f[slide + 1].cut).toBeLessThanOrEqual(f[slide - 1].cut); // no new sweep on the slide
    expect(f.slice(first + 1).every((x) => x.route === 1)).toBe(true); // only voice 1 routed
  }, 30000);
});

describe('SID 303 resonance', () => {
  it('maps DB303 resonance to the SID nibble by matched peak prominence', () => {
    expect([0, 0.25, 0.5, 0.7, 0.9, 1].map(resonanceRegister)).toEqual([0, 8, 12, 14, 15, 15]);
    const all = Array.from({ length: 101 }, (_, i) => resonanceRegister(i / 100));
    expect(all.every((v, i) => i === 0 || v >= all[i - 1])).toBe(true);
    expect(compileSid303({ ...DEFAULT_SID303, resonance: 0.7 }, 1, 1).voices[0].filter.right[0] >> 4).toBe(14);
  });
});
