// LMan replication: per-frame SID register trace (GoatTracker WASM, 50 Hz) of the default SID 303
// (accent + normal note) and the SID drum kit, checked against LMan's GoatTracker source
// (thoughts/shared/research/2026-12-14-sid303-lman-deep.md) and the drum tables in
// thoughts/shared/research/2026-12-14-lman-sid303-study.md ("Replication result").
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSid303, compileSidDrumKit, DEFAULT_SID303, SID303_GATETIMER, sid303CutoffCurve, sid303Gatetimer, type Sid303Config, type Sid303Rows } from '../sid303';
import { ACID_MODES, acidName, parseAcidName } from '../sid303AcidModes';
import { sid303SlideFrames, sid303SlideSpeed } from '../sid303Slides';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

export interface Frame { ctl: number[]; freq: number[]; ad: number[]; sr: number[]; cut: number; resRoute: number; mode: number; rms: number }

type Cells = Array<Array<[note: number, instrument: number, command?: number, data?: number] | null>>;
/** Default: 8-row song at tempo 6: ch1 303 accent row 0, normal row 2; ch2 kick row 4; ch3 Hat row 1, Tick row 3, Soft row 5.
 *  Instruments 1-4 are the SID 303, 5.. the drum kit in compileSidDrumKit order. */
