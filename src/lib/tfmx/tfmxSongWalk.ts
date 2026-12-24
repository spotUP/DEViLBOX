/**
 * One pass of a real TFMX song laid out on the song's own tick clock, by the decoder's rules: the data under the
 * time-axis display (tfmxTimeAxis.ts) and the display drafts. It reads; it never plays: playback is the TFMX wasm.
 * Proof against that decoder, tick for tick: __tests__/tfmxTimeAxis.test.ts.
 *
 * Rules, from tfmx-wasm/lib/libtfmxaudiodecoder/src/Chris:
 * - TFMXDecoder.cpp:648-684: every tick the eight tracks run in order; when one reads F0 the next trackstep
 *   line is loaded and the track loop starts again from track 0 in the same tick.
 * - Sequencer.cpp:80-95: a trackstep line sets PT/TR of all eight tracks; PT < $80 starts that pattern from its
 *   first command, $80-$8F leaves the track where it is (goes on), $90 and up is not played.
 * - Sequencer.cpp:110-185: EFFE lines take no time (LOOP, SPEED, 7VOICE, FADE), EFFE 0000 stops; SPEED and 7VOICE
 *   change the seconds per tick.
 * - TFMXDecoder.cpp:583-597: a track with a wait counts it down, else reads commands (Pattern.cpp:25-76).
 * - Pattern.cpp:86-108 F0 next trackstep (after the last one: the first), :110 F1 loop, :137 F2 go to,
 *   :147 F3 wait, :155 F4 stop the track, :171/:180 F8/F9 go to and return.
 * - TFMXDecoder.cpp:452-462 and Sequencer.cpp:144-185: seconds per tick = (speed + 1) / rate.
 */
import type { TFMXNativeData } from '@/types/tfmxNative';

/** `played`: per track, how often the decoder has run it since a trackstep line last gave it a pattern, when this
 *  visit starts (once per tick, and once more in the tick a later track ends the step): where a held track goes on.
 *  `patterns`: that pattern, -1 for a track without one. */
export interface TfmxWalkVisit { step: number; tick: number; ticks: number; seconds: number; played: number[]; patterns: number[] }
/** One uninterrupted run of one pattern on one track: from where the trackstep (or a go-to) starts it to where
 *  it is replaced, stopped or the walk ends. It can pass several trackstep lines ($80 "goes on"). */
export interface TfmxWalkBlock { track: number; pattern: number; transpose: number; tick: number; ticks: number; visit: number; visits: number; commands: number; loops: boolean }
export interface TfmxWalkEvent { track: number; tick: number; offset: number; block: number; aa: number; bb: number; cd: number; ee: number; transpose: number; pass: number }
export interface TfmxWalk {
  ticks: number;
  seconds: number;
  visits: TfmxWalkVisit[];
  /** Every trackstep line the song reads, command lines too, in the order it first reads them. */
  steps: number[];
  blocks: TfmxWalkBlock[];
  events: TfmxWalkEvent[];
  /** [tick, seconds per tick] from that tick on. */
  tempo: [number, number][];
  /** Why the walk stopped. */
  end: 'last step' | 'stop' | 'no track runs' | 'tick limit';
}

const TRACKS = 8;
const EVALS = 16; // RECURSE_LIMIT

/** The player rate in Hz after trackstep command 7VOICE (EFFE 0003), whose second parameter is a signed percentage on
 *  125 BPM, negative = leave the rate alone; Sequencer.cpp:170-185 with Decoder::setBPM's whole-number steps. */
export function tfmxSevenVoiceRate(param2: number, rateHz: number): number {
  if (param2 & 0x8000) return rateHz;
  const percent = Math.max(-0x20, (param2 << 24) >> 24);
  const bpm = Math.floor(12500 / (100 + percent));
  return Math.floor((bpm * 512) / 5) / 256;
}

