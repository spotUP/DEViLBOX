// SID 303 live knobs: gt_live_filter moves the filter of a note that is already sounding on the next
// playroutine frame, and in record mode writes GoatTracker C (cutoff) / B (filter control) into the
// current pattern row (GoatTracker WASM, headless).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { sid303SelfOsc, sid303VoiceOffset } from '../sid303KnobAdapter';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

const CUTOFF = 0x80, RES = 8, NOTE = 0x60 + 36;

/** Instrument 1: saw, filter program "set lowpass, resonance 8, voice 1; set cutoff 0x80; stop". */
async function engine() {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, 1);
  const setT = c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
  setT(0, 0, 0x21, 0x00); setT(0, 1, 0xff, 0x00); // wave: saw + gate, stop
  setT(2, 0, 0x90, (RES << 4) | 1); setT(2, 1, 0x00, CUTOFF); setT(2, 2, 0xff, 0x00);
  c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(1, 0, 0);
  c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(1, 15, 0);
  c('gt_set_instrument_firstwave', null, ['number', 'number'])(1, 0x21);
  c('gt_set_instrument_gatetimer', null, ['number', 'number'])(1, 2);
  const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
  tp(1, 0, 1); tp(1, 2, 1);
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  /** rms dBFS of the left output over `n` frames */
  const level = (n: number) => {
    let sum = 0;
    for (let i = 0; i < n; i++) { render(L, R, TICK); for (const v of new Float32Array(m.HEAPU8.buffer, L, TICK)) sum += v * v; }
    return 10 * Math.log10(sum / (n * TICK) + 1e-18);
  };
  const freq = () => { const p = regs(0); return m.HEAPU8[p] | (m.HEAPU8[p + 1] << 8); };
  /** Hz of the left output over `n` frames, from rising zero crossings (DC removed) */
  const pitch = (n: number) => {
    const buf: number[] = [];
    for (let i = 0; i < n; i++) { render(L, R, TICK); buf.push(...new Float32Array(m.HEAPU8.buffer, L, TICK)); }
    const mean = buf.reduce((a, v) => a + v, 0) / buf.length;
    const ups: number[] = [];
    for (let i = 1; i < buf.length; i++) if (buf[i - 1] - mean < 0 && buf[i] - mean >= 0) ups.push(i);
    return ((ups.length - 1) * SR) / (ups[ups.length - 1] - ups[0]);
  };
  const frame = () => { render(L, R, TICK); const p = regs(0); return { cut: m.HEAPU8[p + 0x16], ctrl: m.HEAPU8[p + 0x17], type: m.HEAPU8[p + 0x18] & 0x70 }; };
  const patPtr = c('gt_get_pattern_ptr', 'number', ['number']);
  const cell = (pat: number, row: number) => Array.from(m.HEAPU8.subarray(patPtr(pat) + row * 4, patPtr(pat) + row * 4 + 4));
  return {
    c, frame, freq, pitch, cell, level, mem: () => m.HEAPU8, live: c('gt_live_filter', 'number', ['number', 'number', 'number', 'number']),
    // voice -1 = the whole chip (always under SID); 0..2 = that voice's own filter (SID3)
    offset: (sid: number, cut: number, res: number, rec: number, voice = -1) =>
      c('gt_set_live_filter_offset', 'number', ['number', 'number', 'number', 'number', 'number'])(sid, cut, res, rec, voice),
  };
}

