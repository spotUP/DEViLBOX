// @vitest-environment happy-dom
/**
 * Expansion chips of the FamiStudio NES cartridge against Furnace's own chip code. Furnace's VGM export has no VRC6, MMC5 or
 * N163, so tools/nes-famistudio-check.ts cannot compare them. Here the reference is the register stream of the Furnace dispatch
 * WASM playing the same .fur, the other side is the cartridge's bus log in Mesen2; both are reduced to what each channel sounds
 * like per console frame. Skipped where Mesen2 is not installed. NES_LOCKSTEP_FULL=<json file>: every song, whole length, report only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { parseFurnaceSong } from '@/lib/import/formats/FurnaceSongParser';
import { readSong, repoRoot } from '@/lib/import/__tests__/furnaceFileOpsWasmHarness';
import { setupDispatchCapture, captureBatches } from './dispatchCaptureHarness';
import { APU_RANGES, MESEN, mesen } from './nesMesenHarness';
import { batchesToNesEvents } from '../nes/nesCapture';
import { buildFamistudioRom, famistudioPlayerName, furnaceToFamistudio, n163ChannelsOf, type FamistudioMeta } from '../nes/famistudioSong';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@utils/audio-context', () => ({
  getDevilboxAudioContext: () => { throw new Error('no audio context under test'); },
  getNativeAudioNode: () => null,
}));

type Chip = 'vrc6' | 'mmc5' | 'n163' | 'vrc7';
type Tick = Array<[number, number]>;
/** One sounding channel in one frame; `pitch` in chip units (N163: frequency per channel slot and wave length). */
type Voice = { pitch: number; vol: number; tone: string } | null;

const RANGES: Record<Chip, Array<[number, number]>> = {
  vrc6: [[0x9000, 0x9002], [0xa000, 0xa002], [0xb000, 0xb002]], mmc5: [[0x5000, 0x5007], [0x5015, 0x5015]], n163: [[0x4800, 0x4800], [0xf800, 0xf800]], vrc7: [[0x9010, 0x9010], [0x9030, 0x9030]],
};

/** Bus writes to chip register numbers, as the dispatch reports them (N163 RAM address, VRC7 register). */
function toRegisters(chip: Chip, ticks: Tick[]): Tick[] {
  let at = 0, inc = false;
  return ticks.map((tick) => tick.flatMap(([a, v]): Tick => {
    if (chip === 'n163') { if (a === 0xf800) { at = v & 0x7f; inc = v >= 0x80; return []; } if (a !== 0x4800) return []; const w: Tick = [[at, v]]; if (inc) at = (at + 1) & 0x7f; return w; }
    if (chip === 'vrc7') { if (a === 0x9010) { at = v; return []; } return a === 0x9030 ? [[at, v]] : []; }
    return a > 0x4017 ? [[a, v]] : [];
  }));
}

/** Furnace logs N163 writes without their bit mask: wave RAM goes in as low nibble, then high nibble of the same byte, and the
 *  volume register keeps its high bits. The channel count is written at reset, before the capture starts. */
function mergeN163(ticks: Tick[], channels: number): Tick[] {
  const ram = new Uint8Array(128), waveEnd = 0x78 - 8 * (channels - 1);
  ram[0x7f] = (channels - 1) << 4;
  return ticks.map((tick, t) => {
    let prev = -1;
    const out: Tick = t ? [] : [[0x7f, ram[0x7f]]];
    for (const [a, v] of tick) {
      if (a < waveEnd) ram[a] = v > 15 || prev === a ? (ram[a] & 15) | (v & 0xf0) : (ram[a] & 0xf0) | v;
      else ram[a] = (a & 7) === 7 ? (ram[a] & 0xf0) | (v & 15) : v;
      prev = prev === a ? -1 : a;
      out.push([a, ram[a]]);
    }
    return out;
  });
}

