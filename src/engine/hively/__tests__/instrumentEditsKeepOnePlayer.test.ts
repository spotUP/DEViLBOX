/**
 * Owner 2026-12-22: "changing hardcut in the ahx/hively instrument editor kills the synth". Every knob step called
 * setInstrument, which created another player and never freed the old one; the C side holds 16 (HivelyWrapper.c
 * MAX_PLAYERS), so the 17th failed and the synth stayed silent until a reload.
 * The invariant: one synth holds one player, whatever is edited, and a failed create does not end the synth.
 * The engine here answers like the worklet: a free handle, or -1 when all 16 are taken.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Msg = Record<string, unknown>;
const MAX_PLAYERS = 16;
const sent: Msg[] = [];
const used = new Set<number>();
let answers: number[] = [];
let waiting: Array<(h: number) => void> = [];
/** Hand the worklet's answers to the synths waiting for one. */
const deliver = async () => {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
    while (answers.length && waiting.length) waiting.shift()!(answers.shift()!);
  }
};

const engine = {
  output: { connect: vi.fn(), disconnect: vi.fn() },
  instrumentOutput: { connect: vi.fn(), disconnect: vi.fn() },
  ready: vi.fn(async () => {}),
  sendMessage: vi.fn((msg: Msg) => {
    sent.push(msg);
    if (msg.type === 'destroyPlayer') used.delete(msg.handle as number);
    if (msg.type !== 'createPlayer') return;
    const free = Array.from({ length: MAX_PLAYERS }, (_, i) => i).find((i) => !used.has(i)) ?? -1;
    if (free >= 0) used.add(free);
    answers.push(free);
  }),
  waitForPlayerHandle: vi.fn(() => new Promise<number>((resolve) => { waiting.push(resolve); })),
  play: vi.fn(),
  stop: vi.fn(),
};
vi.mock('../HivelyEngine', () => ({ HivelyEngine: { getInstance: () => engine } }));
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }) }),
  noteToMidi: () => 60,
}));

import { HivelySynth } from '../HivelySynth';
import { DEFAULT_HIVELY } from '@/types/instrument/defaults';

const of = (type: string) => sent.filter((m) => m.type === type);
/** Byte 14 of the uploaded instrument: hard cut release 0x80, frames << 4, vibrato depth. */
const hardCutByte = (m: Msg) => new Uint8Array(m.buffer as ArrayBuffer)[14] & 0xf0;
const withHardCut = (frames: number) => ({ ...DEFAULT_HIVELY, hardCutRelease: true, hardCutReleaseFrames: frames });

beforeEach(() => { sent.length = 0; used.clear(); answers = []; waiting = []; });

describe('HivelySynth: instrument edits keep one player', () => {
  it('20 Hard Cut edits create one player, upload each value, and a note afterwards plays', async () => {
    const synth = new HivelySynth();
    for (let i = 0; i < 20; i++) {
      void synth.setInstrument(withHardCut(i % 8));
      await deliver();
    }
    expect(of('createPlayer')).toHaveLength(1);
    expect(of('setInstrument').map(hardCutByte)).toEqual(Array.from({ length: 20 }, (_, i) => 0x80 | ((i % 8) << 4)));
    synth.triggerAttack('C4');
    await deliver();
    expect(of('noteOn')).toHaveLength(1);
    expect(of('noteOn')[0].handle).toBe(0);
  });

  it('edits while the player is still being created upload only the newest', async () => {
    const synth = new HivelySynth();
    for (let i = 0; i < 5; i++) void synth.setInstrument(withHardCut(i));
    await deliver();
    expect(of('createPlayer')).toHaveLength(1);
    expect(of('setInstrument').map(hardCutByte)).toEqual([0x80 | (4 << 4)]);
  });

  it('a create that found no free player is tried again by the next note', async () => {
    for (let i = 0; i < MAX_PLAYERS; i++) used.add(i);
    const synth = new HivelySynth();
    void synth.setInstrument(withHardCut(1));
    await deliver();
    synth.triggerRelease();
    used.delete(3);
    synth.triggerAttack('C4');
    await deliver();
    expect(of('noteOn')).toHaveLength(1);
    expect(of('noteOn')[0].handle).toBe(3);
  });

  it('a player that arrives after dispose is freed', async () => {
    const synth = new HivelySynth();
    void synth.setInstrument(withHardCut(1));
    await Promise.resolve();
    synth.dispose();
    await deliver();
    expect(of('createPlayer')).toHaveLength(1);
    expect(used.size).toBe(0);
  });
});
