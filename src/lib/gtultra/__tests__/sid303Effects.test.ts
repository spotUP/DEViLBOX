// SID 303 effects (sid303Effects.ts): scheduler unit checks, a per-frame SID register trace through the GoatTracker
// WASM (tap onset, level, gate; the 303 voice untouched by the effect voices), and the demo song
// public/data/songs/goat-tracker-ultra/test/sid303-sid-effects.sng. Regenerate: SID303_SONG_WRITE=1 npx vitest run sid303Effects.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { compileSid303, DEFAULT_SID303, SID303_GATETIMER, sid303KnobRows, sid303Names, sid303Step, SID303_KNOB_COMMAND, type Sid303Config, type Sid303Rows } from '../sid303';
import { flatCfg, flatSongPath, sid303SetNames } from './sid303DemoSongBuilder';
import { scheduleSid303Fx, sid303Echo, sid303Reverb, SID303_FX_PRESETS, SID303_MAX_TAPS, type Sid303FxPreset, type Sid303FxStep } from '../sid303Effects';

const DIR = join(__dirname, '../../../../public/gtultra');
const SONG = join(__dirname, '../../../../public/data/songs/goat-tracker-ultra/test/sid303-sid-effects.sng');
const TEMPO = 6, SR = 48000, TICK = SR / 50;
interface M { cwrap: (n: string, r: string | null, a: string[]) => (...a: unknown[]) => number; _malloc: (n: number) => number; HEAPU8: Uint8Array }

async function load(): Promise<M> {
  const js = readFileSync(join(DIR, 'GTUltra.js'), 'utf8');
  const f = new Function('require', '__dirname', '__filename', `${js}\nreturn createGTUltra;`)(createRequire(import.meta.url), DIR, join(DIR, 'GTUltra.js')) as (o: object) => Promise<M>;
  return f({ wasmBinary: readFileSync(join(DIR, 'GTUltra.wasm')), locateFile: () => '/x', print: () => {}, printErr: () => {} });
}

type Line = Array<Sid303FxStep | null>;
interface Section { preset: Sid303FxPreset; line: Line }

/** One song: per section a 303 set (its knobs, its filter routing) on channel 1 and the scheduled taps on channels 2 and 3.
 *  `flat`: one flat set (section 0's knobs) for the whole song; command B on row 0 of each section sets that section's
 *  knobs and filter routing (sid303KnobRows). */
