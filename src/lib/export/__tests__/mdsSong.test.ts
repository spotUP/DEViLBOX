// MDSDRV converter: header bytes, command encoding, and a decode round-trip.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../import/formats/FurnaceSongParser';
import { arpTable, frameTempos, furnaceTickOf, furnaceToMds, Lossy, macroStep, mdsPsgPitch, furnaceDacGain, furnaceDacTable, pcmDacAtt, pcmDacScale, pcmGain, portaEnvelope, psgEnvelope, psgEnvReleases, pitchEnvelope, relPitchAbs, portaPath, psgFix, psgVibMap, psgOffsets, vibNodeOff, vibOffsets, vibratoEnvelope, fmVibMap } from '../md/mdsSong';

const ROOT = join(__dirname, '../../../..');
// Bytes per command e0..ff, opcode included (mdsdrv.68k @cmd_length_table, as mdsSong.ts farLayout has it).
const CMD_LEN = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 2, 2, 2, 7, 1, 3, 3, 1, 2, 2, 1, 2, 2, 3, 2, 1];
const ARG1 = new Set([0xe1, 0xe2, 0xe4, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xeb, 0xf0, 0xf9, 0xfb]);

async function parse(name: string) {
  const fur = readFileSync(join(ROOT, 'public/data/songs/furnace/genesis', name));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length));
}
async function convert(name: string) { return furnaceToMds(await parse(name)); }

/** Solar_Man (speed 5) with extra effects on channel 0, order 0, row 0 (a note, instrument 11, volume 116, 08 11). */
async function solarManRow0(fx: Array<{ type: number; value: number }>, vt?: [number, number]) {
  const m = await parse('Solar_Man.fur');
  if (vt) [m.subsongs[0].virtualTempo, m.subsongs[0].virtualTempoD] = vt;
  const cell = m.patterns.get(`0_0_${m.subsongs[0].orders[0][0]}`)!.rows[0]!;
  cell.effects = [...(cell.effects ?? []), ...fx];
  return furnaceToMds(m);
}

/** Test-only decoder: walks one pass of every track (subroutines followed, stops at the loop jump). */
function decode(seq: Uint8Array, rests = false, slurs = false, onlyCh = -1, arg2?: (ch: number, c: number, a: number, b: number, tick: number) => void): { ch: number; tick: number; n: number; s?: 1; peg?: number }[] {
  const sd = seq.subarray(8);
  const w = (o: number) => (sd[o] << 8) | sd[o + 1];
  const bgm = (w(4) << 16) | w(6);
  const tbase = bgm + w(bgm);
  const out: { ch: number; tick: number; n: number; s?: 1; peg?: number }[] = [];
  for (let i = 0; i < sd[bgm + 3]; i++) {
    const ch = sd[bgm + 4 + i * 4];
    if (onlyCh >= 0 && ch !== onlyCh) continue;
    let tick = 0, trs = 0, slur = false, peg = 0, depth = 0, tb = tbase;
    const walk = (p: number): boolean => {
      for (;;) {
        const c = sd[p++];
        if (c < 0x80) { if (rests) out.push({ ch, tick, n: -1 }); tick += c + 1; }
        else if (c === 0x81) tick += sd[p++] + 1;
        else if (c >= 0x82 && c < 0xe0) { out.push({ ch, tick, n: c - 0x82 + trs, ...(slurs && slur ? { s: 1 as const } : {}), ...(slurs ? { peg } : {}) }); slur = false; tick += sd[p++] + 1; }
        else if (c === 0xfe) { if (!walk(tb + ((w(tb + sd[p++] * 2) << 16) >> 16))) return false; }
        else if (c === 0xf3) { tb += (w(p) << 16) | w(p + 2); p = tb + w(p + 4); } // far layout: track base moves by dd.l, stream at pp.w
        else if (c === 0xfb && depth > 1) { depth--; p++; } // inner counted loop (conductor): one pass
        else if (c === 0xfb || c === 0xff) return c === 0xff;
        else if (c === 0xe0) slur = true; // E0: the next note slurs (no key-on)
        else if (c === 0xfa) depth++;
        else if (c === 0xe4) { trs = (sd[p++] << 24) >> 24; arg2?.(ch, c, sd[p - 1], -1, tick); }
        else if (c === 0xe8) { peg = sd[p++]; arg2?.(ch, c, peg, -1, tick); } // slurs: the E8 pitch envelope the note plays
        else if (ARG1.has(c)) { const v = sd[p++]; arg2?.(ch, c, v, -1, tick); }
        else if (CMD_LEN[c - 0xe0] === 3) { arg2?.(ch, c, sd[p], sd[p + 1], tick); p += 2; }
        else if (c === 0xec) p++;
        else if (CMD_LEN[c - 0xe0] === 1) arg2?.(ch, c, -1, -1, tick); // no-argument command (F4 re-key)
        else throw new Error(`unknown command ${c?.toString(16)} on track ${i}`);
      }
    };
    walk(tbase + ((w(bgm + 6 + i * 4) << 16) >> 16)); // pos is a signed word: streams before the track table sit below tbase
  }
  return out;
}

const key = (k: { ch: number; tick: number; n: number }) => `${k.tick}:${k.ch}:${k.n}`;

/** Conductor (dummy channel 0f) expanded to per-tick F9 values: intro plus `passes` loop passes (inner FA .. FB kk played kk times). */
function conductorTempos(seq: Uint8Array, passes: number): number[] {
  const sd = seq.subarray(8);
  const w = (o: number) => (sd[o] << 8) | sd[o + 1];
  const bgm = (w(4) << 16) | w(6), last = bgm + 4 + (sd[bgm + 3] - 1) * 4;
  expect(sd[last]).toBe(0x0f);
  const tempos: number[] = [];
  let stack: { at: number; left: number }[] = [], tempo = 0x7f;
  for (let p = bgm + w(bgm) + ((w(last + 2) << 16) >> 16); ;) {
    const c = sd[p++];
    if (c === 0xf9) tempo = sd[p++];
    else if (c < 0x80) for (let k = 0; k <= c; k++) tempos.push(tempo);
    else if (c === 0xfa) stack.push({ at: p, left: -1 });
    else if (c === 0xfb) {
      const top = stack[stack.length - 1], kk = sd[p++];
      if (kk === 0) { if (--passes <= 0) break; stack = [stack[0]]; p = stack[0].at; continue; } // outer loop end
      if (top.left < 0) top.left = kk;
      if (--top.left > 0) p = top.at; else stack.pop();
    } else if (c === 0xff) break;
    else throw new Error(`conductor command ${c.toString(16)}`);
  }
  return tempos;
}

// MDSDRV extended pitch envelope playback: 6-byte nodes (init, delta, len, next); frame k of a node plays init + (k+1)*delta.
function extFrames(env: number[], n: number): number[] {
  const w = (i: number) => (((env[i] << 8) | env[i + 1]) << 16) >> 16, out: number[] = [];
  let node = 0, delay = 0, mod = 0;
  while (out.length < n) {
    const i = node * 6;
    if (delay === 0) mod = w(i);
    mod += w(i + 2); out.push(mod);
    if (delay === env[i + 4] && env[i + 4] !== 255) { node = env[i + 5]; delay = 0; } else delay++;
  }
  return out;
}
const cycleFrames = (env: number[]) => { let f = 0; for (let i = 0; i < env.length; i += 6) f += env[i + 4] + 1; return f; };

describe('PSG period rounding', () => {
  it('psgFix makes the driver write the rounded Furnace period (highscorefollin PSG1 note 54: 76, not 75)', () => {
    expect(mdsPsgPitch(54 * 256)).toBe(75);
    expect(mdsPsgPitch(54 * 256 + psgFix(54))).toBe(76);
    expect(mdsPsgPitch(51 * 256 + psgFix(51))).toBe(90);
    for (let k = 9; k <= 84; k++) expect(mdsPsgPitch(k * 256 + psgFix(k)), `key ${k}`).toBe(Math.round(3579545 / (27.5 * 2 ** ((k + 3) / 12)) / 64));
  });
  it('newer_song_lol PSG1 04 55: psgFix keeps the vibrato nodes on the rounded Furnace period, not one period high', () => {
    const per = (nv: number) => Math.round(3579545 / (27.5 * 2 ** ((nv + 3) / 12)) / 64);
    const env = vibratoEnvelope(0, 5, 5);
    const nodes = extFrames(env, cycleFrames(env));
    // Old rule (smallest |detune| that hits the key's period) as the baseline: one PSG period high on many nodes.
    const edge = (k: number) => { for (let a = 0; a <= 128; a++) for (const d of a ? [-a, a] : [0]) if (mdsPsgPitch(k * 256 + d) === per(k)) return d; return 0; };
    const miss = (fix: (k: number) => number) => { let n = 0; for (let k = 24; k <= 72; k++) for (const w of nodes) if (mdsPsgPitch(k * 256 + fix(k) + w) !== per(k + w / 256)) n++; return n; };
    expect({ before: miss(edge), after: miss(psgFix) }).toEqual({ before: 810, after: 72 });
  });
  it('vibOffsets + psgFix: scoring on the 04xy offsets never misses more vibrato periods than the half-semitone default', () => {
    const per = (nv: number) => Math.round(3579545 / (27.5 * 2 ** ((nv + 3) / 12)) / 64);
    const offs = vibOffsets(5, 5);
    expect(offs).toContain(0);
    expect(Math.max(...offs.map(Math.abs))).toBeLessThanOrEqual(64);
    const miss = (k: number, d: number) => offs.filter((o) => mdsPsgPitch(k * 256 + d + 2 * o) !== per(k + o / 128)).length;
    for (let k = 24; k <= 72; k++) {
      expect(mdsPsgPitch(k * 256 + psgFix(k, offs)), `key ${k}`).toBe(per(k));
      expect(miss(k, psgFix(k, offs)), `key ${k}`).toBeLessThanOrEqual(miss(k, psgFix(k)));
    }
  });
  it('PSG 03xx slide steps write Furnace\'s rounded period, not the driver\'s truncated one (newer_song_lol PSG1 03 12: 141 vs 142)', () => {
    const per = (nv: number) => Math.round(3579545 / (27.5 * 2 ** ((nv + 3) / 12)) / 64);
    const node = (env: number[], i: number) => ((env[4 * i] << 8 | env[4 * i + 1]) << 16) >> 16;
    let ideal = 0, fixed = 0;
    for (let k = 24; k <= 72; k++) for (let o = -192; o <= 192; o += 9) {
      if (mdsPsgPitch(k * 256 + psgFix(k, undefined, o)) === per(k + o / 128)) fixed++; // 03xx under 04xy (slideCmd E4/E6)
      if (mdsPsgPitch(k * 256 + 2 * o + psgFix(k)) === per(k + o / 128)) ideal++;
      const base = k * 256 + psgFix(k), env = portaEnvelope(k + o / 128, k, 0, false, 9, 1, base); // E8 slide without vibrato
      for (let i = 0; env[4 * i] !== 0x7f && i < 64; i++) {
        const p = k * 128 + o - Math.sign(o) * Math.min(Math.abs(o), 9 * (i + 1)); // tick i + 1 of the linear slide
        expect(mdsPsgPitch(base + node(env, i)), `key ${k} o ${o} node ${i}`).toBe(per(p / 128));
      }
    }
    expect(fixed).toBe(49 * 43);
    expect(ideal).toBeLessThan(fixed);
  });
  it('psgOffsets scores arp steps, pitch macro values and vibrato together, undefined with none', () => {
    const ins = { macros: [{ code: 1, type: 0, mode: 0, length: 2, loop: -1, release: -1, speed: 1, delay: 0, data: [1, 0] }] } as never;
    expect(psgOffsets(ins, 223)).toEqual([0, 128]);
    expect(psgOffsets(ins, 223, [-3, 0, 3])).toEqual([-3, 0, 3, 125, 128, 131]);
    expect(psgOffsets({ macros: [] } as never, 223)).toBeUndefined();
  });
  it('psgOffsets: a non-looping arp lead step only gets the vibrato offsets of its own ticks (newer_song_lol PSG1, arp 1,0 with 04 55)', () => {
    const ins = { macros: [{ code: 1, type: 0, mode: 0, length: 2, loop: -1, release: -1, speed: 1, delay: 0, data: [1, 0] }] } as never;
    const got = psgOffsets(ins, 223, [-3, 0, 3], (t) => (t === 0 ? 18 : 99)) ?? [];
    expect([...got].sort((a, b) => a - b)).toEqual([-3, 0, 3, 146]);
  });
  it('vibNodeOff: the node MDSDRV plays n frames after an E8 or note byte, looping with the envelope cycle (PSG slide-step scoring)', () => {
    // newer_song_lol PSG2 04 6x at 72 Hz on 60 Hz frames: slide steps are scored on this node, not on every vibrato offset.
    const fpf = 72 / 60, env = vibratoEnvelope(16, 6, 6, 15, fpf), frames = extFrames(env, 3 * cycleFrames(env));
    frames.forEach((w, n) => expect(2 * vibNodeOff(16, 6, 6, 15, fpf, n), `frame ${n}`).toBe(w));
  });

  it('vibratoEnvelope: lead nodes play once, then the cycle goes on at its frame L; no lead keeps the plain envelope', () => {
    const plain = vibratoEnvelope(0, 5, 5), env = vibratoEnvelope(0, 5, 5, 15, 1, [10, 20]);
    const pf = extFrames(plain, 100);
    expect(extFrames(env, 100)).toEqual([10, 20, ...pf.slice(2, 100)]);
    expect(vibratoEnvelope(0, 5, 5, 15, 1, [])).toEqual(plain);
  });
});