describe('SID 303 live filter knobs', () => {
  it('Accent Sweep reaches its peak after the Sweep Speed frames, and at once without a speed', async () => {
    const trace = async (...sweep: number[]) => {
      const e = await engine();
      e.c('gt_set_live_envelope', null, Array<string>(8 + sweep.length).fill('number'))(1, 1, 1, 10, 60, 20, 20, 0, ...sweep);
      e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, NOTE, 1);
      const cuts = Array.from({ length: 40 }, () => e.frame().cut);
      const top = Math.max(...cuts);
      return { cuts, top, at: cuts.indexOf(top) };
    };
    const old = await trace(), none = await trace(0, 0), fast = await trace(40, 1), slow = await trace(40, 8);
    expect(none.cuts).toEqual(old.cuts);
    expect(old.top).toBe(CUTOFF + 70);
    expect([fast.top, slow.top]).toEqual([old.top, old.top]);
    expect([fast.at - old.at, slow.at - old.at]).toEqual([1, 8]);
    expect(slow.cuts[old.at]).toBe(CUTOFF + 30);
  });

  it('a cutoff/resonance move under a held note reaches the filter registers on the next frame', async () => {
    const e = await engine();
    e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, NOTE, 1);
    let f = e.frame();
    for (let i = 0; i < 10; i++) f = e.frame();
    expect(f.cut).toBe(CUTOFF);
    expect(f.ctrl >> 4).toBe(RES);
    expect(e.live(1, 0x20, -1, 0)).toBe(-1); // stopped: nothing recorded
    f = e.frame();
    expect(f.cut).toBe(CUTOFF + 0x20);
    expect(f.ctrl >> 4).toBe(RES);
    e.live(1, 0, 3, 0);
    f = e.frame();
    expect(f.cut).toBe(CUTOFF + 0x20);
    expect(f.ctrl).toBe((3 << 4) | 1);
    // Another instrument range does not touch this note
    e.live(5, -0x40, 15, 0);
    expect(e.frame().cut).toBe(CUTOFF + 0x20);
  });

  it('record mode writes C / B filter commands into the playing row, never over a note or another command', async () => {
    const e = await engine();
    const set = e.c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number']);
    set(0, 0, NOTE, 1, 0, 0);
    set(0, 4, 0xbd, 0, 3, 0x10); // a slide row stays a slide
    e.c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
    for (let i = 0; i < 3; i++) e.frame();
    // Fetched row is the note row: the note's filter program owns it, nothing written
    expect(e.live(1, 0x10, -1, 1)).toBe(-1);
    for (let i = 0; i < 8; i++) e.frame(); // speed 6: row 1 is now fetched
    expect(e.live(1, 0x10, -1, 1)).toBe(0);
    const cut = e.frame().cut;
    const recorded = [1, 2, 3].map((r) => e.cell(0, r)).find((x) => x[2] === 12);
    expect(recorded?.[3]).toBe(cut);
    for (let i = 0; i < 6; i++) e.frame(); // next row
    expect(e.live(1, 0, 5, 1)).toBe(0);
    expect(e.frame().ctrl).toBe((5 << 4) | 1);
    expect([1, 2, 3].map((r) => e.cell(0, r)).filter((x) => x[2] === 11).map((x) => x[3])).toEqual([(5 << 4) | 1]);
    for (let i = 0; i < 12; i++) e.frame(); // reach row 4
    e.live(1, 0x08, -1, 1);
    expect(e.cell(0, 4).slice(2)).toEqual([3, 0x10]);
    expect(e.cell(0, 0)).toEqual([NOTE, 1, 0, 0]);
  });

  it('the voice cutoff is an octave shift with a floor, and the knob bottom never silences the chip (8580)', async () => {
    const e = await engine();
    e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, NOTE, 1);
    for (let i = 0; i < 10; i++) e.frame();
    e.live(1, 0x10 - CUTOFF, -1, 0); // song cutoff 0x10 (~800 Hz on the 8580)
    expect(e.frame().cut).toBe(0x10);
    e.offset(0, -300, 0, 0); // knob 0: -3 octaves would be ~100 Hz, the floor (~314 Hz) holds it
    const floor = e.frame().cut;
    expect(floor).toBeGreaterThanOrEqual(5);
    expect(floor).toBeLessThanOrEqual(8);
    e.live(1, 2 - 0x10, -1, 0); // the song itself writes below the floor: kept as written
    expect(e.frame().cut).toBe(2);
    e.live(1, 0x10 - 2, -1, 0);
    e.offset(0, 150, 0, 0);
    const half = e.frame().cut;
    e.offset(0, 300, 0, 0);
    const full = e.frame().cut;
    expect(half).toBeGreaterThan(0x10 * 2); // +1.5 octaves
    expect(full).toBeGreaterThanOrEqual(half * 1.8); // the top half keeps brightening: another 1.5 octaves
    e.offset(0, 0, 0, 0);
    expect(e.frame().cut).toBe(0x10); // center = the song as written
  });

  it('resonance above the nibble range forces nibble 15 plus band pass (squelch) or band pass only (scream), live only', async () => {
    const e = await engine();
    e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, NOTE, 1);
    for (let i = 0; i < 10; i++) e.frame();
    expect(e.frame().type).toBe(0x10);
    e.offset(0, 0, 16, 0);
    let f = e.frame();
    expect(f.type).toBe(0x30);
    expect(f.ctrl >> 4).toBe(15);
    e.offset(0, 0, 17, 0);
    f = e.frame();
    expect(f.type).toBe(0x20);
    expect(f.ctrl >> 4).toBe(15);
    e.offset(0, 0, 0, 0);
    f = e.frame();
    expect(f.type).toBe(0x10);
    expect(f.ctrl >> 4).toBe(RES);
  });

  it('the voice offset goes back to none when a new song starts', async () => {
    const e = await engine();
    const base = e.frame().cut;
    e.offset(0, 100, 17, 0);
    expect(e.frame().cut).toBeGreaterThan(base);
    e.c('gt_new_song', null, [])();
    const f = e.frame();
    expect(f.cut).toBe(base);
    expect(f.type).not.toBe(0x20);
  });

  it('a voice knob turn recorded while off-center plays back as heard, not shifted twice', async () => {
    const e = await engine();
    e.c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number'])(0, 0, NOTE, 1, 0, 0);
    const play = () => e.c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
    play();
    for (let i = 0; i < 11; i++) e.frame(); // row 1 fetched
    e.offset(0, 50, 0, 0); // knob off-center (+half an octave), not recorded
    const standing = e.frame().cut;
    expect(standing).toBeGreaterThan(CUTOFF);
    expect(e.offset(0, 100, 0, 1)).toBe(0); // recorded turn: another half octave
    const heard = e.frame().cut;
    expect(heard).toBeGreaterThan(standing);
    // The row holds the song's value moved by the turn's half octave through the same curve, without the standing shift
    expect([1, 2, 3].map((r) => e.cell(0, r)).filter((x) => x[2] === 12).map((x) => x[3])).toEqual([standing]);
    // Play it again with the knob where it was left: the recorded row sounds as heard
    play();
    let cuts: number[] = [];
    for (let i = 0; i < 22; i++) cuts.push(e.frame().cut);
    const noteRow = cuts.indexOf(standing); // note row: song filter + standing shift, as before the turn
    expect(noteRow).toBeGreaterThanOrEqual(0);
    expect(cuts.lastIndexOf(heard)).toBeGreaterThan(noteRow);
    expect(Math.max(...cuts)).toBe(heard);
    // The knob stays continuous: back to center lowers everything by the standing half octave
    e.offset(0, 0, 0, 0);
    play();
    cuts = [];
    for (let i = 0; i < 22; i++) cuts.push(e.frame().cut);
    const fresh = cuts.slice(cuts.findIndex((c) => c !== heard));
    expect(Math.max(...fresh)).toBeLessThan(heard);
    expect(Math.abs(Math.max(...fresh) - CUTOFF)).toBeLessThanOrEqual(2);
  });

  it('the scream zone stays audible at every cutoff knob position: within 9 dB of the squelch zone, band pass peak kept', async () => {
    // Owner report: resonance above 90 % cut the audio. Band pass far above a bass note passes almost none of it.
    for (const cutKnob of [-300, 0, 300]) {
      const lv: number[] = [];
      for (const res of [16, 17]) {
        const e = await engine();
        e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, 0x60 + 24, 1); // C-2, a 303 bass note
        e.offset(0, cutKnob, res, 0);
        e.level(10);
        const f = e.frame();
        if (res === 17) expect(f.type).toBe(0x20);
        lv.push(e.level(30));
      }
      expect(lv[1], `cutoff knob ${cutKnob}: squelch ${lv[0].toFixed(1)} dB, scream ${lv[1].toFixed(1)} dB`).toBeGreaterThan(lv[0] - 9);
    }
  });

  it('Tone moves the whole voice by the knob cents: frequency register and audio pitch at +50 and -50', async () => {
    const freqAt = async (cents: number) => {
      const e = await engine();
      e.c('gt_set_live_tune', null, ['number', 'number'])(0, cents);
      e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, NOTE, 1);
      e.level(10);
      return { reg: e.freq(), hz: e.pitch(50) };
    };
    const center = await freqAt(0);
    for (const knob of [1, 0]) {
      const cents = sid303VoiceOffset('tuning', knob);
      const t = await freqAt(cents);
      expect(1200 * Math.log2(t.reg / center.reg)).toBeCloseTo(cents, 0);
      // audio: rising zero crossings over 1 s of saw, within 3 cents
      expect(Math.abs(1200 * Math.log2(t.hz / center.hz) - cents)).toBeLessThan(3);
    }
  });

  it('Resonance 0.5..0.7 is not dead on a set already at nibble 15: the lift past 15 adds band pass (squelch)', async () => {
    const e = await engine();
    e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, NOTE, 1);
    e.level(5); // the note must be sounding before gt_live_filter finds its channel
    e.live(1, 0, 15, 0); // the song's filter at full resonance
    const at = (knob: number) => { e.offset(0, 0, sid303VoiceOffset('resonance', knob), 0); return e.frame(); };
    expect(at(0.5)).toMatchObject({ type: 0x10, ctrl: 0xf1 });
    for (const knob of [0.55, 0.6, 0.69]) expect(at(knob), `knob ${knob}`).toMatchObject({ type: 0x30, ctrl: 0xf1 });
    expect(at(0.8).type).toBe(0x30);
    expect(at(0.95).type).toBe(0x20);
    // a set below 15 still lifts the nibble first
    e.live(1, 0, 8, 0);
    expect(at(0.55)).toMatchObject({ type: 0x10, ctrl: 0xc1 });
  });
});

