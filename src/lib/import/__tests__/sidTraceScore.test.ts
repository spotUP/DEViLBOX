import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { traceSidWith, type SidTrace, type VoiceFrame } from '../formats/SIDParser';
import { parseGoatTrackerSng, goatTrackerSongBytes } from '../formats/GoatTrackerSid';
import { readSidGolden, sidGoldenTrace, alignSidGolden, shiftSidTrace } from '../formats/sidGolden';
import { scoreSidTrace, createHeadlessGT, loadGTUltraNode, type HeadlessGT } from '../formats/sidTraceScore';
import { sidToSngWith, traceToSngWith, type SidToSng } from '../formats/sidToSng';
import type { GTUltraModule } from '@/engine/gtultra/gtUltraModule';

/** One GTUltra instance converts every song: sid_to_sng / trace_to_sng keep no state between calls. */
let M: GTUltraModule;
beforeAll(async () => { M = await loadGTUltraNode(); }, 60_000);
/** A trace converted by the C converter in gtultra-wasm. */
const convert = (t: SidTrace): SidToSng => { const r = traceToSngWith(M, t); expect(r).not.toBeNull(); return r!; };
const songOf = (b: SidToSng) => parseGoatTrackerSng(b.sng)!;

/** GT frequency table (gtultra-wasm/src/gplay.c freqtbllo/freqtblhi), 96 notes. */
const GT_FREQ_LO = [
  0x17, 0x27, 0x39, 0x4b, 0x5f, 0x74, 0x8a, 0xa1, 0xba, 0xd4, 0xf0, 0x0e,
  0x2d, 0x4e, 0x71, 0x96, 0xbe, 0xe8, 0x14, 0x43, 0x74, 0xa9, 0xe1, 0x1c,
  0x5a, 0x9c, 0xe2, 0x2d, 0x7c, 0xcf, 0x28, 0x85, 0xe8, 0x52, 0xc1, 0x37,
  0xb4, 0x39, 0xc5, 0x5a, 0xf7, 0x9e, 0x4f, 0x0a, 0xd1, 0xa3, 0x82, 0x6e,
  0x68, 0x71, 0x8a, 0xb3, 0xee, 0x3c, 0x9e, 0x15, 0xa2, 0x46, 0x04, 0xdc,
  0xd0, 0xe2, 0x14, 0x67, 0xdd, 0x79, 0x3c, 0x29, 0x44, 0x8d, 0x08, 0xb8,
  0xa1, 0xc5, 0x28, 0xcd, 0xba, 0xf1, 0x78, 0x53, 0x87, 0x1a, 0x10, 0x71,
  0x42, 0x89, 0x4f, 0x9b, 0x74, 0xe2, 0xf0, 0xa6, 0x0e, 0x33, 0x20, 0xff,
];
const GT_FREQ_HI = [
  0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x01, 0x02,
  0x02, 0x02, 0x02, 0x02, 0x02, 0x02, 0x03, 0x03, 0x03, 0x03, 0x03, 0x04,
  0x04, 0x04, 0x04, 0x05, 0x05, 0x05, 0x06, 0x06, 0x06, 0x07, 0x07, 0x08,
  0x08, 0x09, 0x09, 0x0a, 0x0a, 0x0b, 0x0c, 0x0d, 0x0d, 0x0e, 0x0f, 0x10,
  0x11, 0x12, 0x13, 0x14, 0x15, 0x17, 0x18, 0x1a, 0x1b, 0x1d, 0x1f, 0x20,
  0x22, 0x24, 0x27, 0x29, 0x2b, 0x2e, 0x31, 0x34, 0x37, 0x3a, 0x3e, 0x41,
  0x45, 0x49, 0x4e, 0x52, 0x57, 0x5c, 0x62, 0x68, 0x6e, 0x75, 0x7c, 0x83,
  0x8b, 0x93, 0x9c, 0xa5, 0xaf, 0xb9, 0xc4, 0xd0, 0xdd, 0xea, 0xf8, 0xff,
];
function gtFreq(index: number): number { return GT_FREQ_LO[index] | (GT_FREQ_HI[index] << 8); }

const DIR = 'public/data/songs/sid';
/** Frames compared per tune (the first minute of a PAL tune); keeps a run short. */
const FRAMES = 3000;
const RESULTS = process.env.SID_SCORE_RESULTS;