describe('PSG envelope rate', () => {
  // Solar_Man "Hi-Hat Open" volume macro, 26 ticks.
  const hat = [15, 15, 15, 14, 14, 13, 13, 12, 11, 11, 10, 10, 9, 9, 8, 7, 6, 6, 5, 5, 4, 3, 2, 1, 1, 0];
  const ins = { macros: [{ code: 0, type: 0, mode: 0, length: hat.length, data: hat, speed: 1, delay: 0, loop: -1, release: -1 }] } as unknown as Parameters<typeof psgEnvelope>[0];
  // Volume steps only: `02 dd` before each later step is the key-off jump (silence once keyed off), and the last 2 bytes end the envelope.
  const steps = (env: number[]) => env.slice(0, -2).filter((b, k, e) => b >= 0x10 && e[k - 1] !== 0x02);
  const frames = (env: number[]) => steps(env).reduce((n, b) => n + (b >> 4), 0);
  it('a 56 Hz macro is resampled to NTSC frames (MDSDRV steps the envelope per VINT): 26 ticks play 28 frames, first node 3 frames at 15', () => {
    const env = psgEnvelope(ins, 184, new Lossy(), 56);
    expect(frames(env)).toBe(28);
    expect(env[0]).toBe(0x30);
    expect(env.slice(-2)).toEqual([0x01, 0x00]);
  });
  it('a per-hit phase starts the table on the Furnace tick the hit lands on (hit at driver frame f0 = Furnace tick k)', () => {
    expect(psgEnvelope(ins, 184, new Lossy(), 56, { f0: 0, k: 0 })[0]).toBe(0x40);
    expect(psgEnvelope(ins, 184, new Lossy(), 56, { f0: 11, k: 10 })[0]).toBe(0x30);
  });
  it('an on-frame (60 Hz) macro keeps one node per tick', () => {
    const env = psgEnvelope(ins, 184, new Lossy());
    expect(frames(env)).toBe(26);
    expect(steps(env).slice(0, 4)).toEqual([0x30, 0x21, 0x22, 0x13]);
    expect(env.slice(0, 7)).toEqual([0x30, 0x02, 3, 0x21, 0x02, 6, 0x22]);
  });
  it('a release point holds step rel at the driver sustain `01`; a release plays rel one more tick, then the rest (Shovel_Knight_Title PSG)', () => {
    const dec = [15, 14, 13, 12, 12, 0];
    const relIns = { macros: [{ code: 0, type: 0, mode: 0, length: dec.length, data: dec, speed: 1, delay: 0, loop: -1, release: 1 }] } as unknown as Parameters<typeof psgEnvelope>[0];
    const lossy = new Lossy(), env = psgEnvelope(relIns, 184, lossy);
    expect(env).toEqual([0x10, 0x02, 3, 0x11, 0x01, 0x11, 0x12, 0x23, 0x1f, 0x01, 0x00]);
    expect(psgEnvReleases(env)).toBe(true);
    expect(psgEnvReleases(psgEnvelope(ins, 184, new Lossy()))).toBe(false);
    expect(lossy.list()).toEqual([]);
  });
});

describe('pitch macro rate', () => {
  // Absolute pitch macro 10 then 20 (1/128 semitone), 13 ticks each, looping from the start.
  const pm = { code: 4, type: 0, mode: 0, length: 2, data: [10, 20], speed: 13, delay: 0, loop: 0, release: -1 } as unknown as Parameters<typeof pitchEnvelope>[0];
  it('a 56 Hz macro is resampled to NTSC frames (@do_peg steps per VINT): 13 ticks play 14 frames', () => {
    expect(pitchEnvelope(pm, new Lossy(), 56)).toEqual([0, 20, 0, 13, 0, 40, 0, 13, 0x7f, 0]);
  });
  it('an on-frame (60 Hz) macro keeps one frame per tick', () => {
    expect(pitchEnvelope(pm, new Lossy())).toEqual([0, 20, 0, 12, 0, 40, 0, 12, 0x7f, 0]);
  });
  // Furnace macroInt.cpp doMacro: with delay d, step 0 lasts d+1 ticks, later steps one per speed; a loop to step 0 skips the delay.
  const dm = { ...pm, speed: 2, delay: 3, loop: -1 } as typeof pm;
  it('a pitch macro delay holds step 0 for delay+1 ticks, not lossy', () => {
    const lossy = new Lossy();
    expect(pitchEnvelope(dm, lossy)).toEqual([0, 20, 0, 3, 0, 40, 0, 255, 0x7f, 1]);
    expect(lossy.list()).toEqual([]);
  });
  // genesis.cpp: a relative step adds to pitch2, which macroInit zeroes per note-on, so the note plays the running sum (Electric Keet ins 34).
  it('a relative pitch macro plays as its running sum, a moving loop unrolled to +-128 semitones and held, not lossy', () => {
    const rel = { ...pm, mode: 1, data: [0, -600], length: 2, loop: 1, speed: 1, delay: 0 } as typeof pm;
    const a = relPitchAbs(rel);
    expect([a.mode, a.loop, a.length, a.data[1], a.data[28]]).toEqual([0, -1, 29, -600, -16800]);
    const lossy = new Lossy();
    expect(pitchEnvelope(rel, lossy)).toBeDefined();
    expect(lossy.list()).toEqual([]);
    expect(relPitchAbs({ ...rel, data: [5, 10, -10], length: 3 } as typeof pm)).toMatchObject({ mode: 0, loop: 1, data: [5, 15, 5] });
  });
  it('a delayed pitch macro looping to step 0 replays step 0 for speed ticks only', () => {
    expect(pitchEnvelope({ ...dm, loop: 0 } as typeof pm, new Lossy())).toEqual([0, 20, 0, 3, 0, 40, 0, 1, 0, 20, 0, 1, 0, 40, 0, 1, 0x7f, 2]);
  });
});