function voices(chip: Chip, ticks: Tick[], channels: number): Voice[][] {
  const r = new Map<number, number>(chip === 'mmc5' ? [[0x5015, 3]] : []);
  const g = (a: number): number => r.get(a) ?? 0;
  return ticks.map((tick) => {
    // $F000 = 0 is only logged by the VRC6 chip reset (vrc6.cpp reset()), which silences the core without logging its channel registers.
    for (const [a, v] of tick) { if (chip === 'vrc6' && a === 0xf000) r.clear(); r.set(a, v); }
    return Array.from({ length: channels }, (_, c): Voice => {
      if (chip === 'vrc6') {
        const b = 0x9000 + c * 0x1000, hi = g(b + 2), vol = g(b) & (c === 2 ? 0x3f : 15);
        return hi & 0x80 && vol ? { pitch: g(b + 1) | ((hi & 15) << 8), vol, tone: c === 2 ? 'saw' : String(g(b) >> 4) } : null;
      }
      if (chip === 'mmc5') {
        const b = 0x5000 + c * 4, vol = g(b) & 15;
        return (g(0x5015) >> c) & 1 && vol ? { pitch: g(b + 2) | ((g(b + 3) & 7) << 8), vol, tone: String(g(b) >> 6) } : null;
      }
      if (chip === 'n163') {
        const b = 0x78 - 8 * c, slots = ((g(0x7f) >> 4) & 7) + 1, vol = g(b + 7) & 15, len = 256 - (g(b + 4) & 0xfc);
        const freq = g(b) | (g(b + 2) << 8) | ((g(b + 4) & 3) << 16);
        if (c >= slots || !vol || !freq) return null;
        const wave = Array.from({ length: Math.min(len, 256) }, (_, i) => { const n = (g(b + 6) + i) & 255; return ((g(n >> 1) >> ((n & 1) * 4)) & 15).toString(16); }).join('');
        return { pitch: freq / slots / len, vol, tone: wave };
      }
      const hi = g(0x20 + c), patch = g(0x30 + c) >> 4;
      return hi & 0x10 ? { pitch: (g(0x10 + c) | ((hi & 1) << 8)) * 2 ** ((hi >> 1) & 7), vol: 15 - (g(0x30 + c) & 15), tone: patch ? String(patch) : `custom ${[0, 1, 2, 3, 4, 5, 6, 7].map(g).join(',')}` } : null;
    });
  });
}

/** Frames of `got` that sound like none of the song ticks within one tick of their time (`ratio` ticks per frame), taken in order. Off 60 Hz
 *  a frame may hold the tick before or after its own; the frame comparison calls that a difference, this one does not. */
function framesOffTick(ticks: Voice[], got: Voice[], ratio: number): number[] {
  const key = (v: Voice | undefined): string => (v ? `${v.pitch} ${v.vol} ${v.tone}` : '');
  const off: number[] = [];
  let reach: number[] | null = null;
  got.forEach((v, t) => {
    const near = [-1, 0, 1, 2].map((d) => Math.floor(t * ratio) + d).filter((k) => k >= 0 && Math.abs(k - t * ratio) <= 1 && k < ticks.length);
    const prev: number[] | null = reach, next = near.filter((k) => key(ticks[k]) === key(v) && (!prev || prev.some((p) => k >= p && k <= p + 2)));
    if (!next.length) off.push(t);
    reach = next.length ? next : null;
  });
  return off;
}

interface Result { chip: Chip; frames: number; lag: number; channels: Array<{ sounding: number; onOff: number; pitch: number; /** pitch differs from the console frame and both its neighbours */ wrong: number; cents: number; vol: number; tone: number; first?: string; /** frames whose sound is no song tick next to them, in order */ offTick: number; firstOffTick?: string }>; lossy: string[]; want: Voice[][]; got: Voice[][]; wantTicks: Voice[][] }

/** The same change on both sides: play orders `from`..`to` only, and add effects to channel `ch` (row in its pattern -> effect type, value). */
interface Edit { orders: [number, number]; ch: number; fx: (rows: Array<{ note: number; instrument: number }>, r: number) => [number, number] | null }