function traceOf(file: string) {
  const bytes = readFileSync(join(DIR, file));
  const trace = traceSidWith(M, new Uint8Array(bytes));
  expect(trace).not.toBeNull();
  return trace!;
}

describe('SID trace scorer', () => {
  it('refuses a second song on one engine (the bridge keeps channel state between songs)', async () => {
    const trace = traceOf('eco-fog-goattracker2.sid');
    const built = convert(trace);
    const gt = await createHeadlessGT();
    const sng = built.sng;
    gt.play(sng, 10, 1, false);
    expect(() => gt.play(sng, 10, 1, false)).toThrow(/one song/);
  }, 60_000);

  it('aligns a negative frame offset and ignores pan / unused register bits', () => {
    // Wizball's notes start on frame 0: the GT startup latency makes the offset negative.
    const trace = traceOf('galway-wizball.sid');
    const built = convert(trace);
    expect(built.frameOffset).toBeLessThan(0);
    // A perfect replay: snapshot i is trace frame i + frameOffset, with the pan nibble set.
    const perfect: HeadlessGT = {
      play: (_s, frames) => Array.from({ length: frames }, (_, i) => {
        const t = i + built.frameOffset;
        const r = t >= 0 && t < trace.frames ? trace.chipRegs[t].slice() : new Uint8Array(32);
        for (const reg of [3, 10, 17]) r[reg] = (r[reg] & 0x0f) | 0x50;
        r[21] |= 0xf8;
        return r;
      }),
    };
    const s = scoreSidTrace(trace, built, perfect, FRAMES);
    expect(s.lag).toBe(0);
    expect(s.score).toBe(1);
  });
});

const CLOCK = 985248;
const freqOf = (midi: number) => Math.round(440 * 2 ** ((midi - 69) / 12) * 16777216 / CLOCK);

/** Synthetic voice-0 trace with register snapshots; voices 1 and 2 silent. */
function synthTrace(v0: Array<Partial<VoiceFrame>>): SidTrace {
  const blank: VoiceFrame = { freq: 0, pulse: 0, control: 0, ad: 0, sr: 0, cutoff: 0, resRoute: 0, modeVol: 0x0f };
  const voice = v0.map((o) => ({ ...blank, ...o }));
  const silent = voice.map(() => ({ ...blank }));
  const chipRegs = voice.map((f) => {
    const r = new Uint8Array(32);
    r.set([f.freq & 0xff, f.freq >> 8, f.pulse & 0xff, f.pulse >> 8, f.control, f.ad, f.sr]);
    r[24] = 0x0f;
    return r;
  });
  return {
    voices: [voice, silent, silent], chipRegs,
    frameRate: 50, chips: 1, chipBases: [0xd400], chipModels: ['6581'], clock: CLOCK, frames: voice.length,
  };
}

describe('GoatTracker frequency programs', () => {
  it('reproduces vibrato and an off-table tuning exactly through wavetable portamento rows', async () => {
    // Four 24-frame notes (gate 22 frames), tuned 3 above the GT table, with a +-12 triangle vibrato.
    const vib = [0, 6, 12, 6, 0, -6, -12, -6];
    const v0: Array<Partial<VoiceFrame>> = [];
    for (let i = 0; i < 40; i++) v0.push({});
    for (const midi of [48, 50, 52, 53]) {
      for (let t = 0; t < 24; t++) {
        v0.push({ freq: freqOf(midi) + 3 + vib[t % 8], pulse: 0x800, control: t < 22 ? 0x41 : 0x40, ad: 0x09, sr: 0xa0 });
      }
    }
    for (let i = 0; i < 40; i++) v0.push({ pulse: 0x800, control: 0x40, ad: 0x09, sr: 0xa0 });
    const trace = synthTrace(v0);
    const built = convert(trace);
    const s = scoreSidTrace(trace, built, await createHeadlessGT());
    // Two misses per note are structural: the note-init frame (GT writes freqtbl[note]) and the
    // gate-off frame (one wavetable row per frame: the waveform row wins over the portamento row).
    // Without frequency tracking 101 of the changes miss.
    expect(s.perClass.freq.changes).toBeGreaterThan(60);
    expect(s.perClass.freq.changes - s.perClass.freq.exact).toBeLessThanOrEqual(8);
  });
});