describe('virtual tempo', () => {
  // Driver frame of each sequence tick for per-tick F9 values (mdsdrv.68k request loop, as furnaceToMds frameOfTick models it).
  const framesOf = (v: number[]) => {
    const fr = [0];
    for (let g = 1, c = 0; fr.length < v.length; g++) {
      const d = v[fr.length - 1] + 1, k = (c + d) >> 7;
      c = (c + d) & 127;
      for (let j = 0; j < k; j++) fr.push(g);
    }
    return fr.slice(0, v.length);
  };
  const merged = (fr: number[]) => fr.flatMap((g, i) => (i && g === fr[i - 1] ? [i] : []));
  it('frameTempos puts the NTSC merge on a frame where no channel changes, inside the 0.75-frame drift window (newer_song_lol 32.35 s, Phase 3a)', () => {
    // 60 Hz ticks on 59.92 Hz frames: one merge in 800 ticks, nominally at tick ~388 (drift 0.5).
    const plain = merged(framesOf(frameTempos(800, 1, 60)));
    expect(plain).toHaveLength(1);
    expect(Math.abs(plain[0] - 388)).toBeLessThan(3);
    // Every frame busy: no quiet frame, the merge stays at the nominal point.
    expect(merged(framesOf(frameTempos(800, 1, 60, new Uint8Array(800).fill(1))))).toEqual(plain);
    // Only frame 500 quiet: the merge moves there (drift 0.64, under the 0.75 bound).
    const busy = new Uint8Array(800).fill(1);
    busy[500] = 0;
    const fr = framesOf(frameTempos(800, 1, 60, busy));
    expect(merged(fr)).toEqual([500]);
    fr.forEach((g, t) => expect(Math.abs(g - (t * 59.922743) / 60)).toBeLessThan(0.75));
  });
  // Furnace runs macros and per-tick effects at s.hz; virtual tempo only moves the row counter (playback.cpp tempoAccum).
  it('Solar_Man at 180/150: PSG envelopes stay one step per engine tick (driver updates at s.hz, 56 Hz), the same bytes as without virtual tempo', async () => {
    const m = await parse('Solar_Man.fur');
    const envs = m.instruments.map((ins) => Buffer.from(psgEnvelope(ins, m.version, new Lossy())).toString('hex'));
    const base = Buffer.from(furnaceToMds(m).seq).toString('hex');
    const used = envs.filter((e) => e.length > 6 && base.includes(e));
    expect(used.length).toBeGreaterThan(0);
    m.subsongs[0].virtualTempo = 180; m.subsongs[0].virtualTempoD = 150;
    const vt = Buffer.from(furnaceToMds(m).seq).toString('hex');
    for (const e of used) expect(vt).toContain(e);
  });
  it('arp mtab holds count sequence ticks: at 72 Hz rows on a 60 Hz engine (spt 1.2) one-tick steps hold 1,1,2,1,1 ticks', () => {
    const am = { code: 1, type: 0, mode: 0, length: 5, data: [0, 12, 7, 0, 12], speed: 1, delay: 0, loop: -1, release: -1 } as unknown as Parameters<typeof arpTable>[0];
    const holds = (t: number[]) => t.filter((_, i) => i % 4 === 3 && i < t.length - 2);
    expect(holds(arpTable(am, new Lossy(), undefined, 1.2)!)).toEqual([0, 0, 1, 0, 0]);
    expect(holds(arpTable(am, new Lossy())!)).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('furnaceToMds', () => {
  for (const name of ['Fancy_Promenard.fur', 'Puyopuyo~n_DopplegangerArle-TsuuStyle.fur']) {
    it(`${name}: header, frame-tick command, decode round-trip`, async () => {
      const s = await convert(name);
      expect([...s.seq.subarray(0, 8)]).toEqual([0x10, 0x01, 0x1f, 0x00, 0x00, 0x03, 0x00, 0x02]);
      expect([...s.seq.subarray(8, 12)]).toEqual([0, 0, 0, 8]); // pcm_tab at sdtop+8
      expect(s.seq.length % 2).toBe(0);
      const want = s.keyOns.map((k) => ({ ...k, note: k.ch === 9 && k.note + 60 > 153 ? 119 : k.ch < 6 ? Math.max(-60, Math.min(119, k.note)) : Math.max(0, Math.min(0xdf - 0x82, k.note)) })) // noise above 153: snNoLowPeriods period 1 = key 119 via E4 transpose
        .map((k) => key({ ch: k.ch, tick: k.tick, n: k.note })).sort();
      const got = decode(s.seq).map(key).sort();
      expect(want.length).toBeGreaterThan(50);
      expect(got).toEqual(want);
    });
  }

  // Furnace CONVERT_FNUM_BLOCK: above A-7 block 7 with the F-number doubled per octave, below C-0 block 0 with it halved.
  // The note byte stops at A-7 (0xdf), so the exporter carries the rest on E4 and the driver (mds_get_fm_pitch) shifts the F-number.
  it('FM keys outside C-0..A-7 keep their key: RaveOfDoom above A-7, MegadriveOverdrive below C-0', async () => {
    for (const [name, outside] of [['RaveOfDoom.fur', (n: number) => n > 93], ['MegadriveOverdrive.fur', (n: number) => n < 0]] as const) {
      const s = await convert(name);
      const want = s.keyOns.filter((k) => k.ch < 6).map((k) => key({ ch: k.ch, tick: k.tick, n: k.note })).sort();
      const got = decode(s.seq).filter((k) => k.ch < 6).map(key).sort();
      expect(s.keyOns.some((k) => k.ch < 6 && outside(k.note))).toBe(true);
      expect(got).toEqual(want);
      expect(s.lossy.some((l) => l.includes('FM note'))).toBe(false);
    }
  });

  it('Fancy_Promenard: PSG1 and PSG2 keys write the period Furnace writes, PSG volume is the raw attenuation', async () => {
    const s = await convert('Fancy_Promenard.fur');
    // PSG3 carries the noise rate here (period 1), so only PSG1 and PSG2 are tone channels. MDSDRV mds_psg_freq_tab; Furnace 0.6.8.3 sms.cpp: period = clock / (27.5 Hz * 2^((note+3)/12)) / toneDivider 64, note = Furnace note value.
    const TAB = [1710, 1614, 1524, 1438, 1357, 1281, 1209, 1141, 1077, 1017, 960, 906];
    const tones = decode(s.seq).filter((k) => (k.ch === 6 || k.ch === 7) && k.n >= 12);
    expect(tones.length).toBeGreaterThan(50);
    // The key is the Furnace note value itself, so the period check below is against Furnace's note.
    expect(new Set(tones.map((k) => k.n))).toEqual(new Set(s.keyOns.filter((k) => (k.ch === 6 || k.ch === 7) && k.note >= 12).map((k) => k.note)));
    for (const { n } of tones) {
      const fur = Math.round(3579545 / (27.5 * 2 ** ((n + 3) / 12)) / 64);
      expect(Math.abs((TAB[n % 12] >> Math.floor(n / 12)) - fur)).toBeLessThanOrEqual(1);
    }
    // Volume 12 must be E2 $8c (attenuation 3, added to the envelope like VOL_SCALE_LOG), not the MML scale.
    const hex = Buffer.from(s.seq).toString('hex');
    expect(hex).toContain('e28c');
  });
  it('highscorefollin: a noise arp in PSG3-rate mode steps the PSG3 period like Furnace easy noise (crash 8,6,5,4,3)', async () => {
    // Measured 34.13 s: Furnace crash (arp -5,-3,-2,-1,0, note 70) writes PSG3 periods 8,6,5,4,3; the table's `16 tt` sets t_trs.
    const s = await convert('highscorefollin.fur');
    const sd = s.seq.subarray(8), w = (o: number) => (sd[o] << 8) | sd[o + 1];
    const bgm = (w(4) << 16) | w(6), tbase = bgm + w(bgm), TAB = [1710, 1614, 1524, 1438, 1357, 1281, 1209, 1141, 1077, 1017, 960, 906];
    const periods = new Set<string>();
    const walk = (p: number, mt: number): void => { // every track, subroutines followed: note byte + table tt -> PSG3 period
      for (;;) {
        const c = sd[p++];
        if (c === 0xeb) mt = sd[p++];
        else if (c >= 0x82 && c < 0xe0) {
          p++;
          if (!mt) continue;
          const ks: number[] = [];
          for (let q = tbase + ((w(tbase + (mt - 1) * 2) << 16) >> 16); sd[q] === 0x16; q += 4) ks.push(c - 0x82 + ((sd[q + 1] << 24) >> 24));
          periods.add(ks.map((k) => TAB[k % 12] >> Math.floor(k / 12)).join(','));
        } else if (c === 0xfe) walk(tbase + ((w(tbase + sd[p++] * 2) << 16) >> 16), mt);
        else if (c === 0xfb || c === 0xff) return;
        else if (c === 0x81 || ARG1.has(c)) p++;
      }
    };
    for (let i = 0; i < sd[bgm + 3]; i++) walk(tbase + w(bgm + 6 + i * 4), 0);
    expect([...periods]).toContain('8,6,5,4,3');
  });
  it('portaEnvelope: Furnace linear-period 03xx step as one pitch-envelope node per tick, relative to the target (exact bytes)', () => {
    // nv 48 -> 50, xx 3: four ticks of -386, -256, -122, 0 (1/256 semitone), a held 0 node (len 255), jump to it.
    expect(Buffer.from(portaEnvelope(48, 50, 3)).toString('hex')).toBe('fe7e0000ff000000ff860000000000000000' + '00ff7f04');
  });
  it('portaEnvelope: linear-pitch 03xx steps xx * pitchSlideSpeed / 128 semitone per tick, one node per frame at tpf ticks per frame', () => {
    // RubyIllusions / djtBMX (linearPitch 2, pitchSlideSpeed 4): nv 48 -> 50, step 12/128 semitone = 22 ticks; node = 2 * (cur - dest).
    const one = Buffer.from(portaEnvelope(48, 50, 3, true, 12)).toString('hex');
    expect(one.slice(0, 8)).toBe('fe180000');
    expect(one.slice(-4)).toBe('7f16'); // 22 stepping nodes, then the held target node
    const two = Buffer.from(portaEnvelope(48, 50, 3, true, 12, 2)).toString('hex'); // F9 ff: two sequence ticks per frame
    expect(two.slice(0, 8)).toBe('fe300000');
    expect(two.slice(-4)).toBe('7f0b');
  });
  it('portaPath: Fancy_Promenard FM2 o0 r4 A-4 retargets the running E2 97 slide, Furnace VGM 468.98 454.35 440.13 Hz after it', () => {
    // The A-4 has no 03xx, so playback.cpp only moves portaNote; the ROM continues this path from the row-4 tick (was a jump to 440.13).
    const hz = portaPath(64, 57, 36, true).map((k) => 27.5 * 2 ** ((k - 9) / 12));
    // Ideal equal-temperament Hz, Furnace's fnum quantisation is within 0.6 cent.
    const cents = hz.slice(-3).map((h, i) => Math.abs(1200 * Math.log2(h / [468.98, 454.35, 440.13][i])));
    expect(Math.max(...cents)).toBeLessThan(0.6);
  });
  it('portaEnvelope: non-linear FM slide steps the fnum, so the Hz step halves once the pitch drops below the block (note 60)', () => {
    // Fancy_Promenard FM2 E2 95 on E-5 (linearPitch 0), measured in Furnace's VGM: -29.26 Hz per tick, -14.63 below ~512 Hz.
    const env = portaEnvelope(64, 59, 36, true), b = 27.5 * 2 ** ((59 - 9) / 12), hz: number[] = [];
    for (let i = 0; i + 3 < env.length && env[i] !== 0x7f; i += 4) hz.push(b * 2 ** (((env[i] << 24) >> 16 | env[i + 1]) / 3072));
    const steps = hz.slice(1).map((h, i) => Math.round(hz[i] - h)); // nodes are 1/256 semitone: whole Hz
    expect(steps.slice(0, 4)).toEqual([29, 29, 29, 29]);
    expect(steps[4]).toBe(15); // first tick under 523.25 Hz (fnum below boundaryBottom: block - 1)
  });
  it('Fancy_Promenard: PSG 03xx tone portamento is emitted as slur + per-slide pitch envelope (E0 E8 xx), not the E7 glide', async () => {
    const { seq } = await convert('Fancy_Promenard.fur');
    expect(Buffer.from(seq).toString('hex')).toMatch(/e0e8[0-9a-f]{2}/);
    // Decoded commands, not a hex search: the offset tables can hold the bytes e0 e7.
    let glides = 0;
    decode(seq, false, false, -1, (_ch, c) => { if (c === 0xe7) glides++; });
    expect(glides).toBe(0);
  });
  it('Puyopuyo: a pitch macro of n one-tick steps writes node length 0 (the driver holds length+1 ticks, mdsdrv.68k @do_peg)', async () => {
    // ins 2 pitch macro -117,-84,-50,0 (1/128 semitone) = -234,-168,-100,0 in 1/256 semitone; measured in MAME: nodes 2 ticks apart before the fix, 1 tick (Furnace) after.
    const hex = Buffer.from((await convert('Puyopuyo~n_DopplegangerArle-TsuuStyle.fur')).seq).toString('hex');
    expect(hex).toContain('ff160000ff580000ff9c000000000' + '0ff7f03');
  });
  it('golden_shit: linear-pitch 02xx is an extended pitch envelope (slide node, then hold at the clamp), measured 1:1 in MAME', async () => {
    // 02 c0, pitchSlideSpeed 4, tpf 1: delta 2 * -768 = 0xfa00 per frame, 14 frames (len 0d), next node 1 holds at the key-0 limit 0xa800.
    const hex = Buffer.from((await convert('golden_shit.fur')).seq).toString('hex');
    expect(hex).toContain('0000fa000d01a800');
  });
  it('Solar_Man FM4: a 02xx slide at 56 Hz steps once per driver update (timer B at 56 Hz), no held frames from the 60 Hz VINT staircase (68.77 s)', async () => {
    // Furnace steps once per engine tick; frame k plays tick round((k+1)*fpf). Runs of 8 and 15 sliding frames with a one-frame hold between
    // them (delta 0, len 0). The smooth ramp drifted up to 50 cents from the VGM; measured in MAME: 10 frames off before, 0 after.
    const hex = Buffer.from((await convert('Solar_Man.fur')).seq).toString('hex');
    // Before the timer tick the driver ran on VINT: runs of 8 and 15 sliding frames with a one-frame hold (delta 0, len 0) between them.
    expect(hex).not.toContain('000000180701' + '00c000000002' + '00c000180e03');
  });
  it('Solar_Man FM4: a chunk head after a finished one-shot arp holds the last step (EB 00 E4 00) instead of restarting the table (34.3 s, Phase 2u)', async () => {
    // Instrument 21 arp 12,0 one-shot. The head restated EB 18, the driver stepped the table on the key-off rest and played +12 for a frame.
    const hex = Buffer.from((await convert('Solar_Man.fur')).seq).toString('hex');
    expect(hex.split('e800eb00e400e207').length - 1).toBe(2); // 0 before the fix (E1 16 is skipped: the voice is already loaded); heads where the arp still runs keep EB 18
  });
  it('golden_shit: FM voice operators keep Furnace register order (+0,+4,+8,+C), as Furnace genesis.cpp and MDSDRV write them', async () => {
    // FM2 voice, from Furnace's own VGM: DT/MUL 02 04 05 02, KS/AR 1b 1a 8d 18 (the [0,2,1,3] remap wrote 02 05 04 02 / 1b 8d 1a 18).
    const hex = Buffer.from((await convert('golden_shit.fur')).seq).toString('hex');
    expect(hex).toContain('020405021b1a8d18');
    expect(hex).not.toContain('020504021b8d1a18');
  });
  it('highscorefollin FM3 order 8 row 64: instrument 21 (alg 3, TL 13 23 21 16, kvs 1 2 1 0) restates KVS with EE so TL matches Furnace 16 23 24 16 at attenuation 3', async () => {
    // MDSDRV adds the volume to carriers only (op 3 for alg 3). Furnace KVS scales ops 0 and 2 (kvs 1) and leaves op 3 (kvs 0) alone.
    const m = await parse('highscorefollin.fur');
    expect(m.instruments[21].fm!.operators.map((o) => [o.tl, o.kvs])).toEqual([[13, 1], [23, 2], [21, 1], [16, 0]]);
    const hex = Buffer.from(furnaceToMds(m).seq).toString('hex');
    expect(hex).toContain('ee0010ee0218ee030d'); // op0 13+3, op2 21+3, op3 16-3 (driver adds 3 back)
  });
  it('Solar_Man FM6: the Snare (sample instrument with no SM feature) plays sample 0 like Furnace (DivInstrumentAmiga initSample 0), so order 0 row 4 keys on', async () => {
    const m = await parse('Solar_Man.fur');
    expect(m.instruments[4].amiga).toBeUndefined();
    const ticks = furnaceToMds(m).keyOns.filter((k) => k.ch === 5).map((k) => k.tick);
    expect(ticks.slice(0, 4)).toEqual([0, 10, 20, 35]); // rows 0, 2, 4 (Snare), 7 at speed 5
  });
  it('Kobito FM6: after 17 01 a non-sample note (ins -1, then FM instruments) is compat DAC like Furnace 0.6.8.3, never an FM key-on', async () => {
    // genesis.cpp 0.6.8.3: dacMode from 17xx holds over non-sample notes (only a sample instrument's note sets furnaceDac and can clear it);
    // such a note plays sample 12*sampleBank+note%12, or nothing when that sample does not exist. Kobito has 3 samples and no 17 00.
    const s = await convert('Kobito_of_the_Shining_Needle.fur');
    expect(s.lossy.some((l) => l.startsWith('FM6 compat DAC'))).toBe(false);
    const cmds: Array<[number, number]> = [];
    const notes = decode(s.seq, false, false, 5, (_ch, c, _a, _b, tick) => cmds.push([c, tick])).filter((k) => k.ch === 5);
    const firstPcm = cmds.findIndex(([c]) => c === 0xf0);
    expect(firstPcm).toBeGreaterThanOrEqual(0); // PCM header select
    // The song head's E1 precedes row 0's 17 01; after it no FM voice up to the first 17 00 (tick 5126), also in later chunk heads
    // (dacMode is channel state, not chunk state). Before the fix every order after the first keyed FM6 (Kobito 84.44 -> 95.75).
    expect(cmds.slice(firstPcm).filter(([c, t]) => c === 0xe1 && t < 5126)).toEqual([]);
    expect(cmds.some(([c, t]) => c === 0xe1 && t >= 5126)).toBe(true); // 17 00 hands FM6 back to FM
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.filter((k) => k.tick < 5126).every((k) => (k.n + 60) % 12 < 3)).toBe(true); // out-of-range notes became key-offs
  });
  it('Kobito FM6: a compat DAC note plays its sample at the sample\'s own rate (genesis.cpp 0.6.8.3 dacRate = sample->rate), not at note pitch', async () => {
    // Sample 0: 8107 frames at rate 32000 (c4Rate 8363). MDSDRV rate 8 (8 * 2190 Hz) gets floor(8107 / (32000 / 17520)) frames.
    const s = await convert('Kobito_of_the_Shining_Needle.fur');
    const n = Math.floor(8107 / (32000 / 17520)), q = s.seq;
    const hdr = q.findIndex((b, i) => b === 8 && q[i + 4] === 0 && q[i + 5] === 0 && q[i + 6] === n >> 8 && q[i + 7] === (n & 255));
    expect(hdr).toBeGreaterThan(0);
  });
  it('RaveOfDoom: 30xx hard reset releases one tick before the note with SL_RR 0x0F on all four operators, then the note restores the instrument SL_RR', async () => {
    // genesis.cpp tick(): key-off, SL_RR 0x0f per operator, hardResetCycles, key-on, instrument SL_RR. MDSDRV keys off and on in one update.
    const s = await convert('RaveOfDoom.fur');
    const hex = Buffer.from(s.seq).toString('hex');
    expect(hex).toContain('ed800fed840fed880fed8c0f00'); // ED SL_RR x4, then a one-tick rest
    expect(s.lossy.some((l) => l.includes('no command'))).toBe(false);
    const want = s.keyOns.filter((k) => k.ch < 6).map((k) => key({ ch: k.ch, tick: k.tick, n: k.note })).sort();
    expect(decode(s.seq).filter((k) => k.ch < 6).map(key).sort()).toEqual(want);
  });
  it('SpareHalloween2: an OP2-OP4 instrument on extended channel 3 loads its own operator (driver E1 on the operator track), not lossy', async () => {
    // Furnace genesisext.cpp commitStateExt: an ext operator's instrument writes only that operator's registers. MDSDRV took only the
    // transpose from an operator track's E1, so FM3 played OP1's voice; the driver now loads the unmasked operators (mds_fm3_skip_tab).
    expect(readFileSync(join(ROOT, 'third-party/mdsdrv/src/mdsdrv.68k'), 'utf8')).toContain('mds_fm3_skip_tab');
    const s = await convert('SpareHalloween2.fur');
    expect(s.lossy.some((l) => l.startsWith('extended channel 3: OP2-OP4 instrument other'))).toBe(false);
    expect(s.lossy.some((l) => l.startsWith('extended channel 3: OP2-OP4 instrument algorithm'))).toBe(false);
  });
  it('notime / waterfall: an OP2-OP4 instrument with another algorithm loads it with OP1\'s feedback (driver B2 write), not lossy', async () => {
    // genesisext.cpp commitStateExt writes state.alg (the operator instrument's) | state.fb << 3 (OP1's, fbAllOps off) to B2.
    // The driver skipped B2 for an operator track (@no_fb_alg); it now writes (instrument alg | w_fm3_alg feedback).
    const drv = readFileSync(join(ROOT, 'third-party/mdsdrv/src/mdsdrv.68k'), 'utf8');
    expect(drv).toMatch(/move\.b\tw_fm3_alg\(work\),d3[^\n]*\n\tandi\.b\t#\$38,d3/);
    for (const f of ['notime.fur', 'waterfall.fur']) {
      const s = await convert(f);
      expect(s.lossy.some((l) => l.startsWith('extended channel 3: OP2-OP4 instrument algorithm'))).toBe(false);
    }
  });
  it('SpareHalloween2: 00xy under a linear 01xx/02xx is held per Furnace tick until the slide reaches its target, not lossy', async () => {
    // playback.cpp nextTick steps the arp only while portaSpeed < 1; 02 08 on FM5/FM6 (o51) and 02 20 / 01 25 on FM1 (o46) never reach
    // note -60 / 119 inside the row, so the arp holds exactly as Furnace holds it. Only 03xx / non-linear slides stay row-level.
    const s = await convert('SpareHalloween2.fur');
    expect(s.lossy.some((l) => l.startsWith('00xy under a pitch slide'))).toBe(false);
  });
  it('01xx/02xx on the noise channel: a PSG3-rate tone-region slide plays as E8, 0100 is not lossy', async () => {
    // sms.cpp 309-323: a PSG3-rate noise mode takes the period from chan[3].freq, so the slide is heard; MDSDRV runs the noise track
    // through the PSG pitch path (mdsdrv.68k mds_psgn_update). The converter handled 01/02 only on FM and PSG ("effect 01" lossy).
    const sm = await convert('Solar_Man.fur'); // ch9 noise, 01 08 / 01 22 on easy-noise (nv 93-108) and tone-region (nv 60) notes
    expect(sm.lossy.some((l) => l.startsWith('effect 01'))).toBe(false);
    expect(sm.lossy.some((l) => l.startsWith('01xx/02xx on an easy-noise note'))).toBe(false); // linear pitch: mapped per frame, see below
    const e8: number[] = [];
    decode(sm.seq, false, false, 9, (_ch, c, _a, _b, tick) => { if (c === 0xe8) e8.push(tick); });
    expect(e8.some((t) => t >= 2540 && t <= 2560)).toBe(true); // 01 22 on the nv 60 hit (tick 2545)
    const agt = await convert('All Good Times.fur'); // ch12 noise, 01 with an empty value: stops a slide, nothing lost
    expect(agt.lossy.some((l) => l.startsWith('effect 01'))).toBe(false);
  });
  it('01xx on an easy-noise note (linear pitch) plays as an E8 that steps the PSG3 period once per semitone (Solar_Man ch9)', async () => {
    // sms.cpp snCalcFreq: above the easy threshold period = (16<<7 - (curFreq - threshold)) >> 7, so the slide moves in whole period
    // steps; the converter dropped these 29 slides. Each frame's offset now goes through noisePitch (driver key per period).
    const sm = await convert('Solar_Man.fur');
    expect(sm.lossy.some((l) => l.startsWith('01xx/02xx on an easy-noise note') || l.startsWith('01xx/02xx past the driver top key'))).toBe(false);
    const e8: number[] = [];
    decode(sm.seq, false, false, 9, (_ch, c, _a, _b, tick) => { if (c === 0xe8) e8.push(tick); });
    expect(e8).toContain(1945); // first easy-noise 01 08 slide on ch9
  });
  it('SpareHalloween2: a 00xy step after 0100 drops the 01xx offset (FM1 o46 r8), so the instrument pitch envelope plays again', async () => {
    // playback.cpp nextTick: 0100 sets portaSpeed -1, the arp steps on the next tick, and each step is a LEGATO that sets baseFreq
    // from the note (genesis.cpp), so the slide offset is gone. The converter kept it as a constant E8 node until the next note.
    const s = await convert('SpareHalloween2.fur');
    const e8: number[] = [];
    decode(s.seq, false, false, 0, (_ch, c, a, _b, tick) => { if (c === 0xe8 && a === 0) e8.push(tick); });
    expect([8460, 8640, 8820, 9000].every((t) => e8.includes(t))).toBe(true);
  });
  it('SpareHalloween2: a 03xx that already reached its target does not hold a later 00xy (FM5 o50 r0), not lossy', async () => {
    // playback.cpp nextTick: the porta sets portaSpeed 0 on reaching the target (targetResetsSlides), so the arp steps again.
    const s = await convert('SpareHalloween2.fur');
    expect(s.lossy.some((l) => l.startsWith('00xy under a 03xx porta'))).toBe(false);
  });
  it('highscorefollin (Furnace version < 224): FM operators parse without the v224 block byte, so the Wurlitzer voice writes TL 1e 1c 10 16 like Furnace', async () => {
    // Raw FM feature: f4 47 00 20 | 52 1e df 07 ... The extra block byte read shifted every operator one byte (TL 5f 5f 19 19, -14 dB on FM1).
    const m = await parse('highscorefollin.fur');
    expect(m.instruments[3].fm!.operators.map((o) => o.tl)).toEqual([0x1e, 0x1c, 0x10, 0x16]);
    expect(Buffer.from(furnaceToMds(m).seq).toString('hex')).toContain('1e1c1016');
  });
  it('highscorefollin: FM4 03 08 on a row without a note (order 0 row 62) ends there, so the E3 + 01 04 at row 64 keys on and slides (measured 1:1 in MAME)', async () => {
    // Furnace: 03xx with no note ports to the playing note, reaches it on the first tick, targetResetsSlides drops it. Before the fix the
    // porta leaked into row 64: no key-on, a 03 slide from D#3. The row must convert exactly as if the 03 08 were not there.
    const m = await parse('highscorefollin.fur');
    const row62 = m.patterns.get(`0_3_${m.subsongs[0].orders[3][0]}`)!.rows[62]!;
    expect(row62.effects).toEqual([{ type: 3, value: 8 }]);
    const row64 = m.patterns.get(`0_3_${m.subsongs[0].orders[3][0]}`)!.rows[64]!;
    const hex = () => Buffer.from(furnaceToMds(m).seq).toString('hex');
    // Both with the row 64 01 04 (01xx ends a porta) and without it (the no-note 03xx ends on its own).
    for (const fx64 of [row64.effects, []]) {
      row64.effects = fx64; row62.effects = [{ type: 3, value: 8 }];
      const withPorta = hex();
      row62.effects = [];
      expect(withPorta).toBe(hex());
    }
  });
  it('Fancy_Promenard PSG: 03xx after a note-off is a plain note-on (Furnace playback.cpp keeps doNote), so it converts as if the 03 were not there', async () => {
    // PSG = the last four channels (PSG3 tone, noise excluded). Before the fix the PSG export slid from the last key even with the channel keyed off; FM already required a sounding channel.
    const m = await parse('Fancy_Promenard.fur');
    const sub = m.subsongs[0];
    let hit: { rows: NonNullable<ReturnType<typeof m.patterns.get>>['rows']; r: number } | null = null;
    for (let ch = sub.orders.length - 4; ch < sub.orders.length - 1; ch++) for (const p of new Set(sub.orders[ch])) {
      const rows = m.patterns.get(`0_${ch}_${p}`)?.rows;
      if (!hit && rows) for (let r = 1; r < rows.length; r++) {
        const c = rows[r], b = rows[r - 1];
        if (c && !(c.note === 0 && c.octave === 0) && c.note < 100 && c.effects?.some((e) => e.type === 3 && e.value > 0) && (!b || b.note < 100)) { hit = { rows, r }; break; }
      }
    }
    expect(hit).not.toBeNull();
    const { rows, r } = hit!;
    rows[r - 1] = { ...(rows[r - 1] ?? rows[r]!), note: 100, octave: 0, effects: [] };
    const fx = rows[r]!.effects, hex = () => Buffer.from(furnaceToMds(m).seq).toString('hex');
    const withPorta = hex();
    rows[r]!.effects = fx.filter((e) => e.type !== 3);
    expect(withPorta).toBe(hex());
  });
  it('Fancy_Promenard PSG: === and REL on an envelope with no release section only release the macros (sms.cpp NOTE_OFF_ENV), so the note sounds on', async () => {
    // Parser cell codes: -1 empty, 180 OFF, 181 ===, 182 REL.
    const m = await parse('Fancy_Promenard.fur');
    const sub = m.subsongs[0], empty = (c: { note: number; effects?: unknown[] } | undefined) => !c || (c.note === -1 && !c.effects?.length);
    const noRel = (i: number) => !m.instruments[i]?.macros.some((x) => x.code === 0 && x.length > 0 && x.release >= 0 && x.release < x.length - 1);
    let hit: { rows: NonNullable<ReturnType<typeof m.patterns.get>>['rows']; r: number } | null = null;
    for (let ch = sub.orders.length - 4; ch < sub.orders.length - 1 && !hit; ch++) for (const p of new Set(sub.orders[ch])) {
      const rows = m.patterns.get(`0_${ch}_${p}`)?.rows;
      if (!hit && rows && !rows.some((c) => c?.effects?.some((e) => e.type === 3 || e.type === 0xea))) for (let r = 0; r + 1 < rows.length; r++) {
        const c = rows[r];
        if (c && c.note >= 0 && c.note < 100 && c.instrument >= 0 && noRel(c.instrument) && empty(rows[r + 1])) { hit = { rows, r: r + 1 }; break; }
      }
    }
    expect(hit).not.toBeNull();
    const { rows, r } = hit!, was = rows[r], hex = () => Buffer.from(furnaceToMds(m).seq).toString('hex');
    rows[r] = { note: -1, octave: 0, instrument: -1, volume: -1, effects: [] } as unknown as typeof was;
    const held = hex();
    for (const note of [181, 182]) { rows[r] = { note, octave: 0, instrument: -1, volume: -1, effects: [] } as unknown as typeof was; expect(hex()).toBe(held); }
    rows[r] = { note: 180, octave: 0, instrument: -1, volume: -1, effects: [] } as unknown as typeof was;
    expect(hex()).not.toBe(held); // a hard note-off still keys off
    rows[r] = was;
  });
  it('vibratoEnvelope: 04 47 plays a 16-frame cycle of 2 * ((7 * vibTable[pos] * 15) >> 4) / 15, first frame at pos 4, looping to frame 0', () => {
    const env = vibratoEnvelope(0, 4, 7), f = extFrames(env, 32);
    expect(cycleFrames(env)).toBe(16);
    expect(f[0]).toBe(0x2a); // vibTable[4] = 48: (7*48*15)>>4 = 315, /15 = 21
    expect(f[15]).toBe(0); // pos 64 = 0
    expect(f[7]).toBe(0); // pos 32: vibTable 0
    expect(f[11]).toBe(-110); // pos 48: vibTable -127, (7*-127*15)>>4 = -834, /15 = -55
    expect(f.slice(16)).toEqual(f.slice(0, 16));
  });
  it('newer_song_lol: per-tick 03xx-under-04xy slides push stream data past 32 KiB, so streams split around the track table (pos is a signed word in 0(tbase,pos))', async () => {
    const s = await convert('newer_song_lol.fur'), sd = s.seq.subarray(8), w = (o: number) => (sd[o] << 8) | sd[o + 1];
    const bgm = w(6), tbase = bgm + w(bgm), n = sd[bgm + 3];
    const pos = Array.from({ length: n }, (_, i) => { const v = w(bgm + 4 + i * 4 + 2); return v >= 0x8000 ? v - 0x10000 : v; });
    expect(tbase & 1).toBe(0);
    expect(sd.length - (bgm + 4 + n * 4)).toBeGreaterThan(0x8000); // more stream data than one signed half fits
    expect(Math.min(...pos)).toBeGreaterThanOrEqual(-0x8000);
    expect(sd.length - tbase).toBeLessThanOrEqual(0x8000);
  });
  it('04xy: a 03xx note on a keyed-on channel keeps the vibrato phase (playback.cpp doNote=false), newer_song_lol FM1 row 2', async () => {
    // 180/150 at 60 Hz: 72 Hz sequence ticks, driver tempo round(72 * 128 / NTSC) - 1, fpf = tpf * 5/6 Furnace ticks per frame.
    const fpf = Math.round(72 * 128 / 59.922743) / 128 * 5 / 6;
    const hex = Buffer.from((await convert('newer_song_lol.fur')).seq).toString('hex');
    // Row 1 (sequence tick 6 = Furnace tick 5) starts 04 44; row 2 (tick 12 = Furnace tick 10) is a note with 03 44 on the sounding note:
    // the phase runs on from pos (10 - 5) * 4 = 20 instead of restarting at 0.
    expect(hex).toContain(Buffer.from(vibratoEnvelope(8, 4, 4, 15, fpf)).toString('hex'));
  });
  it('03xx under 04xy on an arp-macro instrument: the slide transpose rides in the slur note\'s own mtab, since `16 tt` and E4 both set t_trs (newer_song_lol PSG1 order 0 row 31)', async () => {
    // SustainedSquare (ins 2) arp [1, 0, ...] still steps when row 31 slides 03 12 under 04 44; a plain E4 would be overwritten next tick.
    const hex = Buffer.from((await convert('newer_song_lol.fur')).seq).toString('hex');
    expect(hex).toMatch(/16fe81..16ff81..160081/); // arp 0 + slide transpose -2, -1, 0 per sequence tick
  });
  it('newer_song_lol PSG1: a note under a 03xx still in flight retargets the slide, and 03xx onto the reached note is no key-on (both slur, playback.cpp inPorta)', async () => {
    // Order 4 row 9 (tick 1590) slides 03 12; row 10 (tick 1596) is a plain note before the target: Furnace keeps sliding (measured 940 -> 1107 Hz).
    // Order 3 row 49 (tick 1446) is 03 12 onto the note already playing: no NOTE_ON, so the arp macro does not restart (was a -100 cent dip).
    const d = decode((await convert('newer_song_lol.fur')).seq, false, true, 6);
    expect(d.find((e) => e.tick === 1590)).toMatchObject({ s: 1 });
    expect(d.find((e) => e.tick === 1596)).toMatchObject({ s: 1 });
    expect(d.find((e) => e.tick === 1446)).toMatchObject({ s: 1 });
    // The retarget keeps doNote, so Furnace resets the 04 44 vibrato phase (playback.cpp commit note on): same E8 item as the
    // order 4 row 0 note (tick 1536, 04 44 from pos 0). Was mid-phase, half a cycle off (22.33 s 51.6 cents high).
    expect(d.find((e) => e.tick === 1596)!.peg).toBe(d.find((e) => e.tick === 1536)!.peg);
  });
  it('decode walks every track of newer_song_lol to its end (streams placed before the track table have a negative pos)', async () => {
    const d = decode((await convert('newer_song_lol.fur')).seq);
    expect(new Set(d.map((e) => e.ch)).size).toBeGreaterThanOrEqual(8);
  });
  it('04xy with 01xx: E8 stays the vibrato and the ramp rides per tick in E4/E6, xx * pitchSlideSpeed per Furnace tick from the row tick (not lossy)', async () => {
    // Furnace (playback.cpp 01xx -> DIV_CMD_NOTE_PORTA every tick, genesis.cpp linear: baseFreq += xx * pitchSlideSpeed in 1/128 semitone;
    // vibrato adds to pitch separately), so the driver pitch (1/256 semitone) after Furnace tick f is 2 * xx * pss * (f + 1) + detune.
    const m = await parse('Solar_Man.fur');
    m.compatFlags.linearPitch = 2;
    const pss = Number(m.compatFlags.pitchSlideSpeed) || 1;
    m.patterns.get(`0_0_${m.subsongs[0].orders[0][0]}`)!.rows[0]!.effects!.push({ type: 0x04, value: 0x47 }, { type: 0x01, value: 0x03 });
    const s = furnaceToMds(m);
    expect(s.lossy.some((l) => l.startsWith('04xy with a pitch slide'))).toBe(false);
    let trs = 0, dtn = 0;
    const at = new Map<number, number>();
    decode(s.seq, false, false, 0, (_ch, c, a, _b, tick) => {
      if (c === 0xe4) trs = (a << 24) >> 24; else if (c === 0xe6) dtn = (a << 24) >> 24; else return;
      at.set(tick, trs * 256 + dtn);
    });
    const o = [0, 1, 2, 3, 4].map((t) => at.get(t));
    expect(o.every((v) => v !== undefined)).toBe(true);
    expect(o).toEqual([0, 1, 2, 3, 4].map((t) => 2 * 3 * pss * (t + 1))); // instrument 11 has no detune
    expect(decode(s.seq, false, true, 0).find((e) => e.tick === 0)!.peg).toBeGreaterThan(0); // the note plays the vibrato E8
  });
  it('highscorefollin: mid-note 04 66 on FM2 (order 0 row 32) is an E8 extended vibrato envelope from pos 0, not lossy', async () => {
    const s = await convert('highscorefollin.fur');
    expect(Buffer.from(s.seq).toString('hex')).toContain(Buffer.from(vibratoEnvelope(0, 6, 6)).toString('hex'));
    expect(s.lossy.some((l) => l.startsWith('effect 04'))).toBe(false);
  });
  it('0Axy: volume slides down one step per tick, row tick included, one E2 per changed tick (Solar_Man FM1, 0A 04)', async () => {
    const s = await solarManRow0([{ type: 0x0a, value: 0x04 }]);
    const hex = Buffer.from(s.seq).toString('hex');
    expect(hex).toContain('e20d8100e20e8100e20f8100e2108100'); // ticks 1..4: volume 114..111 = E2 127-v as ties
    expect(s.lossy.some((l) => l.startsWith('effect 0A'))).toBe(false);
  });
  it('FAxy: fast volume slide, four times 0Axy: FA 01 plays what 0A 04 plays, and is no longer lossy (golden_shit)', async () => {
    const s = await solarManRow0([{ type: 0xfa, value: 0x01 }]);
    expect(Buffer.from(s.seq).toString('hex')).toContain('e20d8100e20e8100e20f8100e2108100');
    expect(s.lossy.some((l) => l.startsWith('effect FA'))).toBe(false);
  });
  it('ECxx: key-off xx ticks after the row starts (Solar_Man FM1, EC 02)', async () => {
    const s = await solarManRow0([{ type: 0xec, value: 0x02 }]);
    const ch0 = decode(s.seq, true).filter((e) => e.ch === 0);
    expect(ch0[0]).toMatchObject({ tick: 0, n: s.keyOns[0].note });
    expect(ch0[1]).toEqual({ ch: 0, tick: 2, n: -1 });
    expect(s.lossy.some((l) => l.startsWith('effect EC'))).toBe(false);
  });
  it('EDxx: the row plays xx ticks late (Solar_Man FM1, ED 02)', async () => {
    const base = await solarManRow0([]);
    const s = await solarManRow0([{ type: 0xed, value: 0x02 }]);
    const first = (k: { ch: number; tick: number }[]) => k.find((e) => e.ch === 0)!;
    expect(first(base.keyOns).tick).toBe(0);
    expect(first(s.keyOns).tick).toBe(2);
    expect(first(decode(s.seq)).tick).toBe(2);
    expect(s.lossy.some((l) => l.startsWith('effect ED'))).toBe(false);
  });
  it('180/150: virtual ticks 4 and 5 of a row share Furnace engine tick 4 (0,1,2,3,4,4), rows on engine tick 5r', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 11, 12].map((t) => furnaceTickOf(t, 5 / 6))).toEqual([0, 1, 2, 3, 4, 4, 5, 9, 10]);
  });
  it('EDxx/ECxx count Furnace engine ticks under virtual tempo: at 180/150 (1.2 sequence ticks per engine tick) ED 03 and EC 03 land on tick 4', async () => {
    const d = await solarManRow0([{ type: 0xed, value: 0x03 }], [180, 150]);
    expect(d.keyOns.find((e) => e.ch === 0)!.tick).toBe(4);
    const c = await solarManRow0([{ type: 0xec, value: 0x03 }], [180, 150]);
    expect(decode(c.seq, true).filter((e) => e.ch === 0)[1]).toEqual({ ch: 0, tick: 4, n: -1 });
  });
  it('portaEnvelope FM: 03 70 takes three steps of 182 Hz then holds the target, 03 20 three steps of 104 Hz (Furnace Fancy_Promenard FM4)', () => {
    const hz = (hex: string) => { // nodes of 4 bytes: signed 1/256 semitone, 0, length
      const b = Buffer.from(hex, 'hex'); const out: number[] = [];
      for (let i = 0; b[i] !== 0x7f; i += 4) out.push(b.readInt16BE(i) / 256);
      return out;
    };
    const a = hz(Buffer.from(portaEnvelope(79, 83, 0x70, true)).toString('hex')).map((st) => 1975.08 * 2 ** (st / 12));
    [1749, 1931, 1975, 1975].forEach((f, i) => expect(Math.abs(a[i] - f)).toBeLessThan(3));
    const b = hz(Buffer.from(portaEnvelope(86, 88, 0x20, true)).toString('hex')).map((st) => 2636.69 * 2 ** (st / 12));
    [2451, 2555, 2637, 2637].forEach((f, i) => expect(Math.abs(b[i] - f)).toBeLessThan(3));
  });
  it('highscorefollin: the dummy-channel 0f conductor keeps one tick per driver update (timer B at 60 Hz), no F9 7f/80 dither, per pass', async () => {
    // On VINT, measured in MAME: one F9 7f (59.92 Hz) left every FM channel 40 ms late at 31.6 s (701 cents at note edges from 19.5 s).
    const sd = (await convert('highscorefollin.fur')).seq.subarray(8);
    const w = (o: number) => (sd[o] << 8) | sd[o + 1];
    const bgm = (w(4) << 16) | w(6), n = sd[bgm + 3], last = bgm + 4 + (n - 1) * 4;
    expect(sd[last]).toBe(0x0f);
    let p = bgm + w(bgm) + w(last + 2), tempo = 0x7f, ticks = 0, frames = 0, worst = 0;
    const spans: number[] = [];
    for (let c = sd[p++]; c !== 0xff; c = sd[p++]) {
      if (c === 0xf9) tempo = sd[p++];
      else if (c < 0x80) for (let k = 0; k <= c; k++) { ticks++; frames += 128 / (tempo + 1); worst = Math.max(worst, Math.abs(frames - ticks)); }
      else if (c === 0xfa || c === 0xfb) { spans.push(frames - ticks); ticks = frames = 0; if (c === 0xfb) p++; }
      else throw new Error(`conductor command ${c.toString(16)}`);
    }
    expect(worst).toBeLessThan(0.5);
    spans.forEach((e) => expect(Math.abs(e)).toBeLessThan(0.01)); // intro and loop body each balanced: no drift across loop passes
  });
  it('newer_song_lol 180/150: the conductor runs Furnace ticks 1,1,1,1,2 per frame, every tick on its Furnace frame (driver updates at the 60 Hz engine rate; one F9 drifted 1.203125 ticks/frame)', async () => {
    const tempos = conductorTempos((await convert('newer_song_lol.fur')).seq, 1);
    // mdsdrv.68k: counter += tempo + 1 per frame, a tick per 128; the last tick of a frame sets the next frame's tempo.
    const n = Math.min(tempos.length, 40 * 72);
    // Every Furnace frame's ticks play on one driver frame (no split pair), within a frame of Furnace time.
    const at = new Map<number, number>();
    let c = 0, g = 0, t = 0, worst = 0, split = 0;
    while (t < n) {
      c += (t ? tempos[t - 1] : 0x7f) + 1; let k = c >> 7; c &= 127;
      for (; k > 0 && t < n; k--, t++) {
        const f = furnaceTickOf(t, 5 / 6);
        if ((at.get(f) ?? g) !== g) split++;
        at.set(f, g); worst = Math.max(worst, Math.abs(g - f));
      }
      g++;
    }
    expect(split).toBe(0);
    expect(worst).toBeLessThan(1.5);
  });
  it('newer_song_lol: loop passes 2 and 3 keep Furnace frame time (one 6399-tick body = 5332.5 Furnace frames)', async () => {
    const tempos = conductorTempos((await convert('newer_song_lol.fur')).seq, 3);
    const n = 3 + 3 * 6399;
    expect(tempos.length).toBeGreaterThanOrEqual(n);
    let c = 0, g = 0, t = 0, worst = 0;
    while (t < n) {
      c += (t ? tempos[t - 1] : 0x7f) + 1; let k = c >> 7; c &= 127;
      for (; k > 0 && t < n; k--, t++) worst = Math.max(worst, Math.abs(g - furnaceTickOf(t, 5 / 6)));
      g++;
    }
    expect(worst).toBeLessThan(1); // Phase 3a: a merge may move off its nominal point to a quiet frame, inside one driver update of Furnace time
  });
  it('Solar_Man: unhandled vibrato direction (E3 01/02) and 05xy flag lossy through the generic effect flag; E3 00, E1xy and E2xy do not', async () => {
    for (const [type, value, flag] of [[0xe3, 1, 'effect E3'], [0xe3, 2, 'effect E3'], [0x05, 0x01, 'effect 05']] as const) {
      expect((await solarManRow0([{ type, value }])).lossy.some((l) => l.startsWith(flag))).toBe(true);
    }
    for (const [type, value, flag] of [[0xe3, 0, 'effect E3'], [0xe1, 0x13, 'effect E1'], [0xe2, 0x13, 'effect E2']] as const) {
      expect((await solarManRow0([{ type, value }])).lossy.some((l) => l.startsWith(flag))).toBe(false);
    }
    // E1xy/E2xy become a slide toward note +-y, so the sequence differs from the bare note (Phase 2p, MAME 1:1 on FM2/FM3).
    expect((await solarManRow0([{ type: 0xe1, value: 0x13 }])).seq).not.toEqual((await solarManRow0([])).seq);
  });
  it('Solar_Man: E1xy after 01xx ends the 01xx and slides from the pitch 01xx reached (FM4 o3 r24-r25, Phase 2q)', async () => {
    // E1/E2 overwrite portaNote/portaSpeed, the 01xx fields (playback.cpp 0xe1), so 01 03 then E1 11 plays as 01 03 then 01 00 + E1 11.
    const run = async (r1: Array<{ type: number; value: number }>) => {
      const m = await parse('Solar_Man.fur');
      const rows = m.patterns.get(`0_0_${m.subsongs[0].orders[0][0]}`)!.rows;
      rows[0]!.effects = [...(rows[0]!.effects ?? []), { type: 0x01, value: 0x03 }];
      rows[1]!.effects = [...(rows[1]!.effects ?? []), ...r1];
      return furnaceToMds(m).seq;
    };
    const e1 = await run([{ type: 0xe1, value: 0x11 }]);
    expect(e1).toEqual(await run([{ type: 0x01, value: 0 }, { type: 0xe1, value: 0x11 }]));
    expect(e1).not.toEqual(await run([{ type: 0x01, value: 0 }]));
  });
  it('loop point sits at each track\'s first note of the loop chunk, so leading rests and 04xy replay with song-end state (newer_song_lol FM4 96.17 s, Phase 2r)', async () => {
    for (const name of ['newer_song_lol.fur']) { // Solar_Man is left out: its loop chunk has no note on FM4, PSG1 or PSG2, so FA sits at the chunk end (correct, Phase 2u)
      const sd = (await convert(name)).seq.subarray(8);
      const w = (o: number) => (sd[o] << 8) | sd[o + 1];
      const bgm = (w(4) << 16) | w(6), tbase = bgm + w(bgm);
      for (let i = 0; i < sd[bgm + 3]; i++) {
        if (sd[bgm + 4 + i * 4] === 0x0f) continue; // conductor
        let fa = false, first = '';
        const walk = (p: number): boolean => {
          for (;;) {
            const c = sd[p++];
            if (c < 0x80 || c === 0x81) { if (fa && !first) first = 'rest'; p += c === 0x81 ? 1 : 0; }
            else if (c >= 0x82 && c < 0xe0) { if (fa && !first) first = 'note'; p++; }
            else if (c === 0xfe) { if (!walk(tbase + ((w(tbase + sd[p++] * 2) << 16) >> 16))) return false; }
            else if (c === 0xfa) fa = true;
            else if (c === 0xfb || c === 0xff) return c === 0xff;
            else if (ARG1.has(c)) p++;
          }
        };
        walk(tbase + ((w(bgm + 6 + i * 4) << 16) >> 16));
        if (fa) expect(`${name} track ${i}: ${first || 'note'}`).toBe(`${name} track ${i}: note`);
      }
    }
  });
  it('Solar_Man: 0D with no value (order 12 row 31) jumps to row 0, not row -1, so order 13 keys on at tick 4000 (measured 1:1 in MAME)', async () => {
    const s = await convert('Solar_Man.fur');
    expect(s.keyOns.some((k) => k.tick === 4000)).toBe(true);
    expect(s.keyOns.some((k) => k.tick === 4005)).toBe(false);
  });
  it('highscorefollin: the FM6 drum kit map plays MDSDRV PCM (F0 header per sample, signed 8-bit blob at rate 8)', async () => {
    const s = await convert('highscorefollin.fur');
    expect(s.keyOns.some((k) => k.ch === 5)).toBe(true);
    // Kit map C-3 / C#-3 -> bassdrum_thud (5569 @ 22050 Hz) / JK_SNR_01 (6993 @ 26633 Hz), resampled to 17520 Hz, 32-byte aligned.
    expect(s.pcm.length).toBe(Math.ceil((4424 + 32) / 32) * 32 + 4600 + 32);
    expect([...s.seq].some((b, i) => b === 0xf0 && i > 0)).toBe(true);
    // MAME phase 1q: 160 of 160 Furnace 0x95 starts in 40 s get a z_pcm1_key_on request, median +8 ms, so PCM is not lossy.
    expect(s.lossy.some((l) => l.startsWith('FM6'))).toBe(false);
  });

  describe('FM6 DAC volume', () => {
    it('driver PCM step times the baked residual writes Furnace (data8 * dacVolTable[vol]) >> 7 within 1 LSB for every sample and volume', () => {
      expect(pcmDacAtt(127)).toBe(0);
      expect(pcmGain(pcmDacAtt(0))).toBe(0);
      expect([furnaceDacTable(127), furnaceDacTable(120), furnaceDacTable(124), furnaceDacTable(0)]).toEqual([128, 69, 98, 0]);
      for (let v = 1; v <= 127; v++) {
        const sc = pcmDacScale(v), g = Math.round(pcmGain(pcmDacAtt(v)) * 256);
        expect(sc).toBeLessThanOrEqual(1); // never clips
        for (let s = -128; s < 128; s++) {
          const baked = Math.max(-128, Math.min(127, Math.round(s * sc)));
          // mdsdrv.68k volume table: high byte of (byte - 128) * gain
          expect(Math.abs(((baked * g) >> 8) - ((s * furnaceDacTable(v)) >> 7))).toBeLessThanOrEqual(1);
        }
      }
      expect(Math.abs(20 * Math.log10(pcmGain(pcmDacAtt(120)) * pcmDacScale(120)) - 20 * Math.log10(furnaceDacGain(120)))).toBeLessThan(0.15);
    });
    it('Solar_Man: the vol 120 and vol 127 Bass Drum hits get separate PCM copies (F0 headers), each scaled for its volume', async () => {
      const m = await parse('Solar_Man.fur');
      const scaled = furnaceToMds(m).pcm.length;
      m.compatFlags.noOPN2Vol = true; // every hit at full volume: one copy per (sample, freq note)
      const flat = furnaceToMds(m).pcm.length;
      expect(scaled).toBeGreaterThan(flat); // Bass Drum 120/124/127 and Tom 124/127 each have their own copy
    });
    it('djtBMX (156 Hz, speed 6): the driver updates at 156 Hz (timer B), no halving to 78 Hz and no clamp', async () => {
      const r = await convert('djtBMX_zweitrigger_bluesky_badfmmix.fur');
      expect(r.lossy.some((l) => l.includes('outside the driver'))).toBe(false);
      expect(r.lossy.some((l) => l.startsWith('tick rate'))).toBe(false);
      expect(r.tickHz).toBe(156);
    });
  });
  // Kobito: 12xx 1021, 13xx 109, 15xx 7, 16xy 247 uses (thoughts/spot/2026-11-23-kobito-md-audit.md). The driver gets EE (base TL of a
  // register-order operator) and ED 30+4r (DT/MUL) for them; before, all four fell to the lossy catch-all with no bytes.
  it('Kobito: operator TL (12xx-15xx) and multiplier (16xy) reach the stream as EE / ED 3x', async () => {
    const r = await convert('Kobito_of_the_Shining_Needle.fur');
    let ee = 0, mul = 0;
    decode(r.seq, false, false, -1, (_ch, c, a) => { if (c === 0xee) ee++; else if (c === 0xed && (a & 0xf0) === 0x30) mul++; });
    console.log(`Kobito EE ${ee}, ED 3x ${mul}`);
    expect(r.lossy.filter((l) => /^effect 1[2-6]/.test(l))).toEqual([]);
    expect(ee).toBeGreaterThan(0);
    expect(mul).toBeGreaterThan(0);
  });
  // ChocolateFactory 58xx 375, SpareHalloween2 56xx-5Axx: operator decay rate (genesis.cpp DIV_CMD_FM_DR), before the lossy catch-all.
  it('ChocolateFactory: 56xx-5Axx decay rate reaches the stream as ED 6x, not a lossy effect', async () => {
    const r = await convert('ChocolateFactory.fur');
    let dr = 0;
    decode(r.seq, false, false, -1, (_ch, c, a) => { if (c === 0xed && (a & 0xf0) === 0x60) dr++; });
    expect(r.lossy.filter((l) => /^effect 5[6-9A]/.test(l))).toEqual([]);
    expect(dr).toBeGreaterThan(0);
  });
  // Plok_Beach F4xx 22 / F3xx 15: fine volume slide, volSpeed +-xx per tick (playback.cpp case 0xf3/0xf4).
  it('Plok_Beach: F3xx/F4xx fine volume slides add volume steps, not a lossy effect', async () => {
    const count = async (strip: boolean) => {
      const m = await parse('Plok_Beach.fur');
      if (strip) for (const p of m.patterns.values()) for (const row of p.rows) if (row?.effects) row.effects = row.effects.filter((e) => e.type !== 0xf3 && e.type !== 0xf4);
      const r = furnaceToMds(m);
      let vol = 0;
      decode(r.seq, false, false, -1, (_ch, c) => { if (c === 0xe2 || c === 0xee) vol++; });
      return { vol, lossy: r.lossy };
    };
    const on = await count(false);
    expect(on.lossy.filter((l) => /^effect F[34]/.test(l))).toEqual([]);
    expect(on.vol).toBeGreaterThan((await count(true)).vol);
  });
  // 00xy: playback.cpp steps arpStage note, +x, +y every arpSpeed Furnace ticks as LEGATO (first step on the note-on tick);
  // E0xx sets arpSpeed (arpSpeedGlobal: every channel). The converter writes each step as an E4 transpose.
  it('Solar_Man: 00xy arpeggio plays note, +x, +y per arpSpeed tick as E4 transposes; E0xx (global) sets the speed', async () => {
    const run = async (fx: Array<{ type: number; value: number }>, e0On1 = 0) => {
      const m = await parse('Solar_Man.fur');
      m.subsongs[0].arpLen = 1; m.compatFlags.arpSpeedGlobal = true;
      const o = m.subsongs[0].orders;
      const cell = m.patterns.get(`0_0_${o[0][0]}`)!.rows[0]!;
      cell.effects = [...(cell.effects ?? []), ...fx];
      if (e0On1) { const p = m.patterns.get(`0_1_${o[1][0]}`)!; p.rows[0] = { ...(p.rows[0] ?? { note: 0, instrument: -1, volume: -1 }), effects: [...(p.rows[0]?.effects ?? []), { type: 0xe0, value: e0On1 }] } as typeof p.rows[0]; }
      const r = furnaceToMds(m);
      const e4: Array<[number, number]> = [];
      decode(r.seq, false, false, 0, (_ch, c, a, _b, tick) => { if (c === 0xe4 && tick > 0 && tick < 5) e4.push([tick, (a << 24) >> 24]); });
      return { e4, lossy: r.lossy };
    };
    const a = await run([{ type: 0x00, value: 0x47 }]);
    expect(a.lossy.filter((l) => /^effect (00|E0)/.test(l))).toEqual([]);
    expect(a.e4).toEqual([[1, 4], [2, 7], [3, 0], [4, 4]]);
    expect((await run([{ type: 0x00, value: 0x47 }, { type: 0xe0, value: 2 }])).e4).toEqual([[2, 4], [4, 7]]);
    expect((await run([{ type: 0x00, value: 0x47 }], 2)).e4).toEqual([[2, 4], [4, 7]]);
  });
  // 07xy: playback.cpp per tick (no volume slide) pos += x mod 128, chip volume = max(0, volume - tremTable[pos] * y) >> 8.
  it('Solar_Man: 07xy tremolo writes volume - tremTable[pos] * depth per tick as E2', async () => {
    const m = await parse('Solar_Man.fur');
    const o = m.subsongs[0].orders;
    const cell = m.patterns.get(`0_0_${o[0][0]}`)!.rows[0]!;
    cell.volume = 0x60;
    cell.effects = [...(cell.effects ?? []), { type: 0x07, value: 0x8f }];
    const r = furnaceToMds(m);
    expect(r.lossy.filter((l) => /^effect 07/.test(l))).toEqual([]);
    const e2: Array<[number, number]> = [];
    decode(r.seq, false, false, 0, (ch, c, a, _b, tick) => { if (ch === 0 && c === 0xe2 && tick > 0 && tick < 4) e2.push([tick, 127 - a]); });
    const trem = (i: number) => Math.trunc(255 * 0.5 * (1 - Math.cos((i / 128) * 2 * Math.PI)));
    expect(e2).toEqual([1, 2, 3].map((t) => [t, Math.max(0, (0x60 << 8) - trem(8 * (t + 1)) * 15) >> 8]));
  });
  it('Solar_Man: a PSG3 period-0 noise note plays period 0x400 like the Sega PSG, not clamped to period 1', async () => {
    // sn76496.cpp segapsg: a zero period register counts 0x400. Key 9 (period 1017) is the nearest key the driver can write.
    const r = furnaceToMds(await parse('Solar_Man.fur'));
    expect(r.lossy.filter((l) => /PSG3 period 0/.test(l))).toEqual([]);
  });

  it('00xy on a one-shot arp macro: the note\'s own table carries macro + 00xy per tick, E4 carries 00xy once the macro ends (Solar_Man ins 21)', async () => {
    // genesis.cpp: a running arp macro sets baseFreq = chan.note + arp.val each tick, and 00xy's LEGATO sets chan.note = note + offset,
    // so they add; once the one-shot macro ends only the LEGATO offset is left. `16 tt` replaces t_trs, so E4 waits for the table end.
    const m = await parse('Solar_Man.fur');
    m.subsongs[0].arpLen = 1; m.compatFlags.arpSpeedGlobal = true;
    const cell = m.patterns.get(`0_0_${m.subsongs[0].orders[0][0]}`)!.rows[0]!;
    cell.instrument = 21; // arp 12,0 one-shot, speed 1
    cell.effects = [...(cell.effects ?? []), { type: 0x00, value: 0x47 }];
    const r = furnaceToMds(m);
    expect(r.lossy.filter((l) => l.startsWith('00xy on an instrument arp macro'))).toEqual([]);
    expect(Buffer.from(r.seq).toString('hex')).toContain('160c8100160481'); // 12 + 0, 0 + 4
    const e4: Array<[number, number]> = [];
    decode(r.seq, false, false, 0, (_ch, c, a, _b, tick) => { if (c === 0xe4 && tick > 0 && tick < 5) e4.push([tick, (a << 24) >> 24]); });
    expect(e4).toEqual([[2, 7], [3, 0], [4, 4]]);
    // SpareHalloween2 FM o70: 00 7c over 40 rows on Organe!? (arp -1,0) is the same case.
    expect((await convert('SpareHalloween2.fur')).lossy.filter((l) => l.startsWith('00xy on an instrument arp macro'))).toEqual([]);
  });
  it('FM note outside C-0..A-7 under a relative arp macro gets its own table with the key offset (Shovel_Knight_Title)', async () => {
    const r = await convert('Shovel_Knight_Title.fur');
    expect(r.lossy.filter((l) => /outside C-0/.test(l))).toEqual([]);
  });

  it('a keyed FM note outside C-0..A-7 after an arp table rides its key offset on E4, not lossy (Electric Keet, golden_shit)', async () => {
    for (const f of ['Electric Keet - Imperfectionist.fur', 'golden_shit.fur']) {
      const r = await convert(f);
      expect(r.lossy.filter((l) => /outside C-0|macro delay/.test(l))).toEqual([]);
    }
  });

  it('Solar_Man: 0Cxx retrigger re-keys the row note every xx ticks, not a lossy effect', async () => {
    const notes = async (rt: boolean) => {
      const m = await parse('Solar_Man.fur');
      const o = m.subsongs[0].orders;
      const cell = m.patterns.get(`0_0_${o[0][0]}`)!.rows[0]!;
      if (rt) cell.effects = [...(cell.effects ?? []), { type: 0x0c, value: 2 }];
      const r = furnaceToMds(m);
      return { lossy: r.lossy, keyOns: r.keyOns, ch0: decode(r.seq).filter((k) => k.ch === 0) };
    };
    const off = await notes(false), on = await notes(true);
    expect(on.lossy.filter((l) => /0C/.test(l))).toEqual([]);
    const t0 = off.ch0[0].tick, next = off.ch0[1].tick;
    const extra = on.ch0.filter((k) => k.tick > t0 && k.tick < next);
    expect(extra.length).toBeGreaterThan(0);
    expect(extra.map((k) => k.tick)).toEqual(extra.map((_, j) => t0 + 2 * (j + 1)));
    expect(new Set(extra.map((k) => k.n))).toEqual(new Set([off.ch0[0].n]));
    expect(on.keyOns.filter((k) => k.ch === 0 && k.tick > t0 && k.tick < next).map((k) => k.tick)).toEqual(extra.map((k) => k.tick));
  });
  // playback.cpp E8xy/E9xy: x ticks into the row the note moves y semitones (DIV_CMD_LEGATO), no key-on and no macro restart.
  it('Solar_Man: E8xy moves the held note by E4 x ticks in, with no new key-on (E9xy down)', async () => {
    const run = async (fx?: number) => {
      const m = await parse('Solar_Man.fur');
      const cell = m.patterns.get(`0_0_${m.subsongs[0].orders[0][0]}`)!.rows[0]!;
      if (fx) cell.effects = [...(cell.effects ?? []), { type: fx >> 8, value: fx & 0xff }];
      const r = furnaceToMds(m), e4: { tick: number; v: number }[] = [];
      const ch0 = decode(r.seq, false, false, 0, (_ch, c, v, _b, tick) => { if (c === 0xe4) e4.push({ tick, v: (v << 24) >> 24 }); });
      return { lossy: r.lossy, keyOns: r.keyOns.filter((k) => k.ch === 0), ch0, e4 };
    };
    const off = await run(), t0 = off.ch0[0].tick, next = off.ch0[1].tick;
    const base = [...off.e4].reverse().find((e) => e.tick <= t0)?.v ?? 0;
    for (const [fx, d] of [[0xe832, 2], [0xe931, -1]]) {
      const on = await run(fx);
      expect(on.lossy.filter((l) => /E8|E9/.test(l))).toEqual([]);
      expect(on.keyOns).toEqual(off.keyOns);
      expect(on.ch0.map(key)).toEqual(off.ch0.map(key));
      expect(on.e4.filter((e) => e.tick > t0 && e.tick < next)[0]).toEqual({ tick: t0 + 3, v: base + d });
    }
  });
  it('macroStep: step 0 on the note-on tick, step 1 after delay+1 ticks, then one per speed; a non-looping macro holds its last value', () => {
    const mc = { code: 0, length: 3, loop: -1, release: -1, delay: 16, speed: 2, type: 0, data: [127, 100, 80] } as unknown as Parameters<typeof macroStep>[0];
    expect([0, 16, 17, 18, 19, 40].map((f) => macroStep(mc, f).v)).toEqual([127, 127, 100, 100, 80, 80]);
    expect(macroStep(mc, 19).on).toBe(false);
    expect(macroStep({ ...mc, loop: 1 }, 21)).toEqual({ k: 3, v: 100, on: true });
  });
  // Kobito: FM volume macros with a 16-22 tick delay (instruments 26-30) and the hat noise duty macro (instruments 0-3)
  // (thoughts/spot/2026-11-23-kobito-md-audit.md). Counted against the same song with those macros stripped.
  it('Kobito: the FM volume macro adds E2 steps and the noise duty macro adds EA noise-mode switches', async () => {
    const count = async (strip: boolean) => {
      const m = await parse('Kobito_of_the_Shining_Needle.fur');
      if (strip) for (const ins of m.instruments) ins.macros = ins.macros.filter((x) => x.code !== 0 && x.code !== 2);
      const r = furnaceToMds(m);
      let e2 = 0, ea = 0;
      decode(r.seq, false, false, -1, (_ch, c, a) => { if (c === 0xe2) e2++; else if (c === 0xea && (a === 0xe3 || a === 0xe7)) ea++; });
      return { e2, ea, lossy: r.lossy };
    };
    const on = await count(false), off = await count(true);
    console.log(`Kobito E2 ${off.e2} -> ${on.e2}, EA noise ${off.ea} -> ${on.ea}`);
    expect(on.e2).toBeGreaterThan(off.e2);
    expect(on.ea).toBeGreaterThan(off.ea);
    expect(on.lossy.filter((l) => /volume macro|macro delay/.test(l))).toEqual([]);
  });
  // RaveOfDoom: 48 EAxx (legato) uses. A legato note is a slur (E0): no key-on, no macro restart (playback.cpp DIV_CMD_LEGATO).
  it('RaveOfDoom: EAxx legato notes become E0 slurs, not a lossy effect', async () => {
    const slurs = async (strip: boolean) => {
      const m = await parse('RaveOfDoom.fur');
      if (strip) for (const p of m.patterns.values()) for (const c of p.rows) if (c?.effects) c.effects = c.effects.filter((e) => e.type !== 0xea);
      const r = furnaceToMds(m);
      return { s: decode(r.seq, false, true).filter((k) => k.s).length, lossy: r.lossy };
    };
    const on = await slurs(false), off = await slurs(true);
    console.log(`RaveOfDoom slurs ${off.s} -> ${on.s}`);
    expect(on.lossy.filter((l) => /^effect EA/.test(l))).toEqual([]);
    expect(on.s).toBeGreaterThan(off.s);
  });
  it('01xx/02xx slide past the driver key range: down to key 0 (below 16 Hz, inaudible) is not lossy, an FM slide up runs to B-9 like Furnace', async () => {
    const down = await convert('golden_shit.fur'); // FM1 kick 02 c0 runs below key 0
    expect(down.lossy.filter((l) => l.includes('driver key range') || l.includes('driver top key'))).toEqual([]);
    // Kobito/notime/mm5_boss FM slides held at A-7 (1307/1243/3 events, md-rom-check 2026-12-09); mds_get_fm_pitch plays keys to B-9.
    for (const f of ['Kobito_of_the_Shining_Needle.fur', 'notime.fur', 'mm5_boss.fur']) {
      const up = await convert(f);
      expect(up.lossy.filter((l) => l.startsWith('01xx/02xx past the driver top key') || l.startsWith('01xx/02xx offset beyond'))).toEqual([]);
    }
  });
});

describe('FM phase-reset macro', () => {
  it('Plok_Beach organ1 (phase-reset macro 1,0,0,0,0,0 on FM1) re-keys mid-note with F4 + tie, and is not lossy', async () => {
    const s = await convert('Plok_Beach.fur');
    expect(s.lossy.some((l) => l.startsWith('FM phase-reset macro'))).toBe(false);
    // F4 (DEViLBOX MDSDRV re-key) then 81 nn: the note goes on as a tie, so arp table and pitch envelope keep their position.
    let rekeys = 0;
    for (let i = 0; i + 1 < s.seq.length; i++) if (s.seq[i] === 0xf4 && s.seq[i + 1] === 0x81) rekeys++;
    expect(rekeys).toBeGreaterThan(10);
  });
  it('Solar_Man has no phase-reset macro and gets no such lossy line', async () => {
    const s = await convert('Solar_Man.fur');
    expect(s.lossy.some((l) => l.startsWith('FM phase-reset macro'))).toBe(false);
  });
});

// tools/md-phase0/events.py feeds md-rom-check's key-on score. MDSDRV keys ext-ch3 operators one track at a time
// (op1 off/on, then op2 off/on); Furnace keys them in one write. Both are the same two slot restarts on the chip.
describe('events.py FM key-on starts', () => {
  const decode = (tap: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'mdev-'));
    try {
      writeFileSync(join(dir, 'k.tap'), tap);
      return execFileSync('python3', ['-I', join(ROOT, 'tools/md-phase0/events.py'), join(dir, 'k.tap')], { encoding: 'utf8' }).trim().split('\n');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };
  const w = (t: number, ...vals: number[]) => vals.map((v) => `${t} m a04000 28\n${t} m a04001 ${v.toString(16)}\n`).join('');

  it('counts FM3 per risen slot and skips re-sent on slots, so Furnace and MDSDRV write orders match', () => {
    // Ops 1+2 on at 0; at 0.1 Furnace retriggers 1+2 in one write pair, MDSDRV per operator; at 0.2 MDSDRV re-sends 3 (no edge).
    const head = w(0, 0x12, 0x32);
    const furnace = decode(head + w(0.1, 0xc2, 0xf2) + w(0.2));
    const mdsdrv = decode(head + w(0.1, 0x32, 0x72, 0x72, 0xf2, 0xe2, 0xf2, 0xd2, 0xf2) + w(0.2, 0xf2));
    const keyOns = (ev: string[]) => ev.filter((l) => l.includes('KEYON')).sort();
    expect(keyOns(furnace)).toEqual(['0.0 FM3 KEYON 1', '0.0 FM3 KEYON 2', '0.1 FM3 KEYON 1', '0.1 FM3 KEYON 2', '0.1 FM3 KEYON 4', '0.1 FM3 KEYON 8']);
    expect(keyOns(mdsdrv)).toEqual(keyOns(furnace));
  });
});