async function compare(rel: string, chip: Chip, seconds: number, edit?: Edit): Promise<Result> {
  const bytes = readSong(rel);
  const m = await parseFurnaceSong(bytes.slice(0));
  let editNative: ((song: TrackerSong) => void) | undefined;
  if (edit) {
    const s = m.subsongs[0], added: Array<[number, number, number, number]> = [];
    s.orders = s.orders.map((o) => o.slice(...edit.orders));
    s.ordersLen = edit.orders[1] - edit.orders[0];
    for (const pat of new Set(s.orders[edit.ch])) {
      const p = m.patterns.get(`0_${edit.ch}_${pat}`)!;
      p.rows.forEach((row, r) => { const e = edit.fx(p.rows, r); if (e) { row.effects = [{ type: e[0], value: e[1] }]; added.push([pat, r, ...e]); } });
    }
    expect(added.length).toBeGreaterThan(0);
    editNative = (song) => {
      const n = song.furnaceNative!.subsongs[0];
      n.orders = n.orders.map((o) => o.slice(...edit.orders));
      n.ordersLen = s.ordersLen;
      for (const [pat, r, cmd, val] of added) n.channels[edit.ch].patterns.get(pat)!.rows[r].effects = [{ cmd, val }];
    };
  }
  const dir = path.join(repoRoot, 'public/nes/famistudio');
  const metaOf = (n: string): FamistudioMeta => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'));
  const song = furnaceToFamistudio(m, 0, metaOf('player').dpcmCap);
  expect(song.chip).toBe(chip);
  const name = famistudioPlayerName(song), meta = metaOf(name);
  const rom = buildFamistudioRom(new Uint8Array(fs.readFileSync(path.join(dir, `${name}.nes`))), meta, song, {});
  const hz = song.pal ? 50.0070 : 60.0988, frames = Math.floor(seconds * hz);
  // One second more than compared: `frames` counts 60.0988 Hz console frames, the capture 60 Hz ticks. Without it the reference
  // stops about 3 frames early on 64 s and holds its last registers (carve_your_own_path channel 6 frames 3843-3845).
  const { batches } = await captureBatches(rel, seconds + 1, editNative);
  // The dispatch ticks at the song's rate; a console frame shows the state after the ticks that fall in it.
  const perFrame = 44100 / (song.pal ? 50 : 60);
  // Frames count from the first tick, which the capture stamps one audio block in (128 samples, 0.17 frame). A tick halfway between
  // two frames belongs to the earlier one, as in tickAtFrame and the player. Both matter off 60 Hz only: at 56 Hz (Famitune1) the
  // block offset put ticks 5, 6 and 7 of every 14 a frame late, where an arpeggio step reads an octave off.
  const ref: Tick[] = Array.from({ length: frames }, () => []);
  const events = batchesToNesEvents(batches), t0 = events[0]?.sample ?? 0;
  for (const e of events) if (e.kind !== 'control' && e.chip === chip) ref[Math.ceil((e.sample - t0) / perFrame - 0.52)]?.push([e.addr, e.value]);
  const songHz = m.subsongs[0].hz;
  const tickRef: Tick[] = Array.from({ length: Math.ceil((frames + 60) * songHz / (song.pal ? 50 : 60)) }, () => []);
  for (const e of events) if (e.kind !== 'control' && e.chip === chip) tickRef[Math.round((e.sample - t0) * songHz / 44100)]?.push([e.addr, e.value]);
  const nmi = rom[meta.prgOffset + 0x7ffa] | (rom[meta.prgOffset + 0x7ffb] << 8);
  const bus = mesen(rom, frames + 60, Math.ceil(frames / 20) + 60, [...APU_RANGES, ...RANGES[chip]], { tickAddress: nmi, region: song.pal ? undefined : 'Ntsc' }).writes;
  const channels = { vrc6: 3, mmc5: 2, n163: 8, vrc7: 6 }[chip];
  const want = voices(chip, chip === 'n163' ? mergeN163(ref, n163ChannelsOf(m).furnace) : ref, channels), got = voices(chip, toRegisters(chip, bus), channels);
  // The driver bends an N163 note in steps of 16 x channels register units (envelope unit << pitch shift, 18-bit register), 16 / wave
  // length in `pitch`: within half a step it plays the nearest pitch it has (channel 6 frames 4103-4111, 02FF to the floor: 0.31 for 0.28).
  const differs = (a: { pitch: number; tone: string }, b: { pitch: number }): boolean => chip === 'n163'
    ? Math.abs(1200 * Math.log2(b.pitch / a.pitch)) > 3 && Math.abs(b.pitch - a.pitch) > 8 / a.tone.length
    : chip === 'vrc7' && song.pal ? Math.abs(1200 * Math.log2(b.pitch / a.pitch)) > 10 && Math.abs(b.pitch - a.pitch) > 5 : a.pitch !== b.pitch;
  // Furnace clocks a PAL VRC7 at 3546895 Hz (opll.cpp setFlags, clockSel 1), the cartridge has its own 3579545 Hz crystal: compare the
  // sound in the cartridge's units, not the register. F-number rounding then leaves up to 10 cents; the driver bends in steps of 8 F-number units,
  // so a falling drum plays the nearest step (4 units, plus half a unit of rounding on each side).
  if (chip === 'vrc7' && song.pal) for (const f of want) for (const v of f) if (v) v.pitch *= 3546895 / 3579545;
  const on = (v: Voice[][]): number => v.findIndex((f) => f.some(Boolean));
  const lag = on(got) - on(want);
  const wantTicks = voices(chip, chip === 'n163' ? mergeN163(tickRef, n163ChannelsOf(m).furnace) : tickRef, channels);
  const out: Result = { chip, frames, lag, channels: [], lossy: song.lossy, want, got, wantTicks };
  for (let c = 0; c < channels; c++) {
    const s: Result['channels'][number] = { sounding: 0, onOff: 0, pitch: 0, wrong: 0, cents: 0, vol: 0, tone: 0, offTick: 0 };
    for (let t = 0; t < frames; t++) {
      const a = want[t][c], b = got[t + lag]?.[c] ?? null;
      if (a) s.sounding++;
      if (!a && !b) continue;
      let bad = '';
      if (!a || !b) { s.onOff++; bad = 'sounding'; } else {
        const cents = Math.abs(1200 * Math.log2(b.pitch / a.pitch));
        if (differs(a, b)) {
          s.pitch++;
          if ([-1, 1].every((d) => { const n = got[t + lag + d]?.[c]; return !n || (Math.abs(1200 * Math.log2(n.pitch / a.pitch)) > 3 && differs(a, n)); })) s.wrong++;
          s.cents = Math.max(s.cents, Math.round(cents)); bad = 'pitch';
        }
        if (a.vol !== b.vol) { s.vol++; bad ||= 'vol'; }
        if (a.tone !== b.tone) { s.tone++; bad ||= 'tone'; }
      }
      if (bad) s.first ??= `frame ${t} ${bad}: want ${JSON.stringify(a)} got ${JSON.stringify(b)}`;
    }
    const off = framesOffTick(wantTicks.map((f) => f[c]), want.map((_, t) => got[t + lag]?.[c] ?? null), songHz / (song.pal ? 50 : 60));
    s.offTick = off.length;
    const at = off[0], k = Math.round((at ?? 0) * songHz / (song.pal ? 50 : 60));
    if (off.length) s.firstOffTick = `frames ${off.slice(0, 40).join(' ')}: ticks ${k - 1}-${k + 1} ${JSON.stringify([-1, 0, 1].map((d) => wantTicks[k + d]?.[c]))} got ${JSON.stringify(got[at + lag]?.[c])}`;
    out.channels.push(s);
  }
  return out;
}