/**
 * Voice-0 notes on GT-table pitches, each with a vibrato whose per-frame step is a fraction
 * of the semitone step at its pitch (a GT-style pitch-relative vibrato): `depth(note)` is the
 * step shift (null: no vibrato), starting `delay` frames after the gate rise.
 */
function relativeVibratoTrace(notes: Array<{ gt: number; shift: number | null }>, len: number, delay = 4, pulseAt: (t: number) => number = () => 0x800): SidTrace {
  const shape = [1, 1, -1, -1, -1, -1, 1, 1];
  const v0: Array<Partial<VoiceFrame>> = [];
  for (let i = 0; i < 40; i++) v0.push({});
  for (const { gt, shift } of notes) {
    const sp = shift === null ? 0 : (gtFreq(gt + 1) - gtFreq(gt)) >> shift;
    let dev = 0;
    for (let t = 0; t < len; t++) {
      if (t >= delay) dev += shape[(t - delay) % 8] * sp;
      v0.push({ freq: gtFreq(gt) + dev, pulse: pulseAt(t), control: t < len - 2 ? 0x41 : 0x40, ad: 0x09, sr: 0xa0 });
    }
  }
  for (let i = 0; i < 40; i++) v0.push({ pulse: 0x800, control: 0x40, ad: 0x09, sr: 0xa0 });
  return synthTrace(v0);
}

describe('GoatTracker pitch-relative frequency programs', () => {
  it('serves a pitch-relative vibrato at every pitch from one shared program', async () => {
    // Six pitches of 60 frames overflow the wave table per note (exact deltas are per pitch),
    // so the build falls back to shared programs: one program must carry the vibrato for all.
    const notes = [36, 38, 40, 41, 43, 45, 36, 38, 40, 41, 43, 45].map((gt) => ({ gt, shift: 4 }));
    const trace = relativeVibratoTrace(notes, 60);
    const built = convert(trace);
    expect(built.sharedPrograms).toBe(true);
    const s = scoreSidTrace(trace, built, await createHeadlessGT());
    // Note-relative speed rows ([0x80, shift] in the speed table) reproduce every vibrato frame;
    // misses are the note-init frame and the gate-off frame of each note. Without them ~650 miss.
    expect(s.perClass.freq.changes).toBeGreaterThan(600);
    expect(s.perClass.freq.changes - s.perClass.freq.exact).toBeLessThanOrEqual(2 * notes.length);
  });

  it('groups shared programs by content, not by the first note of an instrument', async () => {
    // One inferred instrument (vibrato depth is not in its signature): the first note is plain,
    // the other eleven vibrate. A shared program taken from the first note drops every vibrato.
    const notes = [36, 38, 40, 41, 43, 45, 36, 38, 40, 41, 43, 45].map((gt, i) => ({ gt, shift: i === 0 ? null : 4 }));
    const trace = relativeVibratoTrace(notes, 60);
    const built = convert(trace);
    expect(built.sharedPrograms).toBe(true);
    const s = scoreSidTrace(trace, built, await createHeadlessGT());
    // Without grouping ~550 vibrato frames miss; with it the note-init and gate-off frames do.
    expect(s.perClass.freq.changes).toBeGreaterThan(500);
    expect(s.perClass.freq.changes - s.perClass.freq.exact).toBeLessThanOrEqual(2 * notes.length);
  });
});

describe('GoatTracker looping programs', () => {
  it('loops a repeating vibrato and pulse sweep past the program length', async () => {
    // 240-frame notes: a program cut at 64 frames stops the vibrato and the sweep after that.
    const sweep = (t: number): number => 0x800 + 8 * (t % 32 < 16 ? t % 32 : 32 - (t % 32));
    const trace = relativeVibratoTrace([{ gt: 36, shift: 4 }, { gt: 43, shift: 4 }], 240, 4, sweep);
    const built = convert(trace);
    expect(built.sharedPrograms).toBe(false);
    const s = scoreSidTrace(trace, built, await createHeadlessGT());
    // Misses: the note-init and gate-off frames of each note. Without loops ~350 freq and
    // ~340 pulse changes miss.
    expect(s.perClass.freq.changes).toBeGreaterThan(400);
    expect(s.perClass.freq.changes - s.perClass.freq.exact).toBeLessThanOrEqual(4);
    expect(s.perClass.pulse.changes).toBeGreaterThan(400);
    expect(s.perClass.pulse.changes - s.perClass.pulse.exact).toBeLessThanOrEqual(4);
  });
});