describe('01xx/02xx slides that outlive their note (measured against Furnace in MAME, 2026-12-02)', () => {
  it('Puyopuyo FM6: a linear 02xx held at driver key 0 keeps running, and each end key gets its own envelope', async () => {
    // 02 20 on the 21 Hz kick reaches driver key 0, not Furnace's note 0, so Furnace keeps sliding the later notes: dropping the slide there
    // played 98 of 168 notes a semitone sharp. The envelope holds at the note's end key, so the kick cannot reuse the envelope of the 73 Hz
    // note before it: that ran past key 0 and the driver wrapped to 25.7, 32.2 Hz on 106 kicks.
    const n = decode((await convert('Puyopuyo~n_DopplegangerArle-TsuuStyle.fur')).seq, false, true, 5).filter((k) => k.peg !== 0);
    const pegs = (key: number) => [...new Set(n.filter((k) => k.n === key).map((k) => k.peg))];
    expect(n.filter((k) => k.n === 5).length).toBe(101);
    expect([pegs(5).length, pegs(27).length, pegs(48).length]).toEqual([1, 1, 1]);
    expect(new Set([...pegs(5), ...pegs(27), ...pegs(48)]).size).toBe(3);
  });
  it('Fancy_Promenard FM1: a non-linear 02xx slides every note until 0200 (18.7 s: 02 2F keys on at 659.99, then 621.78 Hz)', async () => {
    // Furnace keeps portaSpeed across notes, and the key-on tick already holds one step. Each note slides from its own pitch, so each has
    // its own envelope; the note after 0200 is back on the instrument envelope.
    const n = decode((await convert('Fancy_Promenard.fur')).seq, false, true, 0), i = n.findIndex((k) => k.tick === 1085);
    expect(n.slice(i, i + 4).map((k) => k.n)).toEqual([65, 62, 60, 8]);
    const [a, b, c, d] = n.slice(i, i + 4).map((k) => k.peg);
    expect(new Set([a, b, c, d]).size).toBe(4);
    expect(d).toBe(n[0].peg);
  });

  it('Fancy_Promenard: non-linear FM 04xy adds the offset to the fnum, so the cents follow the key; 19xx sets the attack rate in the voice', async () => {
    // Key 69 (880 Hz) is fnum 1083: +8 fnum = round(1536 * log2(1091 / 1083)) = 16/128 semitone. Key 72 is fnum 644 one block up: 27.
    expect(fmVibMap(69)(8)).toBe(16);
    expect(fmVibMap(72)(8)).toBe(27);
    expect(fmVibMap(69)(0)).toBe(0);
    expect(vibratoEnvelope(0, 6, 3, 15, 1, [], fmVibMap(72))).not.toEqual(vibratoEnvelope(0, 6, 3));
    const s = await convert('Fancy_Promenard.fur');
    expect(s.lossy.some((l) => l.startsWith('effect 04') || l.startsWith('effect 19'))).toBe(false);
  });
});

