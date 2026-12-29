/**
 * The channel volume belongs to the channel: what a row without a note writes is there for the next note that has no
 * instrument number (OpenMPT soundlib/Snd_fx.cpp, chn.nVolume; the same for MOD, XM, S3M and IT).
 *
 * Both ways a row reaches a synth run here through the real TrackerReplayer: the rows an engine reports
 * (fireHybridNotesForRow, with the real SynthEffectProcessor) and the replayer's own scheduler (processRowForSynths).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({ velocities: [] as number[] }));
vi.mock('../ToneEngine', () => {
  const engine: unknown = new Proxy({}, {
    get: (_t, k: string) => (...a: unknown[]) => { if (k === 'triggerNote') calls.velocities.push(Math.round((a[4] as number) * 64)); },
  });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { installRealWebAudio } from '@/test/audio/realWebAudio';

type Cell = { note?: number; instrument?: number; volume?: number; effTyp?: number; eff?: number; effTyp2?: number; eff2?: number };
const NOTE = { note: 49 }, FIRST = { note: 49, instrument: 1 };
const SPEED = 6;
let TrackerReplayer: typeof import('../TrackerReplayer').TrackerReplayer;
let SynthEffectProcessor: typeof import('../replayer/SynthEffectProcessor').SynthEffectProcessor;
let flowRules: typeof import('@/lib/tracker/flowRules').flowRules;
let useTrackerStore: typeof import('@/stores/useTrackerStore').useTrackerStore;
beforeAll(async () => {
  installRealWebAudio(); // before Tone
  ({ TrackerReplayer } = await import('../TrackerReplayer'));
  ({ SynthEffectProcessor } = await import('../replayer/SynthEffectProcessor'));
  ({ flowRules } = await import('@/lib/tracker/flowRules'));
  ({ useTrackerStore } = await import('@/stores/useTrackerStore'));
}, 120_000);

/** The velocity (0-64) of every note played, for an instrument whose default volume is 48. */
function velocities(cells: Cell[], path: 'engine rows' | 'own scheduler', synthType = 'FluidSynth'): number[] {
  calls.velocities.length = 0;
  const rows = cells.map((c) => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...c }));
  useTrackerStore.setState({ patterns: [{ id: 'p', name: 'p', length: rows.length, channels: [{ rows }] }] } as never);
  const inst = { id: 1, name: 'i', synthType, type: 'synth', effects: [], volume: 0, pan: 0, metadata: { modPlayback: { defaultVolume: 48 } } };
  const channel = { instrument: null as unknown, lastPlayedNoteName: null, previousSlideFlag: false, volume: 64, playerPool: [], gainNode: { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, value: 1 } } };
  const replayer = Object.assign(new TrackerReplayer() as object, {
    flow: flowRules({ format: 'XM' } as never), song: { songPositions: [0], instruments: [inst] }, songPos: 0, pattPos: 0, bpm: 125, speed: SPEED,
    channels: [channel], instrumentMap: new Map([[1, inst]]), _replacedInstruments: new Set([1]), scheduleChannelMeter() {}, isChannelMuted: () => false,
  }) as unknown as { pattPos: number; fireHybridNotesForRow(t: number): void; processRowForSynths(t: number): void };
  const effects = new SynthEffectProcessor({
    getReplacedInstruments: () => new Set([1]), getPatternCell: (_c, r) => rows[r] ?? null, getChannelCount: () => 1, getEditorMode: () => 'classic',
    applySynthFrequency() {}, getInstrumentDefaultVolume: () => 48, noteVolumeIsVelocity: () => true, setChannelGain() {}, setChannelPan() {},
    channelVolumeSlid: (_c, v) => { channel.volume = v; },
    getChannelBaseFrequency: () => 261.6, getChannelInstrumentId: () => (channel.instrument as { id: number } | null)?.id ?? 0, retriggerNote() {}, triggerDelayedNote() {},
  });
  rows.forEach((_, row) => {
    const at = row * SPEED * 0.02;
    replayer.pattPos = row;
    if (path === 'own scheduler') { replayer.processRowForSynths(at); return; }
    replayer.fireHybridNotesForRow(at);
    for (let tick = 0; tick < SPEED; tick++) effects.process(at + tick * 0.0201, row, 0, SPEED, 125);
  });
  return calls.velocities.slice();
}

describe.each(['engine rows', 'own scheduler'] as const)('the volume of a note without an instrument number (%s)', (path) => {
  it.each([
    ['nothing between the notes', {}, 48],
    ['Cxx on a row without a note', { effTyp: 0xc, eff: 20 }, 20],
    ['Cxx in the second effect column', { effTyp2: 0xc, eff2: 20 }, 20],
    ['the volume column on a row without a note', { volume: 0x1a }, 10],
    ['both: Cxx is read last', { volume: 0x1a, effTyp: 0xc, eff: 20 }, 20],
    ['C00', { effTyp: 0xc, eff: 0 }, 0],
    ['the volume column beside a note off', { note: 97, volume: 0x1a }, 10],
  ])('%s', (_name, between, volume) => {
    expect(velocities([FIRST, between, NOTE], path)).toEqual([48, volume]);
  });

  it('goes back to the default volume with an instrument number, with or without a note', () => {
    expect(velocities([FIRST, { effTyp: 0xc, eff: 20 }, FIRST], path)).toEqual([48, 48]);
    expect(velocities([FIRST, { effTyp: 0xc, eff: 20 }, { instrument: 1 }, NOTE], path)).toEqual([48, 48]);
  });

  it('reads Cxx after the volume column on the row of the note too', () => {
    expect(velocities([{ ...FIRST, volume: 0x1a, effTyp: 0xc, eff: 20 }], path)).toEqual([20]);
  });

  it('reaches a shared synth without a level per channel, whose velocity is all it gets', () => {
    expect(velocities([{ ...FIRST, volume: 0x1a }, { volume: 0x2a }, NOTE], path, 'DuoSynth')).toEqual([10, 26]);
  });
});

it('keeps where a volume slide ended for the next note without an instrument number', () => {
  // A04 lowers by 4 on each of the five ticks after the first.
  expect(velocities([FIRST, { effTyp: 0xa, eff: 0x04 }, NOTE], 'engine rows')).toEqual([48, 28]);
});
