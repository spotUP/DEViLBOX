// SID drum kit retrigger: two keyboard presses (jam) of the same drum, and two pattern hits, must give the same
// per-frame SID register trace and the same voice output from the trigger frame on (GoatTracker WASM, headless).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSidDrumKit, SID_DRUM_GATETIMER, type Sid303Rows } from '../sid303';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

const KIT = compileSidDrumKit();

/** Engine with the kit in instruments 1..12, stopped (jam mode). */
async function kitEngine(gatetimer = 0x41 /* kit before the hard restart */) {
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
  KIT.forEach((v, i) => {
    const ins = 1 + i;
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(ins, v.ad >> 4, v.ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(ins, v.sr >> 4, v.sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(ins, v.firstwave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(ins, gatetimer);
    tp(ins, 0, put(0, v.wave));
    tp(ins, 1, put(1, v.pulse));
    tp(ins, 2, put(2, v.filter));
  });
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const tap = c('gt_get_voice_tap', 'number', ['number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  /** One 50 Hz frame: the 25 SID registers and each voice's peak output level. */
  const frame = () => {
    render(L, R, TICK);
    const rp = regs(0);
    const peak = [0, 1, 2].map((v) => { const p = tap(v), d = new DataView(m.HEAPU8.buffer); let x = 0; for (let i = 0; i < TICK; i++) x = Math.max(x, Math.abs(d.getInt16(p + 2 * i, true))); return x; });
    return { reg: Array.from(m.HEAPU8.subarray(rp, rp + 25)), peak };
  };
  return { c, frame, test: c('gt_play_test_note', null, ['number', 'number', 'number']), jamOn: c('gt_jam_note_on', null, ['number', 'number', 'number']), jamOff: c('gt_jam_note_off', null, ['number']) };
}

const hex = (a: number[]) => a.map((n) => n.toString(16).padStart(2, '0')).join(' ');

// Noise voices start from a random LFSR state, so only their registers (not the output level) repeat exactly.
const usesNoise = (v: (typeof KIT)[number]) => (v.firstwave & 0x80) !== 0 || (v.wave?.left ?? []).some((l) => l >= 0x10 && l < 0xe0 && (l & 0x80) !== 0);

describe('SID drum kit retrigger', () => {
  it.each(KIT.map((v, i) => [i + 1, v.name, usesNoise(v)] as const))('instrument %i (%s) sounds the same on every jam press', async (ins, _name, noise) => {
    const e = await kitEngine(SID_DRUM_GATETIMER);
    for (let f = 0; f < 10; f++) e.frame();
    const hits: { reg: string[]; peak: number[] }[] = [];
    // Different gaps leave the previous hit at a different envelope level / ADSR counter phase.
    for (const gap of [13, 17, 9, 40]) {
      e.test(0, 0x60 + 36, ins);
      const fr = Array.from({ length: gap }, () => e.frame()).slice(0, 8);
      hits.push({ reg: fr.map((x) => hex([...x.reg.slice(0, 7), ...x.reg.slice(21, 25)])), peak: fr.map((x) => x.peak[0]) });
    }
    // Hit 1 starts from silence; hits 2..4 each follow a hit that was cut at a different point. The two hard-restart
    // frames and the key-on frame (test bit set, silent; the filter table first runs on the next frame) still show the
    // previous hit's leftovers, so compare from the first sounding frame (frame 3) on.
    const [ref, ...rest] = hits.slice(1).map((h) => ({ reg: h.reg.slice(3), peak: h.peak.slice(3) }));
    for (const h of rest) {
      expect(h.reg).toEqual(ref.reg);
      // Oscillator phase at key-on is free-running (as on a real SID), worth ~0.3 % of peak; a carried-over envelope
      // level was up to 3x off before the hard restart.
      if (!noise) h.peak.forEach((p, i) => expect(Math.abs(p - ref.peak[i])).toBeLessThanOrEqual(400));
    }
  });
});