describe('a note held across an order boundary', () => {
  it('Fancy_Promenard FM2: the note held into order 2 (3.86 s) is not cut by a chunk-head E1; an order that starts with a note still restates the voice', async () => {
    // E1 keys the FM channel off and mutes it (PSG: restarts the envelope), Furnace writes nothing there: the ROM note ended 4 notes early.
    const e1: number[] = [];
    decode((await convert('Fancy_Promenard.fur')).seq, false, false, 1, (_ch, c, _a, _b, tick) => { if (c === 0xe1) e1.push(tick); });
    expect(e1).not.toContain(224); // order 2 row 0 is empty under a sounding note (112 ticks per order)
    expect(e1).toContain(0);
    expect(e1).toContain(112); // order 1 row 0 is a note
  });
});

describe('FM channel instrument without FM data', () => {
  it('plays the patch Furnace gives every instrument (DivInstrumentFM defaults, genesis.cpp commitState), not a silent voice', async () => {
    // Register order +0,+4,+8,+C: DT/MUL, RS/AR, AM/DR, D2R, SL/RR, SSG-EG, TL, then FB/ALG (fb 4, alg 0).
    const voice = [0x25, 0x21, 0x71, 0x71, 31, 31, 31, 31, 8, 4, 10, 9, 0, 0, 0, 0, 0xf3, 0xb1, 0xf4, 0xf9, 0, 0, 0, 0, 42, 48, 18, 2, 0x20];
    for (const name of ['All Good Times.fur', 'Plok_Beach.fur']) {
      const s = await convert(name);
      expect(s.lossy.some((l) => l.includes('without FM data'))).toBe(false);
      expect(Buffer.from(s.seq).toString('hex')).toContain(Buffer.from(voice).toString('hex'));
    }
  });
});