const SONGS: Array<[string, Chip, number]> = [
  ['furnace/nes/one_sided_love.fur', 'mmc5', 175],
  ['furnace/nes/carve_your_own_path.fur', 'n163', 280],
  ['furnace/nes/Byte-Sized Bop.fur', 'vrc7', 160],
  ['furnace/nes/smashtv.fur', 'vrc6', 180],
  ['furnace/nes/oby1_ingame.fur', 'vrc6', 230],
  ['furnace/nes/Famitune1.fur', 'vrc6', 230],
  ['furnace/nes/Rise_against_the_ashes_to_the_new_dawn.fur', 'vrc6', 475],
  ['furnace/nes/going_up_a_step_at_time.fur', 'vrc6', 110],
  ['furnace/nes/sweatsmile_bossfight.fur', 'vrc6', 80],
  ['../../../third-party/furnace-master/demos/nes/delarosamazapan.fur', 'vrc7', 300],
];

describe('song ticks against console frames at 56 Hz', () => {
  const voice = (pitch: number, vol: number): Voice => ({ pitch, vol, tone: '7' });
  const ticks = Array.from({ length: 28 }, (_, k) => voice(400 - k, 15 - (k % 8)));
  const played = (shift: number): Voice[] => Array.from({ length: 28 }, (_, t) => ticks[Math.max(0, Math.round(t * 56 / 60) + shift)]);
  it('accepts a frame that holds the neighbouring tick, and no wrong sound', () => {
    const rom = played(0);
    rom[9] = ticks[9]; // frame 9 is tick 8.4
    expect(framesOffTick(ticks, rom, 56 / 60)).toEqual([]);
    rom[9] = voice(ticks[8]!.pitch, ticks[9]!.vol); // pitch of one tick with the volume of the next
    expect(framesOffTick(ticks, rom, 56 / 60)).toEqual([9]);
    expect(framesOffTick(ticks, played(3), 56 / 60).length).toBeGreaterThan(20);
  });
});

