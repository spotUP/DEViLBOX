// LMan replication: per-frame SID register trace (GoatTracker WASM, 50 Hz) of the default SID 303
// (accent + normal note) and the SID drum kit, checked against the tables in
// thoughts/shared/research/2026-12-14-lman-sid303-study.md ("Replication result").
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSid303, compileSidDrumKit, DEFAULT_SID303, SID303_GATETIMER, sid303CutoffCurve, type Sid303Rows } from '../sid303';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

export interface Frame { ctl: number[]; freq: number[]; ad: number[]; sr: number[]; cut: number; resRoute: number; mode: number }

type Cells = Array<Array<[number, number] | null>>;
/** Default: 8-row song at tempo 6: ch1 303 accent row 0, normal row 2; ch2 kick row 4; ch3 Hat row 1, Tick row 3, Soft row 5.
 *  Instruments 1-4 are the SID 303, 5.. the drum kit in compileSidDrumKit order. */
async function trace(cells: Cells = [
  [[24, 2], null, [24, 1], null, null, null, null, null],
  [null, null, null, null, [24, 5], null, null, null],
  [null, [60, 6], null, [60, 7], null, [60, 8], null, null],
]): Promise<Frame[]> {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, 1);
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
  const setIns = (ins: number, v: { ad: number; sr: number; firstwave: number; wave: Sid303Rows; filter: Sid303Rows | null }, pulse: Sid303Rows | null) => {
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(ins, v.ad >> 4, v.ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(ins, v.sr >> 4, v.sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(ins, v.firstwave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(ins, SID303_GATETIMER);
    tp(ins, 0, put(0, v.wave));
    tp(ins, 1, put(1, pulse));
    tp(ins, 2, put(2, v.filter));
  };
  const patch = compileSid303(DEFAULT_SID303, 1, 1);
  patch.voices.forEach((v, i) => setIns(1 + i, v, patch.pulse));
  compileSidDrumKit().forEach((v, i) => setIns(5 + i, v, v.pulse));
  const pat = c('gt_get_pattern_ptr', 'number', ['number']);
  cells.forEach((rows, ch) => {
    c('gt_set_pattern_length', null, ['number', 'number'])(ch, rows.length);
    const p = pat(ch);
    rows.forEach((cell, r) => m.HEAPU8.set(cell ? [0x60 + cell[0], cell[1], 0, 0] : [0xbd, 0, 0, 0], p + r * 4));
    m.HEAPU8[p + rows.length * 4] = 0xff;
  });
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
  const frames: Frame[] = [];
  for (let f = 0; f < 6 * cells[0].length; f++) {
    render(L, R, TICK);
    const rp = regs(0), h = m.HEAPU8;
    const v = (k: number) => [0, 7, 14].map((o) => h[rp + o + k]);
    frames.push({ ctl: v(4), freq: [0, 7, 14].map((o) => h[rp + o] | (h[rp + o + 1] << 8)), ad: v(5), sr: v(6), cut: h[rp + 0x16], resRoute: h[rp + 0x17], mode: h[rp + 0x18] });
  }
  return frames;
}

const onsets = (f: Frame[], voice: number) => f.flatMap((x, i) => (i > 0 && (x.ctl[voice] & 1) && !(f[i - 1].ctl[voice] & 1) ? [i] : []));
const gateRun = (f: Frame[], voice: number, from: number) => { let n = 0; while (f[from + n] && f[from + n].ctl[voice] & 1) n++; return n; };
const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

describe('LMan replication (8580, 50 Hz trace)', () => {
  it('303: saw only, LMan envelopes, flat normal cutoff, linear accent fall to the base, 4 of 6 frames gated, no hard restart', async () => {
    const f = await trace();
    const [acc, nor] = onsets(f, 0);
    // trace table for the study doc
    for (const [label, on] of [['accent', acc], ['normal', nor]] as const) {
      console.log(label, f.slice(on - 1, on + 6).map((x) => `${hex(x.ctl[0])}/${hex(x.ad[0])}${hex(x.sr[0])}/${x.cut}/${hex(x.resRoute)}`).join(' '));
    }
    expect(f.slice(acc - 1, nor + 6).every((x) => (x.ctl[0] & 0xf0) === 0x20)).toBe(true); // saw only, never pulse or a pulse mix
    expect([f[acc].ad[0], f[acc].sr[0]]).toEqual([0x19, 0x90]);
    expect([f[nor].ad[0], f[nor].sr[0]]).toEqual([0x12, 0x29]);
    expect(f[acc - 1].ctl[0]).toBe(0x20); // gate-off init frame, no hard-restart ADSR (would read 0F00)
    expect(f[acc - 1].ad[0]).not.toBe(0x0f);
    expect(gateRun(f, 0, acc)).toBe(4);
    expect(gateRun(f, 0, nor)).toBe(4);
    expect(f[acc].resRoute).toBe(0xf1); // resonance 15, voice 1
    expect(f[acc].mode & 0x70).toBe(0x10); // low pass
    // LMan A2: base 4 + 13, linear fall to the base in ~85 ms. 50 Hz mod rows round 8 to 7 on frame 3.
    expect(sid303CutoffCurve(4, 13, 80.3, 50)).toEqual([17, 14, 11, 8, 4]);
    expect(f.slice(acc, acc + 6).map((x) => x.cut)).toEqual([17, 14, 11, 7, 4, 4]);
    expect(f.slice(nor, nor + 4).map((x) => x.cut)).toEqual([4, 4, 4, 4]);
  }, 30000);

  it('kick: test-bit init, noise click, pulse drop, saw tail, filter 32 then 16 falling; hats: short noise gates', async () => {
    const f = await trace();
    const [k] = onsets(f, 1);
    console.log('kick', f.slice(k - 1, k + 7).map((x) => `${hex(x.ctl[1])}/${x.freq[1].toString(16)}/${x.cut}/${hex(x.resRoute)}`).join(' '));
    expect(f.slice(k - 1, k + 5).map((x) => x.ctl[1])).toEqual([0x08, 0x81, 0x41, 0x41, 0x21, 0x20]);
    expect(f.slice(k, k + 6).map((x) => x.cut)).toEqual([32, 16, 12, 8, 4, 2]);
    expect(f[k].resRoute).toBe(0x03);
    expect(f[k + 1].resRoute).toBe(0x83);
    const hats = onsets(f, 2);
    console.log('hats', hats.map((h) => f.slice(h - 1, h + 5).map((x) => `${hex(x.ctl[2])}/${hex(x.ad[2])}${hex(x.sr[2])}`).join(' ')).join(' | '));
    expect(hats.map((h) => gateRun(f, 2, h))).toEqual([1, 1, 3]);
    expect(f[hats[1] - 1].ctl[2]).toBe(0x08); // Tick starts from the test bit
    expect(f.slice(0, 48).every((x) => (x.resRoute & 4) === 0)).toBe(true); // hats unfiltered
  }, 30000);
});

// 808_Love drums (study "808_Love drum instruments", 200 Hz) traced at 50 Hz. Kit slots: 9 snare tone, 10 snare noise,
// 11 clap, 12/13 cowbell low/high, 14-16 toms. One note row = 6 frames; drums sit 2 rows apart.
const _ = null;
const KIT808: Cells = [
  [[24, 9], _, [24, 11], _, _, _, [24, 14], _, _, _, _, _],
  [[24, 10], _, _, _, [24, 12], _, _, _, [24, 15], _, _, _],
  [_, _, _, _, [24, 13], _, _, _, _, _, [24, 16], _],
];
/** True when the 16-bit SID frequency is within half a semitone of LMan's raw register value. */
const near = (got: number, lman: number) => Math.abs(12 * Math.log2(got / lman)) < 0.5;
const show = (f: Frame[], v: number, at: number, n: number) => f.slice(at - 1, at + n).map((x) => `${hex(x.ctl[v])}/${x.freq[v].toString(16)}/${x.cut}/${hex(x.resRoute)}/${hex(x.mode)}`).join(' ');

describe('808_Love drums (8580, 50 Hz trace)', () => {
  it('snare: triangle body F-4 -> F-3 on one voice, A#7 noise on the next, same frame, both unfiltered', async () => {
    const f = await trace(KIT808);
    const [t] = onsets(f, 0), [n] = onsets(f, 1);
    console.log('snare tone', show(f, 0, t, 5), '| noise', show(f, 1, n, 4));
    expect(n).toBe(t);
    expect(f[t - 1].ctl[0]).toBe(0x08);
    expect(f.slice(t, t + 4).map((x) => x.ctl[0])).toEqual([0x11, 0x11, 0x11, 0x10]);
    expect(near(f[t].freq[0], 0x1739)).toBe(true);
    expect(near(f[t + 1].freq[0], 0x0b9c)).toBe(true);
    expect(f.slice(n, n + 3).map((x) => x.ctl[1])).toEqual([0x81, 0x81, 0x80]);
    expect(near(f[n].freq[1], 0xfd2e)).toBe(true);
    expect([f[t].ad[0], f[t].sr[0], f[n].ad[1], f[n].sr[1]]).toEqual([0x33, 0x18, 0x32, 0x35]);
    expect(f.slice(t, t + 4).every((x) => (x.resRoute & 3) === 0)).toBe(true);
  }, 30000);

  it('clap: test-bit held, noise burst / gap / burst, resonant high pass on voice 1, cutoff 15 -> 13', async () => {
    const f = await trace(KIT808);
    const c = onsets(f, 0)[1];
    console.log('clap', show(f, 0, c, 5));
    expect(f.slice(c - 1, c + 4).map((x) => x.ctl[0])).toEqual([0x08, 0x81, 0x89, 0x81, 0x80]);
    expect(near(f[c].freq[0], 0x684c)).toBe(true);
    expect(near(f[c + 3].freq[0], 0x3742)).toBe(true);
    expect(f[c].resRoute).toBe(0xf1);
    expect(f[c].mode & 0xf0).toBe(0x40);
    expect(f.slice(c, c + 3).map((x) => x.cut)).toEqual([15, 14, 13]);
  }, 30000);

  it('cowbell: voices 2 and 3 together, pulse then saw with the pitch toggle, 540/800 Hz pairs, gate 2 frames', async () => {
    const f = await trace(KIT808);
    const [lo] = onsets(f, 1).slice(1), [hi] = onsets(f, 2);
    console.log('cowbell low', show(f, 1, lo, 3), '| high', show(f, 2, hi, 3));
    expect(hi).toBe(lo);
    expect(f.slice(lo, lo + 3).map((x) => [x.ctl[1], x.ctl[2]])).toEqual([[0x41, 0x41], [0x21, 0x21], [0x20, 0x20]]);
    expect([near(f[lo].freq[1], 0x24dd), near(f[lo + 1].freq[1], 0x22d1), near(f[hi].freq[2], 0x3744), near(f[hi + 1].freq[2], 0x3428)]).toEqual([true, true, true, true]);
    expect([f[lo].ad[1], f[lo].sr[1]]).toEqual([0x22, 0x00]);
  }, 30000);

  it('toms: pulse click at F#4, triangle drop to G-2 / C-3 / F-3, gate 5 frames, unfiltered', async () => {
    const f = await trace(KIT808);
    const toms = [[0, onsets(f, 0)[2]], [1, onsets(f, 1)[2]], [2, onsets(f, 2)[1]]] as const;
    const ends = [0x0685, 0x08b3, 0x0b9c]; // G-2, C-3, F-3 PAL (study: click + sub, 808_Love kick drop shape)
    toms.forEach(([v, t], i) => {
      console.log(`tom ${i}`, show(f, v, t, 6));
      expect(f.slice(t, t + 6).map((x) => x.ctl[v])).toEqual([0x41, 0x11, 0x11, 0x11, 0x11, 0x10]);
      expect(near(f[t].freq[v], 0x189c)).toBe(true);
      expect(f[t + 1].freq[v]).toBeGreaterThan(f[t + 2].freq[v]);
      expect(near(f[t + 2].freq[v], ends[i])).toBe(true);
      expect((f[t].resRoute >> v) & 1).toBe(0);
    });
  }, 30000);
});
