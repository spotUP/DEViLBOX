/**
 * Regression (FX-2-REGRESSION): portamento down (2xx) and every other per-tick pitch effect did nothing on a
 * TD-3 voice synth (DfdAcid, MiniTone303, Bass303, DB303/JC303) in a song built from scratch.
 * SynthEffectProcessor takes the row's base pitch from ToneEngine.getChannelLastNoteFrequency, which only
 * applySlideAndAccent recorded; the DB303 and Td3Voice attack branches (and registry onTriggerAttack hooks)
 * skipped it, so the base stayed 0 and no frequency was ever sent to the synth.
 *
 * Real ToneEngine on a never-rendered context (isLive: its scheduled time is never ready); the instrument it
 * hands out is a fake TD-3 voice.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@typedefs/instrument';
import { SynthEffectProcessor, type EffectPatternCell, type SynthEffectDeps } from '../replayer/SynthEffectProcessor';

type Engine = {
  getInstrument: (id: number, c: InstrumentConfig, ch?: number) => unknown;
  triggerNoteAttack: (id: number, note: string, time: number, velocity: number, config: InstrumentConfig,
    period?: number, accent?: boolean, slide?: boolean, channelIndex?: number) => void;
  getChannelLastNoteFrequency: (ch: number) => number;
};

let engine: Engine;
let now: () => number;

beforeAll(async () => {
  installRealWebAudio();
  now = (await import('tone')).now;
  const { getToneEngine } = await import('../ToneEngine');
  engine = getToneEngine() as unknown as Engine;
}, 60000);

const INST = 41;
const CH = 5;
const TICK = 2.5 / 125;

describe('TD-3 voice synths get per-tick pitch effects', () => {
  it('a channel note on a TD-3 voice records its pitch, and 2xx then slides it down', () => {
    const td3Voice = { td3StepCommands: true as const, triggerAttack: vi.fn(), triggerRelease: vi.fn() };
    const spy = vi.spyOn(engine, 'getInstrument').mockReturnValue(td3Voice);
    const config = { id: INST, synthType: 'MiniTone303', name: 't', volume: -12, pan: 0, isLive: true } as unknown as InstrumentConfig;

    engine.triggerNoteAttack(INST, 'C4', now() + 0.1, 1, config, undefined, false, false, CH);
    spy.mockRestore();
    expect(td3Voice.triggerAttack).toHaveBeenCalled();
    expect(engine.getChannelLastNoteFrequency(CH)).toBeCloseTo(261.63, 1);

    const rows: EffectPatternCell[] = [
      { note: 49, instrument: INST, effTyp: 0, eff: 0, volume: 0 },
      { note: 0, instrument: 0, effTyp: 0x2, eff: 0x10, volume: 0 },
    ];
    const sent: number[] = [];
    let row = 0;
    const deps: SynthEffectDeps = {
      getReplacedInstruments: () => new Set([INST]),
      getPatternCell: (ch, r) => (ch === CH ? rows[r] ?? null : null),
      getChannelCount: () => CH + 1,
      getEditorMode: () => 'classic',
      getInstrumentDefaultVolume: () => 64,
      noteVolumeIsVelocity: () => false,
      applySynthFrequency: (_id, freq) => { if (row === 1) sent.push(freq); },
      setChannelGain: () => {},
      setChannelPan: () => {},
      getChannelBaseFrequency: (ch) => engine.getChannelLastNoteFrequency(ch),
      getChannelInstrumentId: () => INST,
      retriggerNote: () => {},
      triggerDelayedNote: () => {},
    };
    const fx = new SynthEffectProcessor(deps);
    let t = 0;
    for (row = 0; row < rows.length; row++) {
      for (let tick = 0; tick < 6; tick++) fx.process(t + tick * TICK + TICK / 2, row, 0, 6, 125);
      t += 6 * TICK;
    }
    expect(sent.length).toBeGreaterThan(1);
    for (let i = 1; i < sent.length; i++) expect(sent[i]).toBeLessThan(sent[i - 1]);
    expect(sent.at(-1)!).toBeLessThan(261.63 * 0.9);
  });
});