async function build(sections: Section[], fx = true, repeat = 1, flat = false): Promise<{ m: M; c: M['cwrap']; sets: Map<number, Sid303Config> }> {
  const m = await load();
  const c = m.cwrap.bind(m);
  c('gt_init', null, ['number', 'number'])(SR, 1);
  c('gt_new_song', null, [])();
  c('gt_set_sid_model', null, ['number', 'number'])(0, 1);
  c('gt_set_song_name', null, ['string'])(flat ? 'SID 303 SID Effects flat' : 'SID 303 SID Effects');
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
  let nextIns = 1;
  const addIns = (v: { ad: number; sr: number; firstwave: number; wave: Sid303Rows; filter: Sid303Rows | null }, pulse: Sid303Rows | null, name: string) => {
    const ins = nextIns++;
    c('gt_set_instrument_ad', null, ['number', 'number', 'number'])(ins, v.ad >> 4, v.ad & 15);
    c('gt_set_instrument_sr', null, ['number', 'number', 'number'])(ins, v.sr >> 4, v.sr & 15);
    c('gt_set_instrument_firstwave', null, ['number', 'number'])(ins, v.firstwave);
    c('gt_set_instrument_gatetimer', null, ['number', 'number'])(ins, SID303_GATETIMER);
    tp(ins, 0, put(0, v.wave)); tp(ins, 1, put(1, pulse)); tp(ins, 2, put(2, v.filter));
    c('gt_set_instrument_name', null, ['number', 'string'])(ins, name);
    return ins;
  };
  const cached = new Map<string, number>();
  const once = (key: string, make: () => number) => cached.get(key) ?? (cached.set(key, make()), cached.get(key)!);
  const cell = c('gt_set_pattern_cell', null, ['number', 'number', 'number', 'number', 'number', 'number']);
  let pos = 0;
  const sets = new Map<number, Sid303Config>(); // first slot -> knobs
  sections.forEach((s, b) => {
    const own = { ...DEFAULT_SID303, ...s.preset.cfg };
    const setSection = flat ? sections[0] : s;
    const cfg = flat ? flatCfg({ ...DEFAULT_SID303, ...setSection.preset.cfg }) : own;
    const patch = compileSid303(cfg, 1, setSection.preset.filtered ? 7 : 1);
    const knobs = flat ? put(2, sid303KnobRows(own, s.preset.filtered ? 7 : 1)) : 0;
    const speed = (scale: number) => once(`speed ${Math.round(patch.slideSpeed * scale)}`, () => { const v = Math.min(0x7fff, Math.round(patch.slideSpeed * scale)); return put(3, { left: [v >> 8], right: [v & 0xff] }); });
    const speedPtr = speed(1);
    const first = once(JSON.stringify([cfg, setSection.preset.filtered]), () => {
      const names = sid303Names(cfg, 0);
      const slots = patch.voices.map((v, i) => addIns(v, patch.pulse, names[i]));
      slots.forEach(i => tp(i, 3, speedPtr));
      sets.set(slots[0], cfg);
      return slots[0];
    });
    const rows = s.line.length;
    const taps = scheduleSid303Fx(s.line, fx ? s.preset.taps : [], TEMPO, { wrap: true });
    const slots = taps.instruments.map(v => once(JSON.stringify(v), () => addIns(v, v.pulse, v.name)));
    for (let ch = 0; ch < 3; ch++) {
      const pat = 6 + b * 3 + ch; // patterns 0-5 stay empty (see sid303AcidSong.test.ts)
      c('gt_set_pattern_length', null, ['number', 'number'])(pat, rows);
      for (let r = 0; r < rows; r++) cell(pat, r, 0xbd, 0, 0, 0);
      if (ch === 0) {
        s.line.forEach((st, r) => {
          if (knobs && r === 0) expect(st).not.toBeNull();
          if (!st) return;
          const k = sid303Step(first, speedPtr, { accent: st.accent, slide: st.slide, nextSlides: !!s.line[r + 1]?.slide });
          // row 0 never slides, so its command column is free for the knob command
          if (knobs && r === 0) expect(k.command).toBe(0);
          cell(pat, r, 0x60 + st.note, k.instrument, knobs && r === 0 ? SID303_KNOB_COMMAND : k.command, knobs && r === 0 ? knobs : k.data);
        });
      } else {
        // A same-frame layer holds its gate until the next note on its channel. A section that leaves row 0 of an
        // effect channel free starts with a key-off, so the layer of the section before it (or of the song loop) stops.
        if (!taps.cells.some(t => t.channel === ch + 1 && t.row === 0)) cell(pat, 0, 0xbe, 0, 0, 0);
        for (const t of taps.cells) if (t.channel === ch + 1) cell(pat, t.row, 0x60 + t.note, slots[t.instrument], t.slideScale ? 3 : 0, t.slideScale ? speed(t.slideScale) : 0);
      }
      cell(pat, rows, 0xff, 0, 0, 0);
      for (let k = 0; k < repeat; k++) c('gt_insert_order', null, ['number', 'number', 'number', 'number'])(0, ch, pos + k, pat);
    }
    pos += repeat;
  });
  for (let ch = 0; ch < 3; ch++) c('gt_delete_order', null, ['number', 'number', 'number'])(0, ch, pos);
  expect(nextIns).toBeLessThanOrEqual(64);
  next.forEach(n => expect(n).toBeLessThanOrEqual(256));
  return { m, c, sets };
}

interface Frame { ctl: number[]; freq: number[]; sr: number[]; cut: number; resRoute: number }
async function trace(sections: Section[], fx: boolean, frames: number): Promise<Frame[]> {
  const { m, c } = await build(sections, fx);
  const regs = c('gt_get_sid_registers', 'number', ['number']);
  const render = c('gt_render_audio', null, ['number', 'number', 'number']);
  const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
  c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0);
  const out: Frame[] = [];
  for (let f = 0; f < frames; f++) {
    render(L, R, TICK);
    const rp = regs(0), h = m.HEAPU8;
    const v = (k: number) => [0, 7, 14].map(o => h[rp + o + k]);
    out.push({ ctl: v(4), freq: [0, 7, 14].map(o => h[rp + o] | (h[rp + o + 1] << 8)), sr: v(6), cut: h[rp + 0x16], resRoute: h[rp + 0x17] });
  }
  return out;
}
const gateOn = (f: Frame[], voice: number, from = 0) => f.findIndex((x, i) => i >= from && (x.ctl[voice] & 1) === 1);
const gateRun = (f: Frame[], voice: number, from: number) => { let n = 0; while (f[from + n] && f[from + n].ctl[voice] & 1) n++; return n; };