async function trace(cells: Cells = [
  [[24, 2], null, [24, 1], null, null, null, null, null],
  [null, null, null, null, [24, 5], null, null, null],
  [null, [60, 6], null, [60, 7], null, [60, 8], null, null],
], cfg = DEFAULT_SID303, gatetimer = cfg.accentVolume ? sid303Gatetimer(cfg) : SID303_GATETIMER, speed: Array<[number, number]> = []): Promise<Frame[]> {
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
    r.left.forEach((l, i) => setT(t, start - 1 + i, l, r.loop && i === r.left.length - 1 ? start : r.right[i]));
    next[t] += r.left.length;
    return start;
  };
  const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
  const setIns = (ins: number, v: { ad: number; sr: number; firstwave: number; wave: Sid303Rows; filter: Sid303Rows | null }, pulse: Sid303Rows | null, gt = SID303_GATETIMER) => {
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(ins, v.ad >> 4, v.ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(ins, v.sr >> 4, v.sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(ins, v.firstwave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(ins, gt);
    const w = put(0, v.wave);
    tp(ins, 0, w);
    tp(ins, 1, put(1, pulse));
    const f = put(2, v.filter);
    tp(ins, 2, f);
    // Accent Volume: the accent wave program's FA row points at the accent filter program (installSid303 does the same).
    if (v.wave.left[0] === 0xfa) setT(0, w - 1, 0xfa, f);
  };
  const patch = compileSid303(cfg, 0, 1);
  patch.voices.forEach((v, i) => setIns(1 + i, v, patch.pulse, gatetimer));
  compileSidDrumKit().forEach((v, i) => setIns(5 + i, v, v.pulse));
  speed.forEach(([l, r], i) => setT(3, i, l, r));
  const pat = c('gt_get_pattern_ptr', 'number', ['number']);
  cells.forEach((rows, ch) => {
    c('gt_set_pattern_length', null, ['number', 'number'])(ch, rows.length);
    const p = pat(ch);
    rows.forEach((cell, r) => m.HEAPU8.set(cell ? [0x60 + cell[0], cell[1], cell[2] ?? 0, cell[3] ?? 0] : [0xbd, 0, 0, 0], p + r * 4));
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
    const out = new Float32Array(m.HEAPU8.buffer, L, TICK);
    const mean = out.reduce((a, x) => a + x, 0) / TICK;
    const rms = Math.sqrt(out.reduce((a, x) => a + (x - mean) ** 2, 0) / TICK);
    frames.push({ ctl: v(4), freq: [0, 7, 14].map((o) => h[rp + o] | (h[rp + o + 1] << 8)), ad: v(5), sr: v(6), cut: h[rp + 0x16], resRoute: h[rp + 0x17], mode: h[rp + 0x18], rms });
  }
  return frames;
}

const onsets = (f: Frame[], voice: number) => f.flatMap((x, i) => (i > 0 && (x.ctl[voice] & 1) && !(f[i - 1].ctl[voice] & 1) ? [i] : []));
const gateRun = (f: Frame[], voice: number, from: number) => { let n = 0; while (f[from + n] && f[from + n].ctl[voice] & 1) n++; return n; };
const GATES = [2, 1, 3]; // Hat, Tick, Soft gate frames (Hat holds its gate one table row: its release now comes from the wave table)
const hex = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');

// The LMan law is the 6581 (model 0) compile since the 8580 got the exponential 303 decay (sid303EnvOffset8580).
describe('LMan replication (8580, 50 Hz trace)', () => {
  // TB-303 glide: constant time. Each slide gets its own speed row (sid303Slides.ts); a whole step and an octave
  // reach their note in the same number of frames.
  it('slides over a whole step and over an octave take the same time', async () => {
    const frames = sid303SlideFrames(DEFAULT_SID303.slideTime, 50);
    const slide = async (to: number) => {
      const s = sid303SlideSpeed(24, to, frames);
      const empty = Array<null>(12).fill(null);
      const f = await trace([[[24, 1], null, null, null, [to, 1, 3, 1], ...empty.slice(5)], empty, empty], DEFAULT_SID303, undefined, [[s >> 8, s & 0xff]]);
      // Frames from the first moved frame to the first frame on the target (the player starts the slide late in the row).
      const target = f[f.length - 1].freq[0], from = f[24].freq[0];
      let start = 24;
      while (f[start].freq[0] === from) start++;
      let n = 1;
      while (f[start + n - 1].freq[0] !== target) n++;
      return n;
    };
    const step = await slide(26), octave = await slide(36);
    expect(step).toBeGreaterThan(0);
    expect(Math.abs(step - octave)).toBeLessThanOrEqual(1);
    expect(octave).toBeLessThanOrEqual(Math.ceil(frames));
  });

  // Source: public/data/songs/goat-tracker-ultra/LMan/$3LMan-SID-Chip-Club-Menu.sng (50 Hz, tempo 6).
  // Instrument 02 "Acid": AD 00, SR E4, first wave 09, gate timer 02, wave rows 09-0A `21 00 / FF 00`,
  // filter rows 06-0B `90 F1 / 00 1A / 02 FA / 04 FE / 00 01 / FF 00`.
  // Instrument 08 "Acid Accent": same envelope and wave, filter rows 0C-10 `90 F1 / 00 2A / 02 F2 / 04 FE / FF 00`.
  // Slide: pattern 05 `F-3 08 000 | G-2 02 302`, speed table row 02 = `02 AA`.
  it('303 default compiles to the bytes of LMan\'s "Acid" and "Acid Accent" instruments', () => {
    const patch = compileSid303(DEFAULT_SID303, 0, 1);
    const rows = (p: Sid303Rows) => p.left.map((l, i) => `${hex(l)} ${hex(p.right[i])}`);
    const [normal, accent, normalHeld, accentHeld] = patch.voices;
    expect(rows(normal.filter)).toEqual(['90 F1', '00 1A', '02 FA', '02 FD', '01 FC', '00 01', 'FF 00']);
    expect(rows(accent.filter)).toEqual(['90 F1', '00 2A', '02 F2', '02 FD', '01 FC', '00 01', 'FF 00']);
    for (const v of patch.voices) {
      expect([v.ad, v.sr, v.firstwave]).toEqual([0x00, 0xe4, 0x21]); // SID-NOTES-CUT-OFF: no test bit
      expect(v.wave.left).toEqual([0x21, 0xff]);
    }
    expect(rows(normalHeld.filter)).toEqual(rows(normal.filter));
    expect(rows(accentHeld.filter)).toEqual(rows(accent.filter));
    expect(SID303_GATETIMER).toBe(0x41); // SID-NOTES-CUT-OFF: no early gate-off, no hard restart (LMan: $02)
    expect(patch.pulse).toBeNull();
    expect(Math.abs(patch.slideSpeed - 0x02aa) / 0x02aa).toBeLessThan(0.01);
    expect(sid303CutoffCurve(1, 25, 119.5, 50, 0, 0)).toEqual([26, 20, 14, 11, 8, 4, 1]); // LMan: 26 20 14 12 10 8 6 1; our tail falls to the base in a line
    expect(sid303CutoffCurve(1, 25, 119.5, 50, 16, 0)).toEqual([42, 28, 14, 11, 8, 4, 1]);
    expect(sid303CutoffCurve(0, 128, 119.5, 50, 128, 0)).toEqual([255, 162, 67, 50, 34, 17, 0]); // knob range: register 0 to the top
    // Decay knob 0 (20 ms = 1 frame) falls to the base too; it rested on the knee (68) and held the filter open.
    expect(sid303CutoffCurve(1, 128, 20, 50, 0, 0)).toEqual([129, 1]);
    expect(sid303CutoffCurve(1, 128, 20, 50, 128, 0)).toEqual([255, 1]);
  });

  it('303 trace: saw + gate note start (no test bit), gate held into the next note, cutoff 42 and 26 falling per frame, saw only', async () => {
    const f = await trace();
    const acc = f.findIndex((x) => x.ctl[0] & 1);
    const nor = acc + 12; // two rows at tempo 6
    expect([f[acc].ctl[0], f[nor].ctl[0]]).toEqual([0x21, 0x21]); // note init frame plays the wave, no test-bit gap
    // SID-NOTES-CUT-OFF: saw + gate on every frame from the first note through the second; LMan's $02 dropped it for 2 of 6.
    expect(f.slice(acc, nor + 10).map((x) => x.ctl[0])).toEqual(Array(nor + 10 - acc).fill(0x21));
    expect([f[acc + 1].ad[0], f[acc + 1].sr[0]]).toEqual([0x00, 0xe4]);
    expect(f[acc + 1].resRoute).toBe(0xf1); // resonance 15, voice 1
    expect(f[acc + 1].mode & 0x70).toBe(0x10); // low pass
    expect(f.slice(acc + 1, acc + 9).map((x) => x.cut)).toEqual([42, 28, 14, 11, 8, 4, 1, 1]);
    expect(f.slice(nor + 1, nor + 9).map((x) => x.cut)).toEqual([26, 20, 14, 11, 8, 4, 1, 1]);
  }, 30000);

  it('accent as an effect: normal instrument + command A to the accent filter program plays the accent cutoff curve; a slide row does not restart the filter', async () => {
    const accentPtr = 1 + compileSid303(DEFAULT_SID303, 0, 1).voices[0].filter!.left.length; // trace() puts the programs back to back
    const f = await trace([[[24, 1, 0x0a, accentPtr], null, [24, 1], null, [36, 1, 3, 0], null]]);
    const acc = f.findIndex((x) => x.ctl[0] & 1);
    expect(f.slice(acc + 1, acc + 9).map((x) => x.cut)).toEqual([42, 28, 14, 11, 8, 4, 1, 1]);
    expect(f.slice(acc + 13, acc + 21).map((x) => x.cut)).toEqual([26, 20, 14, 11, 8, 4, 1, 1]);
    expect(f.slice(acc + 25, acc + 33).every((x) => x.cut === 1)).toBe(true); // command 3 row: filter program not restarted
  }, 30000);

  it('wah loop: the cutoff swings 4 .. 132 .. 4 every 8 frames while the note sounds (Rivalry Wahbass filter loop)', async () => {
    const wah = ACID_MODES.find((m) => m.name === 'Wah Bass')!;
    const f = await trace([[[24, 1], null, null, null, null, null, null, null]], { ...DEFAULT_SID303, ...wah.knobs, acid: wah.acid });
    const on = f.findIndex((x) => x.ctl[0] & 1);
    const swing = [4, 36, 68, 100, 132, 100, 68, 36];
    expect(f.slice(on + 1, on + 25).map((x) => x.cut)).toEqual([...swing, ...swing, ...swing]);
    expect(parseAcidName(acidName(wah.acid))?.envelope).toBe('wah'); // fourth envelope: the name digit is hexadecimal
  }, 30000);

  // Measured 2026-12-15: Gate Length 0.5 = 8 hold frames + the note start frame; the note start has no test bit (no $09).
  it('gate length below 1: the gate is on for 9 frames at Gate Length 0.5, then the sawtooth runs on with the gate off', async () => {
    const f = await trace([[[24, 1], null, null, null, null, null, null, null]], { ...DEFAULT_SID303, gateLength: 0.5 });
    const on = f.findIndex((x) => x.ctl[0] & 1);
    expect(f.slice(on, on + 12).map((x) => x.ctl[0])).toEqual([...Array(9).fill(0x21), 0x20, 0x20, 0x20]);
  }, 30000);

  it('kick: test-bit init, noise click, triangle drop B-2 -> G-1, low pass 48 falling; hats: short unfiltered noise gates', async () => {
    const f = await trace();
    const [k] = onsets(f, 1);
    console.log('kick', f.slice(k - 1, k + 12).map((x) => `${hex(x.ctl[1])}/${x.freq[1].toString(16)}/${x.cut}/${hex(x.resRoute)}`).join(' '));
    expect(f.slice(k - 1, k + 5).map((x) => x.ctl[1])).toEqual([0x08, 0x81, 0x11, 0x11, 0x11, 0x11]);
    expect([near(f[k].freq[1], pal('G7')), near(f[k + 1].freq[1], pal('B2')), near(f[k + 4].freq[1], pal('G1'))]).toEqual([true, true, true]);
    expect(f[k].cut).toBe(48);
    for (let i = k; i < k + 5; i++) expect(f[i + 1].cut).toBeLessThan(f[i].cut);
    expect(f[k].resRoute).toBe(0x23);
    // SID-KICK-PLUCK: one boom, no closing pluck. The pitch never climbs back to the played note after the drop
    // (a $00 note byte on the delay row did that), and the envelope is one decay (sustain 0) that the gate-off keeps.
    for (let i = k + 1; i < Math.min(k + 20, f.length - 1); i++) expect(f[i + 1].freq[1]).toBeLessThanOrEqual(f[i].freq[1]);
    // Decay/release 9 (was 7: 36% after 50 ms, the kick half as loud as the 303 over 120 ms).
    // Release 9 runs from the wave table (gate held, decay 9 = the same curve), so the note-init frame writes SR $00:
    // a release period on that frame wrapped the attack counter and made the hit 1.7 frames late against the 303.
    expect([f[k].ad[1], f[k].sr[1]]).toEqual([0x09, 0x00]);
    const hats = onsets(f, 2);
    console.log('hats', hats.map((h) => f.slice(h - 1, h + 5).map((x) => `${hex(x.ctl[2])}/${hex(x.ad[2])}${hex(x.sr[2])}`).join(' ')).join(' | '));
    expect(hats.map((h) => f[h - 1].ctl[2])).toEqual([0x08, 0x08, 0x08]); // every hat starts from the test bit
    expect(hats.map((h) => gateRun(f, 2, h))).toEqual(GATES);
    expect(f[hats[2] + 3].freq[2]).toBe(f[hats[2]].freq[2]); // Soft hat keeps its pitch through the delay row
    expect(f.slice(0, 48).every((x) => (x.resRoute & 4) === 0)).toBe(true); // hats unfiltered
  }, 30000);
});

// 808_Love drum techniques with our own values (thoughts/shared/research/2026-12-14-lman-drums-technique.md), traced at
// 50 Hz. Kit slots: 9 snare tone, 10 snare noise, 11 clap, 12/13 cowbell low/high, 14-16 toms. One note row = 6 frames.
const _ = null;
const KIT808: Cells = [
  [[24, 9], _, [24, 11], _, _, _, [24, 14], _, _, _, _, _],
  [[24, 10], _, _, _, [24, 12], _, _, _, [24, 15], _, _, _],
  [_, _, _, _, [24, 13], _, _, _, _, _, [24, 16], _],
];
/** PAL SID frequency register of a GoatTracker note name (A-3 = 220 Hz, as absNote counts). */
const pal = (name: string) => {
  const m = /^([A-G])(#?)(\d)$/.exec(name)!;
  const n = 'C D EF G A B'.indexOf(m[1]) + (m[2] ? 1 : 0) + 12 * Number(m[3]);
  return Math.min(0xffff, Math.round((220 * 2 ** ((n - 45) / 12) * 16777216) / 985248));
};
/** True when the 16-bit SID frequency is within half a semitone of the target register value. */
const near = (got: number, want: number) => Math.abs(12 * Math.log2(got / want)) < 0.5;
const show = (f: Frame[], v: number, at: number, n: number) => f.slice(at - 1, at + n).map((x) => `${hex(x.ctl[v])}/${x.freq[v].toString(16)}/${x.cut}/${hex(x.resRoute)}/${hex(x.mode)}`).join(' ');

describe('808_Love drum techniques, our values (8580, 50 Hz trace)', () => {
  it('snare: triangle body G-5 -> C-5 on one voice, D-7 noise on the next, same frame, both unfiltered', async () => {
    const f = await trace(KIT808);
    const [t] = onsets(f, 0), [n] = onsets(f, 1);
    console.log('snare tone', show(f, 0, t, 5), '| noise', show(f, 1, n, 4));
    expect(n).toBe(t);
    expect(f[t - 1].ctl[0]).toBe(0x08);
    expect(f.slice(t, t + 4).map((x) => x.ctl[0])).toEqual([0x11, 0x11, 0x11, 0x10]);
    expect([near(f[t].freq[0], pal('G5')), near(f[t + 1].freq[0], pal('C5'))]).toEqual([true, true]);
    expect(f.slice(n, n + 3).map((x) => x.ctl[1])).toEqual([0x81, 0x81, 0x81]); // release from the table: gate held, decay = release
    expect([near(f[n].freq[1], pal('D7')), near(f[n + 1].freq[1], pal('A6'))]).toEqual([true, true]);
    expect([f[t].ad[0], f[t].sr[0], f[n].ad[1], f[n].sr[1]]).toEqual([0x26, 0x00, 0x05, 0x00]); // release nibbles move to the wave table (SR $00 on the note-init frame)
    expect(f.slice(t, t + 4).every((x) => (x.resRoute & 3) === 0)).toBe(true);
  }, 30000);

  it('clap: test-bit held, noise burst / gap / burst, resonant high pass on voice 1, cutoff 20 falling', async () => {
    const f = await trace(KIT808);
    const c = onsets(f, 0)[1];
    console.log('clap', show(f, 0, c, 5));
    expect(f.slice(c - 1, c + 4).map((x) => x.ctl[0])).toEqual([0x08, 0x81, 0x89, 0x81, 0x81]);
    expect([near(f[c].freq[0], pal('A6')), near(f[c + 2].freq[0], pal('F6'))]).toEqual([true, true]);
    expect(f[c].resRoute).toBe(0xd1);
    expect(f[c].mode & 0xf0).toBe(0x40);
    expect(f[c].cut).toBe(20);
    expect(f[c + 2].cut).toBeLessThan(20);
  }, 30000);

  it('cowbell: voices 2 and 3 together, pulse then saw with the pitch toggle, gate off on frame 3', async () => {
    const f = await trace(KIT808);
    const [lo] = onsets(f, 1).slice(1), [hi] = onsets(f, 2);
    console.log('cowbell low', show(f, 1, lo, 3), '| high', show(f, 2, hi, 3));
    expect(hi).toBe(lo);
    expect(f.slice(lo, lo + 3).map((x) => [x.ctl[1], x.ctl[2]])).toEqual([[0x41, 0x41], [0x21, 0x21], [0x20, 0x20]]);
    expect([near(f[lo].freq[1], pal('D5')), near(f[lo + 1].freq[1], pal('C#5')), near(f[hi].freq[2], pal('A5')), near(f[hi + 1].freq[2], pal('G#5'))]).toEqual([true, true, true, true]);
    expect([f[lo].ad[1], f[lo].sr[1]]).toEqual([0x23, 0x00]);
  }, 30000);

  it('toms: pulse click at D-5, triangle drop to A-2 / D-3 / G-3, gate 5 frames, unfiltered', async () => {
    const f = await trace(KIT808);
    const toms = [[0, onsets(f, 0)[2]], [1, onsets(f, 1)[2]], [2, onsets(f, 2)[1]]] as const;
    const ends = ['A2', 'D3', 'G3'];
    toms.forEach(([v, t], i) => {
      console.log(`tom ${i}`, show(f, v, t, 6));
      expect(f.slice(t, t + 6).map((x) => x.ctl[v])).toEqual([0x41, 0x11, 0x11, 0x11, 0x11, 0x10]);
      expect(near(f[t].freq[v], pal('D5'))).toBe(true);
      expect(f[t + 1].freq[v]).toBeGreaterThan(f[t + 2].freq[v]);
      expect(near(f[t + 2].freq[v], pal(ends[i]))).toBe(true);
      expect((f[t].resRoute >> v) & 1).toBe(0);
    });
  }, 30000);
});

describe('Accent Volume (8580, 50 Hz trace)', () => {
  const AV = { ...DEFAULT_SID303, accentVolume: 4 / 14 };
  const db = (a: number, b: number) => 20 * Math.log10(a / b);
  const tail = (f: Frame[], on: number) => f.slice(on + 12, on + 44).reduce((a, x) => a + x.rms, 0) / 32; // cutoff settled, many saw periods

  it('off leaves the patch bytes alone; on lowers normal sustain by the knob and keeps accents at E', () => {
    expect(compileSid303({ ...DEFAULT_SID303, accentVolume: 0 }, 0, 1)).toEqual(compileSid303(DEFAULT_SID303, 0, 1));
    const [normal, accent, normalHeld, accentHeld] = compileSid303(AV, 0, 1).voices;
    expect([normal.ad, normal.sr, normalHeld.sr, accent.sr, accentHeld.sr]).toEqual([0x0b, 0xa4, 0xa4, 0xe4, 0xe4]);
    expect(accent.wave.left.slice(0, 3)).toEqual([0xfa, 0xf6, 0x21]);
    expect(accent.wave.right[1]).toBe(0xe4);
    expect(sid303Gatetimer(AV)).toBe(0x01);
  });

  it('both carriers: accent instrument and command 8 play the accent cutoff and full sustain', async () => {
    const accentWave = (cfg: Sid303Config) => 1 + compileSid303(cfg, 0, 1).voices[0].wave.left.length; // trace() puts the programs back to back
    const song = (cfg: Sid303Config): Cells[number] => ([[24, 1], [24, 2], [24, 1, 0x08, accentWave(cfg)], [24, 1]] as Cells[number]).flatMap((n) => [n, ...Array(7).fill(null)]);
    const f = await trace([song(AV)], AV);
    const on = onsets(f, 0);
    expect(on.length).toBe(4);
    // Instrument: accent curve from the note start (its own FA row restarts it one frame on). Command 8: accent curve one frame late.
    expect(on.map((o) => f.slice(o + 1, o + 7).map((x) => x.cut))).toEqual([[26, 20, 14, 11, 8, 4], [42, 42, 28, 14, 11, 8], [26, 42, 28, 14, 11, 8], [26, 20, 14, 11, 8, 4]]);
    expect(on.map((o) => f[o + 3].sr[0])).toEqual([0xa4, 0xe4, 0xe4, 0xa4]);
    // Level with the filter open and no resonance: at the default resonance the tail is filter ringing, not the voice.
    const open = { ...AV, cutoff: 1, envMod: 0, resonance: 0 };
    const g = await trace([song(open)], open);
    const [nor, inst, cmd] = onsets(g, 0).map((o) => tail(g, o));
    console.log('Accent Volume 4/14 (A vs E sustain): instrument', db(inst, nor).toFixed(2), 'dB, command 8', db(cmd, nor).toFixed(2), 'dB');
    expect(db(inst, nor)).toBeGreaterThan(2.4);
    expect(Math.abs(db(cmd, inst))).toBeLessThan(0.1);
  }, 30000);

  it('why the hard restart: with the gate held ($41) a raised sustain decays the accent to silence', async () => {
    const f = await trace([[[24, 1], null, null, null, null, null, null, null, [24, 2], null, null, null, null, null, null, null]], AV, SID303_GATETIMER);
    const acc = 48 + f.findIndex((x) => x.ctl[0] & 1);
    console.log('held gate: normal tail', tail(f, acc - 12).toExponential(2), 'accent tail', tail(f, acc).toExponential(2));
    expect(tail(f, acc)).toBeLessThan(tail(f, acc - 48));
  }, 30000);
});