describe.skipIf(!fs.existsSync(MESEN))('NES cartridge expansion chips against the Furnace chip code', () => {
  beforeAll(setupDispatchCapture, 120000);
  it('halves the N163 frequency of a 16-sample wave with length compensation (carve_your_own_path channel 6)', async () => {
    // 80 s: the 02xx / 03xx slides of channel 6 start at frame 4103 (68 s).
    const res = await compare('furnace/nes/carve_your_own_path.fur', 'n163', 80);
    expect(res.channels[5].sounding).toBeGreaterThan(100);
    expect(res.channels.map((c) => c.wrong)).toEqual(Array(8).fill(0));
  }, 300000);
  it('keeps the volume macro running when a 03 lands on the pitch already reached (Famitune1, 56 Hz)', async () => {
    // 32 s: order 4 row 12 is at frame 1723; an attack there played volume 10 where Furnace holds 7.
    const res = await compare('furnace/nes/Famitune1.fur', 'vrc6', 32);
    expect(res.channels[1].sounding).toBeGreaterThan(300);
    expect(res.channels.slice(0, 3).map((c) => c.offTick)).toEqual([0, 0, 0]);
  }, 300000);
  it('plays Furnace\'s F-numbers on the VRC7 (Byte-Sized Bop)', async () => {
    const res = await compare('furnace/nes/Byte-Sized Bop.fur', 'vrc7', 20);
    expect(res.channels[0].sounding).toBeGreaterThan(300);
    expect(res.channels.map((c) => c.wrong)).toEqual(Array(6).fill(0));
  }, 300000);
  // Periods over 2047 played as 2047, and the ROM's exact note table was one off Furnace's rounded one.
  it('plays the VRC6 pulses on Furnace\'s 12-bit periods (smashtv)', async () => {
    const res = await compare('furnace/nes/smashtv.fur', 'vrc6', 60);
    expect(res.want.some((f) => [0, 1].some((c) => (f[c]?.pitch ?? 0) > 0x7ff))).toBe(true);
    expect(res.channels.slice(0, 2).map((c) => c.wrong)).toEqual([0, 0]);
  }, 300000);
  // The saw went out in 16 steps of 4 (volume 34 under a 63..0 macro played 36 for 34); Furnace plays floor(volume * macro / 63).
  it('plays the VRC6 saw with its 64 volume steps (smashtv)', async () => {
    const saw = (await compare('furnace/nes/smashtv.fur', 'vrc6', 60)).channels[2];
    expect(saw.sounding).toBeGreaterThan(100);
    expect([saw.onOff, saw.vol, saw.wrong]).toEqual([0, 0, 0]);
  }, 300000);
  // The saw dropped E588 and 0290 (8/128 semitone flat, note held at frame 2221), and the pulses rang on after the loop at frame 9601.
  it('keeps scaling MMC5 volumes by a lingering volume macro (one_sided_love)', async () => {
    const res = await compare('furnace/nes/one_sided_love.fur', 'mmc5', 30);
    expect(res.channels[0].sounding).toBeGreaterThan(100);
    expect(res.channels.map((c) => [c.onOff, c.pitch, c.vol, c.tone])).toEqual(Array(2).fill([0, 0, 0, 0]));
  }, 300000);
  it('plays the VRC6 saw slides and fine pitch, and falls silent at the loop (oby1_ingame)', async () => {
    const res = await compare('furnace/nes/oby1_ingame.fur', 'vrc6', 200);
    // 24 saw notes lie under the driver's lowest note (period 3664; Furnace goes down to the 12-bit limit 4095): bent, 144 frames were wrong.
    expect(res.want.some((f) => f[2]?.pitch === 0xfff)).toBe(true);
    expect(res.channels.map((c) => [c.onOff, c.pitch, c.vol, c.tone])).toEqual(Array(3).fill([0, 0, 0, 0]));
  }, 300000);
  // 0202 (frame 3278) held the note, and ED05 / ED07 longer than their row (frame 4856) came 1 and 3 frames early.
  it('slides VRC7 notes and waits out long note delays (Byte-Sized Bop)', async () => {
    const res = await compare('furnace/nes/Byte-Sized Bop.fur', 'vrc7', 85);
    expect(res.channels.map((c) => [c.onOff, c.vol, c.tone])).toEqual(Array(6).fill([0, 0, 0]));
    // The driver bends in steps of 8 F-number units: a slide frame may be one step off.
    expect(Math.max(...res.channels.map((c) => c.cents))).toBeLessThanOrEqual(10);
  }, 300000);
  // Furnace resumes the looping octave arpeggio when an E1/E2 slide arrives; the ROM stayed an octave low (frame 1419).
  it('resumes the arpeggio when a VRC6 slide arrives (going_up_a_step_at_time)', async () => {
    const res = await compare('furnace/nes/going_up_a_step_at_time.fur', 'vrc6', 60);
    expect(res.channels[0].sounding).toBeGreaterThan(300);
    expect(res.channels.map((c) => [c.onOff, c.vol, c.tone])).toEqual(Array(3).fill([0, 0, 0]));
    // The player slides in equal period steps: a slide frame may be a few periods off.
    expect(Math.max(...res.channels.map((c) => c.cents))).toBeLessThanOrEqual(20);
  }, 300000);
  // The drums fall by a looped pitch macro of -306 per tick; the raw steps ran the 16-bit frequency past 0 and wrapped it to the top.
  it.skipIf(!fs.existsSync(path.join(repoRoot, 'third-party/furnace-master/demos/nes/delarosamazapan.fur')))('lets a falling VRC7 drum end at the bottom (delarosamazapan, PAL)', async () => {
    const res = await compare('../../../third-party/furnace-master/demos/nes/delarosamazapan.fur', 'vrc7', 135);
    expect(res.channels[4].sounding).toBeGreaterThan(300);
    expect(res.channels.map((c) => [c.onOff, c.wrong])).toEqual(Array(6).fill([0, 0]));
  }, 300000);
  // No song in the corpus slides a VRC7 / N163 note with 01xx / 02xx under a pitch macro, so the slides are added to the falling drums:
  // on the note (kick 10), and on a later row without a note with a 0100 stop (tom 11). The slide used to replace the macro.
  it.skipIf(!fs.existsSync(path.join(repoRoot, 'third-party/furnace-master/demos/nes/delarosamazapan.fur')))('adds a 01xx / 02xx slide to a VRC7 pitch macro (delarosamazapan drums, slides added)', async () => {
    const res = await compare('../../../third-party/furnace-master/demos/nes/delarosamazapan.fur', 'vrc7', 14, {
      orders: [31, 35], ch: 9,
      fx: (rows, r) => {
        const tomAt = (k: number): boolean => rows[k]?.instrument === 11 && [1, 2, 3].every((d) => rows[k + d]?.note === -1);
        if (rows[r].instrument === 10) return [r % 16 ? 0x02 : 0x01, 0x40];
        if (rows[r].instrument >= 0) return [0x01, 0];
        return tomAt(r - 1) ? [0x01, 0xff] : tomAt(r - 2) ? [0x01, 0] : null;
      },
    });
    expect(res.channels[4].sounding).toBeGreaterThan(300);
    expect(res.lossy.filter((l) => l.includes('pitch slide'))).toEqual([]);
    expect([res.channels[4].onOff, res.channels[4].wrong], JSON.stringify(res.channels[4])).toEqual([0, 0]);
  }, 300000);
  it('plays the first tick of a song again on the second play (smashtv)', async () => {
    const play = async (): Promise<number[][]> => (await captureBatches('furnace/nes/smashtv.fur', 1)).batches.slice(0, 8).map((b) => Array.from(b.pairs));
    await play();
    const again = await play();
    // VRC6 key on: $9002 and $b002 with bit 7, never the 0 of a note off left over from loading the song.
    const first = again[1];
    for (const reg of [0x9002, 0xb002]) expect(first[first.lastIndexOf(reg) + 1] & 0x80).toBe(0x80);
  }, 60000);
  const report = process.env.NES_LOCKSTEP_FULL;
  it.runIf(report)('whole songs, report', async () => {
    const all: Record<string, unknown> = {};
    for (const [rel, chip, seconds] of SONGS.filter(([f]) => new RegExp(process.env.NES_LOCKSTEP_ONLY ?? '').test(f))) {
      try { all[rel] = await compare(rel, chip, seconds); } catch (e) { all[rel] = String((e as Error).message).slice(0, 400); }
      fs.writeFileSync(report!, JSON.stringify(all, null, 1));
    }
  }, 1800000);
});