describe('fixed arpeggio macro', () => {
  it('a fixed step writes the transpose from the note byte to the fixed note, a relative step stays relative', () => {
    // Furnace fixed step: bit 30 set on a positive value (F52), relative steps are plain (3, -2).
    const am = { code: 0, type: 0, mode: 0, length: 3, data: [0x40000000 | 52, 3, -2], speed: 1, delay: 0, loop: -1, release: -1 } as unknown as Parameters<typeof arpTable>[0];
    const lossy = new Lossy();
    expect(arpTable(am, lossy)).toBeUndefined();
    expect(lossy.list()).toContain('fixed arpeggio macro: 1');
    expect(arpTable(am, new Lossy(), undefined, 1, (f) => f - 40)).toEqual([0x16, 12, 0x81, 0, 0x16, 3, 0x81, 0, 0x16, 0xfe, 0x81, 0, 0x80, 0]);
  });
  it('songs with fixed arp drums on FM and PSG export them, no lossy entry', async () => {
    for (const name of ['shiningcrystal_cave.fur', 'Plok_Beach.fur', 'darkstar.fur']) {
      const s = await convert(name);
      expect(s.lossy.filter((l) => l.includes('fixed arp'))).toEqual([]);
    }
  });
});

describe('PSG 04xy without linear pitch', () => {
  it('the vibrato offset is period units (Furnace calcFreq: base - pitch): the driver writes period - o on every key, and the_serenity_of_lonliness PSG2 04 41 is no longer dropped', async () => {
    const per = (k: number) => Math.round(3579545 / (27.5 * 2 ** ((k + 3) / 12)) / 64);
    let miss = 0, n = 0;
    for (let k = 21; k <= 56; k++) for (const depth of [1, 4]) { // period above 64, so period - o stays a real period (o up to 31)
      const raw = vibOffsets(4, depth), offs = raw.map(psgVibMap(k)), fix = psgFix(k, offs);
      raw.forEach((o, i) => { n++; if (mdsPsgPitch(k * 256 + fix + 2 * offs[i]) !== per(k) - o) miss++; });
    }
    expect([miss, n]).toEqual([0, 0 + n]);
    expect(psgVibMap(45)(0)).toBe(0);
    const s = await convert('the_serenity_of_lonliness.fur');
    expect(s.lossy.some((l) => l.startsWith('effect 04'))).toBe(false);
  });
});