const A1 = 21, G2 = 31, A2 = 33, C3 = 36, E3 = 40, G3 = 43, A3 = 45;
const n = (note: number, accent = 0, slide = 0): Sid303FxStep => ({ note, accent: !!accent, slide: !!slide });
// The acid test line (sid303AcidSong.test.ts): a new note on every 16th.
const HALF: Line = [n(A1), n(A2), n(A1), n(A2, 1), n(A3, 0, 1), n(A1), n(G2), n(A2, 1), n(A1), n(A3), n(A2), n(G3, 1), n(A2, 0, 1), n(A1)];
const DENSE: Line = [...HALF, n(C3), n(A3, 1), ...HALF, n(E3), n(G3, 1)];
const _ = null;
// Gaps for the echoes and reflections to sound in.
const SPARSE: Line = [n(A1, 1), _, _, n(A2), _, _, n(A1), _, n(C3, 1), _, _, _, n(G2), _, _, _, n(A1, 1), _, _, n(A2), _, _, n(E3), _, n(A2, 1), _, _, _, _, _, n(G3, 1), _];
const P = SID303_FX_PRESETS;
const DEMO: Section[] = [
  { preset: P.classic, line: DENSE },
  { preset: P.space, line: SPARSE },
  { preset: P.dub, line: SPARSE },
  { preset: P.distorted, line: DENSE },
  { preset: P.metallic, line: DENSE },
  { preset: P.screaming, line: DENSE },
  { preset: P.industrial, line: DENSE },
  // Combined: sync layer on channel 2, the echo alone on channel 3.
  { preset: { taps: [...P.screaming.taps, ...sid303Echo({ delayRows: 3, repeats: 2 }).map(t => ({ ...t, channel: 3 as const }))], filtered: true, cfg: P.screaming.cfg }, line: SPARSE },
];

describe('SID 303 effects scheduler', () => {
  it('echo: quieter repeats on alternating channels, capped', () => {
    const taps = sid303Echo({ delayRows: 3, repeats: 3, level: 0.5, feedback: 0.5 });
    expect(taps.map(t => [t.rows, t.channel])).toEqual([[3, 2], [6, 3], [9, 2]]);
    expect(sid303Echo({ repeats: 99 })).toHaveLength(SID303_MAX_TAPS);
    const r = scheduleSid303Fx([n(24), _, _, _, _, _, _, _, _, _, _, _], taps, TEMPO);
    expect(r.cells.map(c => [c.channel, c.row, c.note])).toEqual([[2, 3, 24], [2, 9, 24], [3, 6, 24]]);
    expect(r.instruments.map(i => i.sr >> 4)).toEqual([7, 4, 2]); // 0.5, 0.25, 0.125 of sustain 14
  });
  it('a louder tap keeps the cell, a busy cell and the end of the line drop the tap, wrap brings the tail round', () => {
    const taps = sid303Echo({ delayRows: 2, repeats: 2, level: 0.5, feedback: 0.5 }).map(t => ({ ...t, channel: 2 as const }));
    const r = scheduleSid303Fx([n(24), _, n(36), _], taps, TEMPO);
    expect(r.cells.map(c => [c.row, c.note])).toEqual([[2, 24]]); // rows 4+ are past the end
    expect(r.dropped).toBe(3);
    const w = scheduleSid303Fx([n(24), _, n(36), _], taps, TEMPO, { wrap: true });
    expect(w.cells.map(c => [c.row, c.note])).toEqual([[0, 36], [2, 24]]); // first echoes beat second echoes on both rows
    expect(scheduleSid303Fx([n(24), _, _, _], taps, TEMPO, { busy: (_c, row) => row === 2 }).cells).toEqual([]);
  });
  it('reverb: uneven frame distances, decaying, both voices; a same-frame layer glides with the 303', () => {
    const taps = sid303Reverb({ density: 4 });
    const gaps = taps.map((t, i) => t.frames! - (taps[i - 1]?.frames ?? 0));
    expect(new Set(gaps).size).toBeGreaterThan(2);
    expect(taps.map(t => t.channel)).toEqual([2, 3, 2, 3]);
    taps.forEach((t, i) => i && expect(t.level).toBeLessThan(taps[i - 1].level));
    const layer = scheduleSid303Fx([n(24), n(36, 0, 1)], [{ level: 1, channel: 2, semitones: 12 }], TEMPO);
    expect(layer.cells.map(c => c.slideScale)).toEqual([0, 2]);
  });
});

