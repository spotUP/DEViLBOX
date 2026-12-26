/**
 * "The fx pad is dry", "the Korg Kaoss Pad feels much less raw than ours for all modes" (owner, 2026-12-23).
 *
 * Every pad program rendered offline through the shipped nodes, pressed in the middle of the pad and
 * let go: near the level of the music, under the ceiling, no click at the press, at a jump of the
 * touch, at the release or at a loop's seam, an echo and reverb tail after the release at the default
 * Space and none at Space 0, and the music alone, sample for sample, once the tail is over.
 * It prints one line of numbers per program; they are in thoughts/shared/research/pad-polish-2026-12-23.md.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { renderPads, padSlot, RATE, type Lane } from './padRig';
import { drumLoop, rmsDb } from '@/test/audio/masterChainRig';
import { PAD_PROGRAMS } from '@/lib/xypad/padPrograms';
import { DEFAULT_PAD_SPACE } from '@/stores/useXyPadStore';

type Sound = Float32Array;
const s = (seconds: number): number => Math.round(seconds * RATE);
const minus = (a: Sound, b: Sound): Sound => a.map((v, i) => v - b[i]) as Sound;
const peak = (a: Sound, from: number, to: number): number => { let top = 0; for (let i = s(from); i < s(to); i++) top = Math.max(top, Math.abs(a[i])); return top; };
/** The sharpest corner in the wave: the largest change of slope from one sample to the next. */
const corner = (a: Sound, from: number, to: number): number => {
  let top = 0;
  for (let i = s(from) + 2; i < s(to); i++) top = Math.max(top, Math.abs(a[i] - 2 * a[i - 1] + a[i - 2]));
  return top;
};

// Not imported: the engine pulls in Tone, which must load after the rig has installed Web Audio.
const PAD_TAIL_SECONDS = 6;
const TOUCH = 1.5, MOVE = 2.5, LET_GO = 4;
const END = LET_GO + PAD_TAIL_SECONDS + 0.6;
const music = drumLoop(END);
// Smooth music: any corner sharper than its own is the pad's.
const smooth = new Float32Array(s(6));
for (let i = 0; i < smooth.length; i++) smooth[i] = 0.12 * (Math.sin((2 * Math.PI * 110 * i) / RATE) + Math.sin((2 * Math.PI * 277 * i) / RATE) + Math.sin((2 * Math.PI * 660 * i) / RATE));

const ids = PAD_PROGRAMS.map((p) => p.id);
const lanes = (space: number, moveTo?: readonly [number, number]): Lane[] => ids.map((id) => ({ slots: [padSlot(id)], x: 0.5, y: 0.5, space, moveTo }));
let wet: Sound[], bare: Sound[], sines: Sound[];

beforeAll(async () => {
  const a = await renderPads(lanes(DEFAULT_PAD_SPACE), music, TOUCH, LET_GO);
  const b = await renderPads(lanes(0), music.subarray(0, s(6)), TOUCH, LET_GO);
  const c = await renderPads(lanes(DEFAULT_PAD_SPACE, [0.7, 0.7]), smooth, TOUCH, LET_GO, MOVE);
  expect([...a.errors, ...b.errors, ...c.errors]).toEqual([]);
  expect((await import('../XyPadEngine')).PAD_TAIL_SECONDS).toBe(PAD_TAIL_SECONDS);
  wet = a.out; bare = b.out; sines = c.out;
  for (const [i, id] of ids.entries()) {
    const level = (x: Sound): string => (rmsDb(x, s(TOUCH + 0.1), s(LET_GO)) - rmsDb(music, s(TOUCH + 0.1), s(LET_GO))).toFixed(1);
    const tail = (x: Sound): string => rmsDb(minus(x, music), s(LET_GO + 0.4), s(LET_GO + 1.4)).toFixed(0);
    const click = (from: number, to: number): string => (corner(sines[i], from, to) / corner(smooth, 0, 1)).toFixed(1);
    console.log(`PAD ${id}: level ${level(wet[i])} dB (Space 0: ${level(bare[i])}), peak ${peak(wet[i], TOUCH, END).toFixed(2)}, tail ${tail(wet[i])} dB (Space 0: ${tail(bare[i])}),` +
      ` corners press ${click(TOUCH - 0.01, TOUCH + 0.1)} held ${click(TOUCH + 0.3, MOVE - 0.05)} move ${click(MOVE - 0.01, MOVE + 0.2)} after ${click(MOVE + 0.5, LET_GO - 0.05)} release ${click(LET_GO - 0.01, LET_GO + 0.2)}`);
  }
}, 600_000);