describe('FM6 sample loop', () => {
  it('MegadriveOverdrive: a looped FM6 sample keeps looping for the note (MDSDRV has no PCM loop, the copy is unrolled), not played once', async () => {
    const m = await parse('MegadriveOverdrive.fur');
    const s = furnaceToMds(m);
    expect(s.lossy.some((l) => l.startsWith('FM6 sample loop'))).toBe(false);
    // Sample 0 (27905 frames, loop 21905-25905): each copy runs as long as its longest note (note off stops the DAC, genesis.cpp
    // dacSample = -1), so the notes here, all shorter than one pass, take less PCM than one pass per copy did.
    for (const sm of m.samples) { sm.loop = false; }
    expect(s.pcm.length).toBeLessThan(furnaceToMds(m).pcm.length);
  });
  it('Equinox Intro: unrolled loops past the 4 MB ROM fall back to one pass for the longest notes and say so', async () => {
    const s = await convert('Equinox Intro.fur');
    expect(s.pcm.length).toBeLessThanOrEqual(0x400000 - 0x18000);
    expect(s.lossy.some((l) => l.startsWith('FM6 sample loop unrolled past the 4 MB ROM'))).toBe(true);
  });
});

describe('ECxx past the row', () => {
  it('ChocolateFactory: an ECxx longer than its row still keys the note off under lax delay policy, as Furnace\'s cut timer runs on', async () => {
    const m = await parse('ChocolateFactory.fur');
    expect(m.compatFlags.delayBehavior).toBe(2);
    const s = furnaceToMds(m);
    expect(s.lossy.some((l) => l.startsWith('ECxx'))).toBe(false);
    // Strict policy drops those cuts (playback.cpp 0xec: effectVal < nextSpeed), so the sequence must differ.
    m.compatFlags.delayBehavior = 0;
    expect(Buffer.from(furnaceToMds(m).seq).equals(Buffer.from(s.seq))).toBe(false);
  });
  it('Puyopuyo: strict delay policy drops an ECxx past the row like Furnace, not lossy', async () => {
    const s = await convert('Puyopuyo~n_DopplegangerArle-TsuuStyle.fur');
    expect(s.lossy.some((l) => l.startsWith('ECxx'))).toBe(false);
  });
});