describe('SID 303 effects on the GoatTracker player (8580, 50 Hz trace)', () => {
  it('a tap starts on its frame, at its sustain level, for its gate length', async () => {
    for (const frames of [0, 1, 2, 3, 4, 5, 8]) {
      const line: Line = [n(24), _, _, _];
      const f = await trace([{ preset: { taps: [{ frames, level: 0.5, channel: 2, gateFrames: 3 }], filtered: false }, line }], true, 4 * TEMPO);
      const main = gateOn(f, 0), tap = gateOn(f, 1);
      expect([frames, tap - main]).toEqual([frames, frames]);
      expect(f[tap].sr[1] >> 4).toBe(7);
      // A same-frame tap has the 303's first frame (wave $09: gate with the test bit, silent) before its 3 sounding frames.
      expect([frames, gateRun(f, 1, tap)]).toEqual([frames, frames ? 3 : 4]);
      expect(f[tap].freq[1]).toBe(f[main].freq[0]);
    }
  }, 60000);
  it('the 303 voice plays the same registers with and without the effect voices', async () => {
    const frames = DENSE.length * TEMPO * 2;
    for (const s of DEMO) {
      const dry = await trace([s], false, frames), wet = await trace([s], true, frames);
      const main = (f: Frame[]) => f.map(x => [x.ctl[0], x.freq[0], x.sr[0], x.cut, x.resRoute]);
      expect(main(wet)).toEqual(main(dry));
      if (s.preset.taps.length) expect(wet.some(x => x.ctl[1] & 1)).toBe(true);
    }
  }, 120000);
  it('ring and sync taps set the SID ring / sync bits on voice 2, which voice 1 (the 303) modulates', async () => {
    const ring = await trace([{ preset: P.metallic, line: DENSE }], true, 3 * TEMPO);
    const sync = await trace([{ preset: P.screaming, line: DENSE }], true, 3 * TEMPO);
    expect(ring.some(x => (x.ctl[1] & 0x15) === 0x15)).toBe(true);
    expect(sync.some(x => (x.ctl[1] & 0x23) === 0x23)).toBe(true);
    const on = gateOn(sync, 1);
    expect(new Set(sync.slice(on + 1, on + 5).map(x => x.freq[1])).size).toBe(4); // the sync sweep (3 frames), then the note
  }, 60000);
});

describe('SID 303 SID effects demo song', () => {
  it('committed file is the generated song', async () => {
    const { m, c } = await build(DEMO, true, 2);
    c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0); // fills the unset editor settings that the save writes
    const out = m._malloc(65536);
    const len = c('gt_save_sng', 'number', ['number', 'number'])(out, 65536);
    expect(len).toBeGreaterThan(100);
    const bytes = m.HEAPU8.slice(out, out + len);
    if (process.env.SID303_SONG_WRITE === '1') writeFileSync(SONG, bytes);
    expect(existsSync(SONG)).toBe(true);
    expect(Buffer.from(readFileSync(SONG)).equals(Buffer.from(bytes))).toBe(true);
    // Owner bug "sounds broken from song position 8": the pulse layer of "distorted" droned on channel 3 through
    // the sections after it. An effect voice is silent (gate down) in every section that has no tap on its channel.
    const regs = c('gt_get_sid_registers', 'number', ['number']);
    const render = c('gt_render_audio', null, ['number', 'number', 'number']);
    const L = m._malloc(TICK * 4), R = m._malloc(TICK * 4);
    const rows = DEMO[0].line.length * TEMPO;
    for (let pos = 0; pos < DEMO.length * 2; pos++) {
      const gated = [0, 0, 0];
      for (let f = 0; f < rows; f++) {
        render(L, R, TICK);
        // The first frames of a position still carry the note before it: the key-off lands on row 0.
        if (f >= 2 * TEMPO) [0, 1, 2].forEach(v => { gated[v] += m.HEAPU8[regs(0) + v * 7 + 4] & 1; });
      }
      const taps = DEMO[pos >> 1].preset.taps;
      expect(gated[0]).toBeGreaterThan(0);
      for (const ch of [2, 3]) if (!taps.some(t => t.channel === ch)) expect([pos, ch, gated[ch - 1]]).toEqual([pos, ch, 0]);
    }
  }, 60000);

  // Owner: "Add flat copies": one flat set (303F), command B sets each section's knobs, so Env Mod, Decay and Accent act
  // while it plays. Sections with no live envelope law (acid rise / riseFall / wah) are left out.
  it('flat copy: committed file is the generated song, one 303F set, knob commands switch the sections', async () => {
    const FLAT = flatSongPath(SONG);
    const live = DEMO.filter(s => sid303KnobRows({ ...DEFAULT_SID303, ...s.preset.cfg }) !== null);
    const { m, c, sets } = await build(live, true, 2, true);
    c('gt_play', null, ['number', 'number', 'number'])(0, 0, 0); // fills the unset editor settings that the save writes
    const out = m._malloc(65536);
    const bytes = m.HEAPU8.slice(out, out + c('gt_save_sng', 'number', ['number', 'number'])(out, 65536));
    if (process.env.SID303_SONG_WRITE === '1') writeFileSync(FLAT, bytes);
    expect(Buffer.from(readFileSync(FLAT)).equals(Buffer.from(bytes))).toBe(true);
    expect(sid303SetNames(m, c).map(n => n.slice(0, 4))).toEqual(['303F']);
    expect([sets.size, live.length > 1]).toEqual([1, true]);
  }, 60000);
});