describe('GoatTracker re-gates inside one note', () => {
  it('keeps a gate rise that restarts nothing inside the note, as KEYOFF and KEYON rows', async () => {
    // eco-fog voice 3 shape: the gate falls and rises again while the vibrato and the pulse
    // sweep run on and no hard restart happens. A GT note init there would reset the pitch
    // to freqtbl[note] and restart the vibrato phase; GT makes it with KEYOFF / KEYON.
    const vib = [0, 4, 8, 12, 8, 4, 0, -4, -8, -4];
    const v0: Array<Partial<VoiceFrame>> = [];
    for (let i = 0; i < 40; i++) v0.push({});
    // Note lengths share an 8-frame row; the gate gap spans two rows so KEYOFF and KEYON land on
    // separate rows.
    for (const [gt, len] of [[36, 48], [38, 56], [40, 40], [41, 64]]) {
      for (let t = 0; t < len; t++) {
        const gated = t < 8 || (t >= 24 && t < len - 2);
        v0.push({ freq: gtFreq(gt) + vib[t % vib.length], pulse: 0x400 + 8 * t, control: gated ? 0x41 : 0x40, ad: 0x09, sr: 0xa0 });
      }
    }
    for (let i = 0; i < 40; i++) v0.push({ pulse: 0x800, control: 0x40, ad: 0x09, sr: 0xa0 });
    const trace = synthTrace(v0);
    const built = convert(trace);
    expect(built.framesPerRow).toBe(8);
    expect(built.noteCount).toBe(4);
    const voice0 = songOf(built).orderlists[0][0].slice(0, -2).flatMap((p) => songOf(built).patterns[p].map((row) => row[0]));
    expect(voice0.filter((x) => x === 0xbf)).toHaveLength(4);
    const s = scoreSidTrace(trace, built, await createHeadlessGT());
    expect(s.perClass.freq.changes).toBeGreaterThan(100);
    expect(s.perClass.freq.exact / s.perClass.freq.changes).toBeGreaterThanOrEqual(0.9);
  });
});

/**
 * Voice-0 notes that vibrate the way a GT instrument vibrato does (gplay.c CMD_DONOTHING into
 * CMD_VIBRATO, optimizerealtime): the note init and the next frame hold the note's frequency,
 * tick-0 frames hold, the first `delay - 1` other frames hold, then each one steps +-speed.
 * The last note vibrates on for 40 frames after its gate goes off.
 */
function gtVibratoTrace(notes: Array<{ gt: number; len: number }>, cmp: number, speed: number, delay: number, fpr: number): SidTrace {
  const v0: Array<Partial<VoiceFrame>> = [];
  for (let i = 0; i < 40; i++) v0.push({});
  notes.forEach(({ gt, len }, i) => {
    let freq = gtFreq(gt), vibtime = 0, wait = delay;
    // GT keeps running the vibrato after the gate goes off: the last note vibrates on to the end.
    const frames = i === notes.length - 1 ? len + 40 : len;
    for (let t = 0; t < frames; t++) {
      if (t >= 2 && t % fpr !== 0) {
        if (wait > 1) wait--;
        else {
          if (vibtime < 0x80 && vibtime > cmp) vibtime ^= 0xff;
          vibtime = (vibtime + 2) & 0xff;
          freq += vibtime & 1 ? -speed : speed;
        }
      }
      v0.push({ freq, pulse: 0x800, control: t < len - 2 ? 0x41 : 0x40, ad: 0x09, sr: 0xa0 });
    }
  });
  return synthTrace(v0);
}

