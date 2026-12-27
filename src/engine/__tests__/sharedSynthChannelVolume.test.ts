/**
 * A volume command on a row without a note, for a native synth that all channels share (YMOPQ). The shared instance plays
 * into the synth bus past the channel's voice gain and lane, so the command changed nothing. It must set the level of the
 * key that channel plays, and leave the keys of the other channels alone. The real ToneEngine and YMOPQSynth code runs.
 */
import { describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import { ToneEngine } from '../ToneEngine';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';

type Message = { type: string; note: number; velocity: number; time: number };
const YMOPQ = { id: 5, name: 'opq', synthType: 'MAMEYMOPQ', effects: [] } as unknown as InstrumentConfig;

function play() {
  const messages: Message[] = [];
  const synth = Object.assign(Object.create(YMOPQSynth.prototype) as object, {
    _isReady: true, _disposed: false, output: { connect() {}, disconnect() {}, numberOfOutputs: 1 },
    workletNode: { port: { postMessage: (m: Message) => messages.push(m) } },
    triggerAttack: vi.fn(),
  });
  const engine = Object.assign(Object.create(ToneEngine.prototype) as object, {
    activeVoices: new Map(), channelMaxVoices: new Map(), channelLastNote: new Map(), channelSynthLanes: new Map(),
    instrumentSynthTypes: new Map(), instruments: new Map(), retryingAttack: new Map(),
    getSafeTime: (t?: number) => t ?? 0, getInstrument: () => synth, stopVoice: () => {},
    createVoice: (_ch: number, instrument: unknown, note: string) => ({ instrument, note, nodes: {}, fadeoutStep: 0 }),
  }) as unknown as ToneEngine;
  const context = { activeVoices: new Map(), channelOutputs: new Map() };
  Object.defineProperty(engine, '_channelCtx', { value: context });
  Object.defineProperty(engine, '_laneCtx', { value: { lanes: new Map() } });
  const note = (name: string, channel: number, time: number) => engine.triggerNote(5, name, 0, time, 1, YMOPQ, false, false, channel);
  const levels = () => messages.filter((m) => m.type === 'setNoteVolume').map(({ note: key, velocity, time }) => ({ key, velocity, time }));
  return { engine, note, levels };
}
const HALF = 20 * Math.log10(0.5);

describe('a volume command without a note on a synth all channels share', () => {
  it('sets the level of the key its own channel plays, at the time of the row', () => {
    const { engine, note, levels } = play();
    note('C4', 0, 1);
    note('E4', 1, 1);
    engine.setChannelVolume(1, HALF, 2);
    expect(levels()).toEqual([{ key: 64, velocity: 63, time: 2 }]);
    engine.setChannelVolume(0, HALF, 3);
    expect(levels()[1]).toEqual({ key: 60, velocity: 63, time: 3 });
  });

  it('leaves the level alone on the row of the note, where the velocity already carries it', () => {
    const { engine, note, levels } = play();
    note('C4', 0, 1);
    engine.setChannelVolume(0, HALF, 1);
    expect(levels()).toEqual([]);
  });

  it('gives a key to the channel that struck it last', () => {
    const { engine, note, levels } = play();
    note('C4', 0, 1);
    note('C4', 1, 2);
    engine.setChannelVolume(0, HALF, 3);
    expect(levels()).toEqual([]);
    engine.setChannelVolume(1, HALF, 3);
    expect(levels()).toEqual([{ key: 60, velocity: 63, time: 3 }]);
  });
});

describe('releasing a DrumMachine', () => {
  const release = (method: 'triggerNoteRelease' | 'releaseNote', instrument: { kind?: string; triggerRelease: ReturnType<typeof vi.fn> }) => {
    const config = { id: 6, name: 'drums', synthType: 'DrumMachine', effects: [] } as unknown as InstrumentConfig;
    const engine = Object.assign(Object.create(ToneEngine.prototype) as object, {
      getSafeTime: (t?: number) => t ?? 0, getInstrument: () => instrument,
      instruments: new Map([[(6 << 16) | 0xffff, instrument], [6 << 16, instrument]]), instrumentSynthTypes: new Map([[6 << 16, 'DrumMachine']]),
      retryingAttack: new Map(), activeVoices: new Map(), channelLastNote: new Map(), kontaktChannelNotes: new Map(), bridgeSlots: new Map(),
    }) as unknown as ToneEngine;
    if (method === 'triggerNoteRelease') engine.triggerNoteRelease(6, 'C3', 4, config, 0);
    else engine.releaseNote(6, 'C3', 4, 0);
    return instrument.triggerRelease.mock.calls;
  };
  it.each(['triggerNoteRelease', 'releaseNote'] as const)('%s gives a drum the note and the time', (method) => {
    expect(release(method, { triggerRelease: vi.fn() })).toEqual([['C3', 4]]);
  });
  it.each(['triggerNoteRelease', 'releaseNote'] as const)('%s gives a hihat, which takes no note, the time', (method) => {
    expect(release(method, { kind: 'mono', triggerRelease: vi.fn() })).toEqual([[4]]);
  });
});