export function walkTfmxSong(buf: Uint8Array, native: Pick<TFMXNativeData, 'tracksteps' | 'patternPointers' | 'firstStep' | 'lastStep' | 'songTempos' | 'activeSubsong'>, maxTicks = 60000): TfmxWalk {
  const lines = new Map(native.tracksteps.map((s) => [s.stepIndex, s]));
  const word = native.songTempos[native.activeSubsong] ?? 0;
  let speed = word >= 0x10 ? 0 : word, rateHz = word >= 0x10 ? (word * 2) / 5 : 50;
  const walk: TfmxWalk = { ticks: 0, seconds: 0, visits: [], steps: [], blocks: [], events: [], tempo: [[0, (speed + 1) / rateHz]], end: 'tick limit' };
  const tr = Array.from({ length: TRACKS }, () => ({ pt: 0xff, tp: 0, offset: -1, step: 0, wait: 0, loops: -1, infinite: false, savedOffset: -1, savedStep: 0, block: -1, played: 0, given: -1 }));
  const passes = new Map<number, number>();
  let step = native.firstStep, seqLoops = -1, tick = 0, done = false, next = false;
  const seen = new Set<number>();

  const closeBlock = (t: number) => { const b = walk.blocks[tr[t].block]; if (b) { b.ticks = tick - b.tick; b.visits = walk.visits.length - b.visit; } tr[t].block = -1; };
  const openBlock = (t: number, pattern: number) => {
    closeBlock(t);
    tr[t].block = walk.blocks.push({ track: t, pattern, transpose: tr[t].tp, tick, ticks: 0, visit: Math.max(0, walk.visits.length - 1), visits: 1, commands: 0, loops: false }) - 1;
  };
  const closeVisit = () => { const v = walk.visits[walk.visits.length - 1]; if (v) v.ticks = tick - v.tick; };

  const loadStep = () => {
    for (let guard = 0; guard < EVALS; guard++) {
      if (step > 0x1ff) step = native.firstStep;
      if (!seen.has(step)) walk.steps.push(step);
      seen.add(step);
      const line = lines.get(step);
      if (!line) { done = true; walk.end = 'stop'; return; }
      if (line.isEFFE) {
        const cmd = line.effeCommand ?? 0, a = line.effeParam ?? 0, b = line.effeParam2 ?? 0;
        if (cmd === 0 || cmd > 4) { done = true; walk.end = 'stop'; return; }
        if (cmd === 1) {
          if (seqLoops === 0) { seqLoops = -1; step++; }
          else if (seqLoops < 0) {
            step = a; seqLoops = ((b << 16) >> 16) - 1;
            if (step > native.lastStep || (seen.has(step) && seqLoops < 0)) { done = true; walk.end = 'last step'; return; }
            if (seqLoops === 0xeff || seqLoops > 0x100) seqLoops = 0;
          } else { seqLoops--; step = a; }
          continue;
        }
        if (cmd === 2) {
          speed = a;
          let rate = 0x81ff & b;
          if (rate !== 0 && rate < 0x200) { if (rate < 32) rate = 125; rateHz = rate / 256; }
          walk.tempo.push([tick, (speed + 1) / rateHz]);
        }
        if (cmd === 3) {
          rateHz = tfmxSevenVoiceRate(b, rateHz);
          walk.tempo.push([tick, (speed + 1) / rateHz]);
        }
        step++;
        continue;
      }
      closeVisit();
      const visit: TfmxWalkVisit = { step, tick, ticks: 0, seconds: 0, played: [], patterns: [] };
      walk.visits.push(visit);
      line.voices.forEach((v, t) => {
        if (t >= TRACKS) return;
        tr[t].pt = v.patternByte; tr[t].tp = v.transpose;
        if (v.patternByte < 0x80) {
          Object.assign(tr[t], { offset: native.patternPointers[v.patternByte] ?? -1, step: 0, wait: 0, loops: -1, infinite: false, played: 0, given: v.patternByte });
          openBlock(t, v.patternByte);
        } else if (v.patternByte >= 0x90) { closeBlock(t); tr[t].given = -1; }
      });
      visit.played = tr.map((k) => k.played);
      visit.patterns = tr.map((k) => k.given);
      return;
    }
    done = true; walk.end = 'stop';
  };

  const runPattern = (t: number) => {
    const k = tr[t];
    for (let evals = 0; evals < EVALS; evals++) {
      const p = k.offset + k.step * 4;
      if (k.offset < 0 || p + 4 > buf.length) { k.pt = 0xff; closeBlock(t); return; }
      const aa = buf[p], bb = buf[p + 1], cd = buf[p + 2], ee = buf[p + 3];
      const pass = passes.get(p) ?? 0; passes.set(p, pass + 1);
      const block = walk.blocks[k.block];
      if (block) { block.commands++; if (pass > 0 && aa === 0xf1) block.loops = true; }
      walk.events.push({ track: t, tick, offset: p, block: k.block, aa, bb, cd, ee, transpose: k.tp, pass });
      if (aa < 0xf0) {
        k.step++;
        if (aa >= 0x7f && aa < 0xc0) { k.wait = ee; return; }
        continue;
      }
      const c = aa & 15;
      if (c === 0) {
        k.pt = 0xff; closeBlock(t);
        if (step === native.lastStep) { done = true; walk.end = 'last step'; return; }
        step++; loadStep(); next = true; return;
      }
      if (c === 1) {
        if (k.loops === 0) { k.loops = -1; k.step++; continue; }
        if (k.loops === -1) { k.loops = bb - 1; if (k.loops === -1) k.infinite = true; } else k.loops--;
        k.step = (cd << 8) | ee;
        if (block) block.loops = true;
        continue;
      }
      if (c === 2 || c === 8) {
        if (c === 8) { k.savedOffset = k.offset; k.savedStep = k.step; }
        k.pt = bb; k.offset = native.patternPointers[bb] ?? -1; k.step = (cd << 8) | ee;
        openBlock(t, bb);
        continue;
      }
      if (c === 3) { k.wait = bb; k.step++; return; }
      if (c === 4) { k.pt = 0xff; closeBlock(t); return; }
      if (c === 9) { k.offset = k.savedOffset; k.step = k.savedStep + 1; continue; }
      k.step++;
    }
  };

  loadStep();
  for (; !done && tick < maxTicks; tick++) {
    do {
      next = false;
      let inactive = 0, infinite = 0;
      for (let t = 0; t < TRACKS && !next && !done; t++) {
        const k = tr[t];
        if (k.pt >= 0x90) { inactive++; if (k.pt === 0xfe) k.pt = 0xff; continue; }
        if (k.infinite) infinite++;
        k.played++;
        if (k.wait === 0) runPattern(t); else k.wait--;
      }
      if (!next && !done && inactive + infinite === TRACKS) { done = true; walk.end = 'no track runs'; }
    } while (next && !done);
    if (done) break;
  }
  closeVisit();
  for (let t = 0; t < TRACKS; t++) closeBlock(t);
  walk.ticks = tick;
  const secondsAt = (at: number) => walk.tempo.reduce((sum, [from, per], i) => {
    const to = Math.min(at, walk.tempo[i + 1]?.[0] ?? Infinity);
    return to > from ? sum + (to - from) * per : sum;
  }, 0);
  walk.seconds = secondsAt(tick);
  for (const v of walk.visits) v.seconds = secondsAt(v.tick + v.ticks) - secondsAt(v.tick);
  return walk;
}

/** Seconds per tick at `tick`. */
export const tfmxSecondsPerTick = (walk: TfmxWalk, tick: number): number => {
  let per = walk.tempo[0][1];
  for (const [from, p] of walk.tempo) if (from <= tick) per = p;
  return per;
};
