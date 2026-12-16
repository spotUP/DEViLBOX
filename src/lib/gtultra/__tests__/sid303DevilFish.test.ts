// Devil Fish mode of the SID 303: pure-function checks, then register traces and audio levels from the
// GoatTracker playroutine + reSID (the WASM the app plays), including the measurements behind the
// features the mode leaves out (overdrive, accumulating sweep).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { filterProgramValues } from '../sid303AcidModes';
import { compileSid303, DEFAULT_SID303, SID303_GATETIMER, sid303BaseRegister, sid303DepthRegisters, sid303Names, type Sid303Config, type Sid303Voice } from '../sid303';
import { DEFAULT_DEVILFISH, DEVILFISH_PRESETS, devilFishName, parseDevilFishName, type DevilFishConfig } from '../sid303DevilFish';

const DIR = join(__dirname, '../../../../public/gtultra');
const SR = 48000, TICK = SR / 50, ROWS = 16;

interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: number[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

/** Play C-2 on row 0 with instrument `ins` (1-based index into `voices`) on the 8580 for 16 rows; per frame: cutoff register, gate, RMS. */
async function play(voices: Sid303Voice[], ins: number) {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, 1);
  const setT = c('gt_set_table_entry', null, ['number', 'number', 'number', 'number']);
  const rows = [1, 1, 1, 1];
  const put = (t: number, r: { left: number[]; right: number[] }) => {
    const start = rows[t];
    r.left.forEach((l, i) => setT(t, start - 1 + i, l, r.right[i]));
    rows[t] += r.left.length;
    return start;
  };
  const tp = c('gt_set_instrument_table_ptr', null, ['number', 'number', 'number']);
  voices.forEach((v, i) => {
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(1 + i, v.ad >> 4, v.ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(1 + i, v.sr >> 4, v.sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(1 + i, v.firstwave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(1 + i, SID303_GATETIMER);
    tp(1 + i, 0, put(0, v.wave));
    tp(1 + i, 2, put(2, v.filter));
  });
  c('gt_set_pattern_length', null, ['number', 'number'])(0, ROWS);
  const p0 = c('gt_get_pattern_ptr', 'number', ['number'])(0);
  for (let r = 0; r < ROWS; r++) m.HEAPU8.set(r ? [0xbd, 0, 0, 0] : [0x60 + 24, ins, 0, 0], p0 + r * 4);
  m.HEAPU8[p0 + ROWS * 4] = 0xff;
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
  const frames: Array<{ gate: number; cut: number; rms: number; audio: Float32Array }> = [];
  for (let f = 0; f < 6 * ROWS - 8; f++) {
    render(L, R, TICK);
    const rp = regs(0), h = m.HEAPU8;
    const audio = new Float32Array(h.buffer, L, TICK).slice(); // the module exports no HEAPF32
    frames.push({ gate: h[rp + 4] & 1, cut: h[rp + 0x16], rms: Math.sqrt(audio.reduce((s, x) => s + x * x, 0) / TICK), audio });
  }
  const on = frames.findIndex((x, i) => i > 0 && x.gate && !frames[i - 1].gate) + 1; // programs start one frame after note init
  return frames.slice(on);
}

const db = (a: number, b: number) => 20 * Math.log10(a / b);
const df = (over: Partial<DevilFishConfig>): Sid303Config => ({ ...DEFAULT_SID303, devilFish: { ...DEFAULT_DEVILFISH, ...over } });
const report: string[] = [];

describe('SID 303 Devil Fish (compiler)', () => {
  it('leaves the plain 303 byte-identical and keeps its knobs in the third instrument name', () => {
    expect(compileSid303({ ...DEFAULT_SID303 }, 1)).toEqual(compileSid303(DEFAULT_SID303, 1));
    expect(sid303Names(DEFAULT_SID303, 0)[2]).toBe('303L Slide');
    const cfg: DevilFishConfig = { accentDecay: 1, accentSweep: 0, softAttack: 51 / 255, filterFm: 102 / 255, sweepSpeed: 'slow' };
    expect(devilFishName(cfg)).toBe('303D FF0033662');
    expect(parseDevilFishName(sid303Names({ ...DEFAULT_SID303, devilFish: cfg }, 0)[2])).toEqual(cfg);
    expect(parseDevilFishName('303L Slide')).toBeUndefined();
  });

  it('changes only the accent filter and the normal attack; every preset fits the filter table budget', () => {
    const plain = compileSid303(DEFAULT_SID303, 1), fish = compileSid303(df({ softAttack: 1 }), 1);
    expect(fish.voices[0].filter).toEqual(plain.voices[0].filter); // Normal Decay is the Decay knob
    expect(fish.voices[1].filter).not.toEqual(plain.voices[1].filter);
    expect(fish.voices.map(v => v.ad)).toEqual([0x90, 0x00, 0x90, 0x00]); // accents keep the hard attack
    expect(fish.voices.map(v => v.wave)).toEqual(plain.voices.map(v => v.wave));
    for (const p of DEVILFISH_PRESETS) {
      const patch = compileSid303({ ...DEFAULT_SID303, ...p.knobs, devilFish: p.devilFish }, 1);
      const rows = patch.voices[0].filter.left.length + patch.voices[1].filter.left.length;
      expect(rows, p.name).toBeLessThanOrEqual(100); // of 255 filter rows, shared with the rest of the song
      expect(patch.voices[1].filter.left.at(-1)).toBe(0xff);
    }
  });
});

describe('SID 303 Devil Fish (GoatTracker + reSID 8580 measurements)', () => {
  it('accent sweep rises to a higher, later peak at three speeds; accent decay is separate from normal decay', async () => {
    const plainPatch = compileSid303(DEFAULT_SID303, 1);
    const plainAccent = await play(plainPatch.voices, 2);
    const peakOf = (f: Array<{ cut: number }>) => { const peak = Math.max(...f.map(x => x.cut)); return { peak, at: f.findIndex(x => x.cut === peak) }; };
    const framesToBase = (f: Array<{ cut: number }>) => f.findIndex(x => x.cut <= 1);
    const plain = peakOf(plainAccent);
    expect(plain).toEqual({ peak: 42, at: 0 }); // LMan accent: starts at its peak
    report.push(`plain accent: cutoff peak ${plain.peak} at frame ${plain.at}, at base after ${framesToBase(plainAccent)} frames`);
    const expectAt = { fast: 1, normal: 3, slow: 8 } as const;
    for (const speed of ['fast', 'normal', 'slow'] as const) {
      const f = await play(compileSid303(df({ accentSweep: 0.5, sweepSpeed: speed, accentDecay: DEFAULT_SID303.decay }), 1).voices, 2);
      const p = peakOf(f);
      expect(p).toEqual({ peak: 42 + sid303DepthRegisters(0.5), at: expectAt[speed] }); // sweep uses the depth law of the knobs
      expect(f[0].cut).toBe(42); // starts where the plain accent peaks
      report.push(`accent sweep 50 % ${speed}: cutoff ${f[0].cut} rises to ${p.peak} at frame ${p.at} (${p.at * 20} ms)`);
    }
    const long = await play(compileSid303(df({ accentSweep: 0, accentDecay: 0.75 }), 1).voices, 2);
    const normal = await play(compileSid303(df({ accentSweep: 0, accentDecay: 0.75 }), 1).voices, 1);
    expect(framesToBase(normal)).toBe(framesToBase(await play(plainPatch.voices, 1))); // normal notes keep the Decay knob
    expect(framesToBase(long)).toBeGreaterThan(3 * framesToBase(normal));
    report.push(`accent decay 75 %: accent at base after ${framesToBase(long)} frames, normal note after ${framesToBase(normal)} frames`);
  }, 60000);

  it('soft attack slows the normal note, not the accent; filter modulation raises the cutoff and fades without chopping the note', async () => {
    const soft = compileSid303(df({ softAttack: 1 }), 1).voices;
    const n = await play(soft, 1), a = await play(soft, 2), hard = await play(compileSid303(DEFAULT_SID303, 1).voices, 1);
    const early = (f: Array<{ rms: number }>) => Math.hypot(...f.slice(0, 3).map(x => x.rms));
    report.push(`soft attack 100 % (attack nibble 9): first 60 ms level ${db(early(n), early(hard)).toFixed(1)} dB against the plain note; accent ${db(early(a), early(hard)).toFixed(1)} dB`);
    expect(db(early(n), early(hard))).toBeLessThan(-6);
    expect(db(early(a), early(hard))).toBeGreaterThan(-1); // accent filter differs a little, the attack does not
    const fm = await play(compileSid303(df({ filterFm: 0.5 }), 1).voices, 1);
    const steps = fm.slice(0, 12).map((x, i) => x.cut - hard[i].cut);
    report.push(`filter modulation 50 %: cutoff offset per frame ${steps.join(' ')}`);
    // Owner: "microstutters" in the Filter Modulation section. A +/- per-frame swing is a 25 Hz square on the
    // cutoff, and -depth clamped a dark cutoff to 0 every other frame. The raise must never go below the plain
    // curve and the offset may change by at most 1 register a frame after the note start.
    expect(steps[0]).toBe(16);
    expect(steps.every(x => x >= 0)).toBe(true);
    expect(steps.slice(6).every((x, i) => Math.abs(x - steps[5 + i]) <= 1)).toBe(true);
    expect(fm[40].cut).toBe(1); // back on the resting cutoff when the modulation ends
  }, 60000);

  it('measures why overdrive and accumulating sweep are left out', async () => {
    // Overdrive: the only pre-filter level one voice has is its envelope. Sustain 14 (the patch) against 15 and 7,
    // filter held open at register 64, resonance 15: if the output only scales, the filter has no drive curve.
    const held = (sustain: number): Sid303Voice => ({ ad: 0x00, sr: (sustain << 4) | 4, firstwave: 0x09, wave: { left: [0x21, 0xff], right: [0x80, 0x00] }, filter: { left: [0x90, 0x00, 0xff], right: [0xf1, 0x40, 0x00] } });
    const steady = async (sustain: number) => { const f = await play([held(sustain)], 1); const a = f.slice(30, 60).flatMap(x => Array.from(x.audio)); const mean = a.reduce((s, x) => s + x, 0) / a.length; return a.map(x => x - mean); };
    const rms = (a: number[]) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
    const s7 = await steady(7), s14 = await steady(14), s15 = await steady(15);
    const shapeError = (a: number[], b: number[]) => { const g = rms(a) / rms(b); return db(rms(a.map((x, i) => x - g * b[i])), rms(a)); };
    report.push(`overdrive: sustain 15 against the patch's 14 = ${db(rms(s15), rms(s14)).toFixed(2)} dB of headroom; sustain 14 against 7 = ${db(rms(s14), rms(s7)).toFixed(2)} dB`);
    report.push(`overdrive: waveform shape difference after level match, sustain 14 against 7 = ${shapeError(s14, s7).toFixed(1)} dB, 15 against 14 = ${shapeError(s15, s14).toFixed(1)} dB (below -30 dB = the filter only scales, no drive curve)`);
    expect(db(rms(s15), rms(s14))).toBeLessThan(1); // under 1 dB of level left to drive with
    // Accumulating sweep: a filter program without a set row would carry the cutoff from note to note, but
    // GoatTracker's modulation is 8-bit wrapping, so a build-up past the top falls to the bottom.
    const wrap = await play([{ ...held(14), filter: { left: [0x90, 0x00, 0x04, 0xff], right: [0xf1, 0xf0, 0x08, 0x00] } }], 1);
    report.push(`accumulating sweep: cutoff $F0 modulated +8 for 4 frames reads ${wrap.slice(0, 5).map(x => x.cut).join(' ')} (wraps past 255, no clamp)`);
    expect(wrap[4].cut).toBeLessThan(0x20);
    console.log(report.join('\n'));
  }, 60000);
});

describe('Devil Fish on DevilSID (engine 2)', () => {
  it('leaves Env Mod and Accent to the chip envelope: the filter program holds the base cutoff', () => {
    const cfg = { ...DEFAULT_SID303, envMod: 0.8, accent: 0.8, devilFish: { ...DEFAULT_DEVILFISH, accentSweep: 0, filterFm: 0, accentDecay: 0.5 } };
    const patch = compileSid303(cfg, 1, 1, 50, 2);
    const base = sid303BaseRegister(cfg.cutoff);
    for (const v of patch.voices) expect(filterProgramValues(v.filter).every((x) => x === base)).toBe(true);
    // Accent Decay goes to the chip register ACCENT_DECAY (voice page 0x200 + 0x1b)
    expect(patch.devil?.writes.find(([a]) => a === 0x21b)?.[1]).toBeGreaterThan(0);
  });
});