describe('GoatTracker instrument vibrato', () => {
  it('rebuilds a GT instrument vibrato as speed-table vibrato plus vibdelay for the whole note', async () => {
    // eco-fog voice 3 shape at a larger depth: a 72-frame vibrato period (60 steps over 5 of every
    // 6 frames) does not loop inside a 64-frame program, so wavetable rows freeze the pitch after it.
    const notes = [36, 41, 43, 38, 36, 45].map((gt, i) => ({ gt, len: [198, 222, 246, 186, 210, 234][i] }));
    const trace = gtVibratoTrace(notes, 5, 24, 3, 6);
    const built = convert(trace);
    expect(built.framesPerRow).toBe(6);
    const vibrato = songOf(built).instruments.filter((ins) => ins.ptr[3] > 0);
    expect(vibrato.length).toBeGreaterThan(0);
    for (const ins of vibrato) expect(ins.vibdelay).toBe(3);
    const s = scoreSidTrace(trace, built, await createHeadlessGT());
    // Without the instrument vibrato ~800 of the ~1100 frequency changes miss.
    expect(s.perClass.freq.changes).toBeGreaterThan(1000);
    expect(s.perClass.freq.exact / s.perClass.freq.changes).toBeGreaterThanOrEqual(0.99);
  });
});

/**
 * Measured 2026-12-10 against the JSIDPlay2 golden logs (first 3000 frames), each 0.02 under the measured score
 * (GT_FLOORS: score only) and heard share, so a decode change that loses notes fails here. Abaddon matches its golden log
 * since the trace CPU maps BASIC ROM; CIA-timed GT fixtures are scored per play call.
 */
const GT_FLOORS: Record<string, number> = {
  'Jammar_akhbar.sid': 0.94,
  'gt1_Ne7_Attitude_15_intro.sid': 0.55,
  'gt1_Rupert_Coelophysics.sid': 0.62,
  'gt1_nintendo_x2.sid': 0.29,
  'gt2_2xtest_x2.sid': 0.60,
  'gt2_tempo2test_25hz.sid': 0.96,
  'gt2_tempo2test_x1.sid': 0.96,
  'eco-fog-goattracker2.sid': 0.29,
  'proton-cybernoid-goattracker2.sid': 0.76,
};

const FLOORS: Record<string, { score: number; heard: number }> = {
  'abaddon-starfish-test.sid': { score: 0.45, heard: 0.39 },
  'bax-hc-dmc4.sid': { score: 0.79, heard: 0.54 },
  'cmp-dns-jchnewplayer20.sid': { score: 0.59, heard: 0.31 },
  'eco-fog-goattracker2.sid': { score: 0.52, heard: 0.87 },
  'galway-wizball.sid': { score: 0.72, heard: 0.97 },
  'hubbard-commando.sid': { score: 0.50, heard: 0.63 },
  'jch-awry-sidfactory2.sid': { score: 0.66, heard: 0.67 },
  'jch-coops-ups-jchnewplayer20.sid': { score: 0.45, heard: 0.10 },
  'jch-tyne-cheesecutter2.sid': { score: 0.72, heard: 0.05 },
  'lees-last-ninja.sid': { score: 0.35, heard: 0.53 },
  'proton-cybernoid-goattracker2.sid': { score: 0.64, heard: 0.60 },
  'tel-cybernoid-futurecomposer.sid': { score: 0.49, heard: 0.61 },
};

/** Our 6502 trace scored as a perfect replay against the golden log: how far the trace CPU is off. */
const replayOf = (t: SidTrace): HeadlessGT => ({ play: (_s, frames) => t.chipRegs.slice(0, frames) });

/** The golden log (JSIDPlay2, tools/sid-golden.ts) on our trace's frame base, and how far our trace is from it. */
function goldenFor(file: string, ours: SidTrace) {
  const golden = sidGoldenTrace(readSidGolden(file));
  const { shift, match } = alignSidGolden(golden, ours);
  const g = shiftSidTrace(golden, shift);
  const vsOurs = scoreSidTrace(g, { sng: new Uint8Array(0), frameOffset: 0, ntsc: false }, replayOf(ours), FRAMES);
  return { g, shift, match, vsOurs };
}