describe('SID 303 fake self-oscillation', () => {
  it('is off below 95 % resonance, triangle from there, ring grit from 97.5 %', () => {
    expect(sid303SelfOsc(0.94).level).toBe(0);
    expect(sid303SelfOsc(0.96).wave).toBe(0x10);
    expect(sid303SelfOsc(0.96).level).toBeGreaterThan(0);
    expect(sid303SelfOsc(1)).toEqual({ level: 15, wave: 0x14 });
  });

  it('voice 1 of the second SID chip tracks the cutoff register frame by frame (sweep), gated with the 303 voice; level 0 leaves the chip silent', async () => {
    const e = await engine();
    const regs = e.c('gt_get_sid_registers', 'number', ['number']);
    const set = e.c('gt_set_live_self_osc', null, ['number', 'number', 'number']);
    const setT = e.c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
    // filter program: low pass res 8 voice 1, cutoff 0x08, then +1 per frame (stays below the 3848 Hz oscillator ceiling)
    setT(2, 1, 0x00, 0x08); setT(2, 2, 0x20, 0x01); setT(2, 3, 0xff, 0x00);
    const snap = () => { e.frame(); return Array.from(e.mem().subarray(regs(1), regs(1) + 0x19)); };
    e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, NOTE, 1);
    let r = snap();
    expect(r.slice(0, 0x18).every((v) => v === 0)).toBe(true); // level 0: the second chip is untouched (0x18: the playroutine writes the volume to every chip)
    set(0, 8, 0x10);
    const seen: Array<[number, number]> = [];
    for (let i = 0; i < 30; i++) { r = snap(); seen.push([r[0x16], r[0] | (r[1] << 8)]); }
    expect(r[4]).toBe(0x11); // triangle + gate
    expect(r[6]).toBe(0x80); // sustain 8
    expect(r[0x17] & 0x0f).toBe(1); // voice 1 through the mirrored filter
    const moving = seen.filter((_, i) => i > 0 && seen[i - 1][0] !== seen[i][0]);
    expect(moving.length).toBeGreaterThan(10);
    for (let i = 1; i < seen.length; i++) {
      if (seen[i][0] > seen[i - 1][0]) expect(seen[i][1]).toBeGreaterThan(seen[i - 1][1]);
      if (seen[i][0] === seen[i - 1][0]) expect(seen[i][1]).toBe(seen[i - 1][1]);
    }
    set(0, 8, 0x14); // Scream Grit: voice 1 is ring-modulated by voice 3, which runs silent at the 303's pitch
    r = snap();
    expect(r[4]).toBe(0x15);
    const p0 = regs(0);
    expect([r[14], r[15], r[18]]).toEqual([e.mem()[p0], e.mem()[p0 + 1], 0]);
    set(0, 0, 0x10);
    r = snap();
    expect(r.slice(0, 0x18).every((v) => v === 0)).toBe(true); // released
  });

  it('song playback: the acid test song plays all three voices of its one SID; the tone goes to the second chip, every song register as without it', async () => {
    const song = readFileSync(join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-acid-test.sng'));
    const run = async (level: number, offAt = Infinity) => {
      const m = await load();
      const c = m.cwrap.bind(m);
      c('gt_init', null, ['number', 'number'])(SR, 1);
      const p = m._malloc(song.length); m.HEAPU8.set(song, p);
      expect(c('gt_load_sng', 'number', ['number', 'number'])(p, song.length)).toBe(1);
      c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
      const selfOsc = c('gt_set_live_self_osc', null, ['number', 'number', 'number']);
      selfOsc(0, level, 0x10);
      const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4), regs = c('gt_get_sid_registers', 'number', ['number']);
      const chip0: number[][] = [];
      let energy = 0;
      for (let i = 0; i < 20; i++) {
        if (i === offAt) selfOsc(0, 0, 0x10);
        c('gt_render_audio', null, ['number', 'number', 'number'])(L, R, TICK);
        chip0.push(Array.from(m.HEAPU8.subarray(regs(0), regs(0) + 0x19)));
        for (const v of new Float32Array(m.HEAPU8.buffer, R, TICK)) energy += v * v;
      }
      return { chip0, energy, chip1: Array.from(m.HEAPU8.subarray(regs(1), regs(1) + 0x19)) };
    };
    const on = await run(6), off = await run(0);
    expect(on.chip0).toEqual(off.chip0); // every song register, every frame, as without the effect
    expect(on.chip1[4]).toBe(0x10 | (on.chip0[19][4 + 7 * 0] & 1)); // triangle, gated with the 303 voice (voice 1)
    expect(on.chip1[6]).toBe(0x60); // sustain 6
    expect(on.chip1[0] | (on.chip1[1] << 8)).toBeGreaterThan(0); // pitched at the cutoff
    expect(on.chip1[0x17] & 0x0f).toBe(1); // voice 1 through the filter
    expect([on.chip1[0x15], on.chip1[0x16], on.chip1[0x17] & 0xf0, on.chip1[0x18]]).toEqual([on.chip0[19][0x15], on.chip0[19][0x16], on.chip0[19][0x17] & 0xf0, on.chip0[19][0x18]]); // filter mirrored
    expect(on.energy).not.toBe(off.energy); // the second chip is mixed into the output
    expect(off.chip1.slice(0, 0x18).every((v) => v === 0)).toBe(true); // effect off: second chip untouched
    expect((await run(6, 10)).chip1.slice(0, 0x18).every((v) => v === 0)).toBe(true); // turned off: second chip released
  });

  it('audio: the self-oscillation pitch is the cutoff and moves with the Cutoff knob (303 voice silent)', async () => {
    const e = await engine();
    const setT = e.c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
    const regs = e.c('gt_get_sid_registers', 'number', ['number']);
    setT(0, 0, 0x01, 0x00); // 303 voice: gate only, no waveform, so the output is the free voice alone
    e.c('gt_set_instrument_firstwave', null, ['number', 'number'])(1, 0x01);
    e.c('gt_set_live_self_osc', null, ['number', 'number', 'number'])(0, 15, 0x10);
    e.c('gt_play_test_note', null, ['number', 'number', 'number'])(0, NOTE, 1);
    const hzAt = (knob: number) => {
      e.offset(0, knob, 0, 0);
      for (let i = 0; i < 5; i++) e.frame();
      const p = regs(1);
      const want = ((e.mem()[p] | (e.mem()[p + 1] << 8)) * 985248) / 16777216;
      return { want, got: e.pitch(40) };
    };
    // knob -300 / -200: cutoff ~850 / ~1650 Hz, below the oscillator ceiling (freq register 0xffff = 3848 Hz PAL)
    const lo = hzAt(-300), hi = hzAt(-200);
    expect(Math.abs(lo.got / lo.want - 1)).toBeLessThan(0.02);
    expect(Math.abs(hi.got / hi.want - 1)).toBeLessThan(0.02);
    expect(hi.got / lo.got).toBeGreaterThan(1.5); // +1 octave on the cutoff knob
  });
});