describe.each(ids.map((id, i) => [id, i] as const))('%s, finished', (id, i) => {
  const program = PAD_PROGRAMS[i];

  it('is heard near the level of the music and under the ceiling, with Space and without', () => {
    for (const out of [wet[i], bare[i]]) {
      const level = rmsDb(out, s(TOUCH + 0.1), s(LET_GO)) - rmsDb(music, s(TOUCH + 0.1), s(LET_GO));
      // A high pass at the centre (566 Hz, 24 dB per octave) takes the kick out: that loss is the effect.
      expect(level).toBeGreaterThan(id === 'highPass' ? -12 : -9);
      // What lies over the music adds to it: the dub echo at half feedback measures 4.1 dB.
      expect(level).toBeLessThan(program.adds ? 5 : 4);
      // Held, the limiter is the ceiling of what replaces the music. Over the music (an effect that adds,
      // the crossfades, the tail) the sum only has to stay clear of full scale.
      if (!program.adds) expect(peak(out, TOUCH + 0.1, LET_GO)).toBeLessThanOrEqual(0.8901);
      expect(peak(out, 0, 6)).toBeLessThan(0.98);
    }
  });

  it('leaves a tail over the returning music at the default Space, and none at Space 0', () => {
    const tail = (out: Sound, from: number, to: number): number => rmsDb(minus(out, music), s(LET_GO + from), s(LET_GO + to));
    expect(tail(wet[i], 0.4, 1.4)).toBeGreaterThan(-60);
    expect(tail(wet[i], 0.4, 1.4)).toBeLessThan(rmsDb(music, s(TOUCH), s(LET_GO)) - 3);
    // An echo, a reverb and a cloud ring by themselves, also behind a filter; everything else is the music again at once.
    if (!program.adds && !program.then) expect(tail(bare[i], 0.4, 1.4)).toBeLessThan(-80);
    // The tail is over: the music, sample for sample.
    expect(tail(wet[i], PAD_TAIL_SECONDS + 0.05, PAD_TAIL_SECONDS + 0.5)).toBeLessThan(-200);
  });

  it('makes no click at the press, at a jump of the touch, or at the release', () => {
    // Against the sharpest corner it makes while held (a bit crusher is all corners), or the music's own.
    // After the jump too: a filter opened further passes sharper corners for good, and that is no click.
    const held = Math.max(corner(sines[i], TOUCH + 0.3, MOVE - 0.05), corner(sines[i], MOVE + 0.5, LET_GO - 0.05), corner(smooth, 0, 1));
    // A filter swept in one jump makes a short bend, not a step: under 0.02 of full scale (30 dB under
    // the music's peak) it counts as no click.
    const most = Math.max(held * 4, 0.02);
    expect(corner(sines[i], TOUCH - 0.01, TOUCH + 0.1), 'press').toBeLessThan(most);
    expect(corner(sines[i], MOVE - 0.01, MOVE + 0.2), 'move').toBeLessThan(most);
    expect(corner(sines[i], LET_GO - 0.01, LET_GO + 0.2), 'release').toBeLessThan(most);
  });
});

it('a loop has no click at its seam', () => {
  for (const id of ['stutter', 'loopRoll', 'reverse']) {
    const out = sines[ids.indexOf(id)];
    expect(corner(out, TOUCH + 0.3, MOVE - 0.05), id).toBeLessThan(corner(smooth, 0, 1) * 4);
  }
});

it('the dub echo never runs its tape faster than double speed, also when the hand wobbles after a jump', async () => {
  const Tone = await import('tone');
  const { SpaceEchoEffect } = await import('@/engine/effects/SpaceEchoEffect');
  Tone.setContext(new OfflineAudioContext(2, RATE, RATE) as never);
  let now = 0;
  Object.defineProperty(Tone.getContext(), 'currentTime', { get: () => now });
  const echo = new SpaceEchoEffect({ rate: 300 });
  const time = (): number => echo.describe().rateMs as number;
  let fastest = 0, last = 300;
  for (let ms = 1; ms <= 2000; ms++) {
    now = ms / 1000;
    if (ms === 100) echo.setRate(450, true);
    if (ms > 100 && ms <= 300 && ms % 16 === 0) echo.setRate(450 + (ms % 32 ? 1 : -1), true);
    fastest = Math.max(fastest, Math.abs(time() - last));
    last = time();
  }
  // Head 3 moves three times as far: a third of a millisecond each millisecond is double speed.
  expect(fastest).toBeLessThan(0.36);
  expect(last).toBeCloseTo(450, -1);
  echo.dispose();
});