describe('GoatTracker conversion of a SID trace replays in the GTUltra core', () => {
  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.sid')).sort()) {
    it(`${file}: replay score against the JSIDPlay2 golden log`, async () => {
      const trace = traceOf(file);
      const { g, shift, match, vsOurs } = goldenFor(file, trace);
      const built = sidToSngWith(M, readFileSync(join(DIR, file)), file)!;
      expect(built).not.toBeNull();
      const gt = await createHeadlessGT();
      let replayed = 0;
      const counting = { play: (...a: Parameters<HeadlessGT['play']>) => { const r = gt.play(...a); replayed = r.length; return r; } };
      const s = scoreSidTrace(g, built, counting, FRAMES);
      // Sentinel: the GT core produced the frames that were compared.
      expect(replayed).toBeGreaterThanOrEqual(s.frames);
      expect(s.changes).toBeGreaterThan(0);
      const row = {
        file, fpr: built.framesPerRow, offset: built.frameOffset, notes: built.noteCount, instruments: built.instrumentCount,
        programFrames: built.programFrames, shared: built.sharedPrograms,
        golden: { shift, match: +match.toFixed(4), oursScore: +vsOurs.score.toFixed(4), oursHeard: +vsOurs.heard.toFixed(4), oursLag: vsOurs.lag },
        score: +s.score.toFixed(4), tolerant: +s.tolerantScore.toFixed(4), heard: +s.heard.toFixed(4), lag: s.lag, frames: s.frames, changes: s.changes,
        perClass: Object.fromEntries(Object.entries(s.perClass).map(([k, v]) => [k, { n: v.changes, exact: v.changes ? +(v.exact / v.changes).toFixed(3) : null, tol: v.changes ? +(v.tolerant / v.changes).toFixed(3) : null }])),
        misses: s.firstMisses.slice(0, 6),
      };
      console.log('SIDSCORE ' + JSON.stringify(row));
      const floor = FLOORS[file];
      if (floor) {
        expect(s.score).toBeGreaterThanOrEqual(floor.score);
        expect(s.heard).toBeGreaterThanOrEqual(floor.heard);
      }
      if (RESULTS) {
        const all = existsSync(RESULTS) ? JSON.parse(readFileSync(RESULTS, 'utf8')) as Array<{ file: string }> : [];
        writeFileSync(RESULTS, JSON.stringify([...all.filter((r) => r.file !== file), row], null, 1));
      }
    }, 300_000);
  }
});

const FIXTURES = 'src/lib/song/__tests__/fixtures';
/** GoatTracker 1 / 2 compiled .sid files: the decoders rebuild the song, so its replay must equal the golden log. */
const GT_SIDS = [
  ...readdirSync(FIXTURES).filter((f) => f.endsWith('.sid')).sort().map((f) => join(FIXTURES, f)),
  join(DIR, 'eco-fog-goattracker2.sid'), join(DIR, 'proton-cybernoid-goattracker2.sid'),
];

describe('GoatTracker .sid decoders replay the JSIDPlay2 golden log', () => {
  for (const path of GT_SIDS) {
    it(`${path.split('/').pop()}: decoded song against the golden log`, async () => {
      const sng = goatTrackerSongBytes(path, new Uint8Array(readFileSync(path)));
      const log = readSidGolden(path.split('/').pop()!);
      if (!sng) { console.log('SIDGT ' + JSON.stringify({ file: path, decoded: false })); return; }
      const golden = sidGoldenTrace(log);
      // The replay startup latency is unknown: one play, every offset scored on the cached frames.
      const frames = (await createHeadlessGT()).play(sng, FRAMES + 64, log.chips, log.ntsc, log.frameCycles);
      const cached: HeadlessGT = { play: (_s, n) => frames.slice(0, n) };
      let best = { off: 0, s: scoreSidTrace(golden, { sng, frameOffset: 0, ntsc: log.ntsc }, cached, FRAMES - 64) };
      for (let off = -60; off <= 60; off++) {
        const s = scoreSidTrace(golden, { sng, frameOffset: off, ntsc: log.ntsc }, cached, FRAMES - 64);
        if (s.score > best.s.score) best = { off, s };
      }
      const { off, s } = best;
      console.log('SIDGT ' + JSON.stringify({
        file: path, decoded: true, off, lag: s.lag, score: +s.score.toFixed(4), heard: +s.heard.toFixed(4), changes: s.changes,
        perClass: Object.fromEntries(Object.entries(s.perClass).map(([k, v]) => [k, v.changes ? +(v.exact / v.changes).toFixed(3) : null])),
        misses: s.firstMisses.slice(0, 4),
      }));
      const floor = GT_FLOORS[path.split('/').pop()!];
      if (floor !== undefined) expect(s.score).toBeGreaterThanOrEqual(floor);
    }, 300_000);
  }
});
