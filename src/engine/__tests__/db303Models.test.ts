/**
 * "Sound follows the model" (owner, 2026-12-26): a TB-303 model without a mod plays as if the mod was never there,
 * however the mod is moved, and the stored setting is back when a model with the mod is chosen again.
 */
import { describe, it, expect } from 'vitest';
import { DB303Synth } from '../db303/DB303Synth';
import { TB303_MODEL_CONTROLS, TB303_NEUTRAL, tb303HiddenParams, tb303ModelHasControl } from '../db303/tb303Models';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { TB303Config } from '@typedefs/instrument';
import type { TB303Model } from '@typedefs/instrument/tonejs';
import { db303PhoneControls } from '@/components/instruments/controls/DB303PhonePanel';
import { startWorklet, stereoOutputs } from './workletHarness';

type Sent = { type: string; paramId: string; value: number };

function makeSynth() {
  const sent: Sent[] = [];
  const synth = Object.create(DB303Synth.prototype) as DB303Synth;
  Object.assign(synth, {
    workletNode: { port: { postMessage: (m: Sent) => { sent.push(m); } } },
    _disposed: false, _pendingParams: [], _sentParams: new Map(),
  });
  /** What each engine parameter holds now. */
  const engine = () => Object.fromEntries(sent.filter((m) => m.type === 'setParameter').map((m) => [m.paramId, m.value]));
  return { synth, sent, engine };
}

/** Every mod turned up; the original 303's own knobs on known values. */
const wild = (model?: TB303Model): TB303Config => ({
  ...structuredClone(DEFAULT_TB303), model,
  oscillator: { type: 'square', waveformBlend: 1, pulseWidth: 0.6, subOscGain: 0.7, subOscBlend: 0.2, pitchToPw: 0.3 },
  filter: { cutoff: 0.4, resonance: 0.7 }, filterEnvelope: { envMod: 0.6, decay: 0.3 }, accent: { amount: 0.6 },
  slide: { time: 0.9, mode: 'exponential' }, overdrive: { amount: 60, dryWet: 80, modelIndex: 1 },
  devilFish: {
    ...DEFAULT_TB303.devilFish!, extendedCutoff: true, extendedEnvMod: true, normalDecay: 0.9, accentDecay: 0.8, softAttack: 0.5,
    accentSoftAttack: 0.6, passbandCompensation: 0.5, resTracking: 0.9, filterInputDrive: 0.8, diodeCharacter: 0.7, duffingAmount: 0.9,
    filterFmDepth: 0.6, lpBpMix: 0.5, filterTracking: 0.7, stageNLAmount: 0.6, ensembleAmount: 0.5, filterSelect: 5, korgEnabled: true, korgBite: 1,
  },
  lfo: { enabled: true, waveform: 3, rate: 0.6, contour: 0.4, pitchDepth: 0.3, pwmDepth: 0.4, filterDepth: 0.5, stiffDepth: 0.6 },
  chorus: { enabled: true, mode: 3, mix: 0.8 }, phaser: { enabled: true, rate: 0.5, depth: 0.7, feedback: 0.5, mix: 0.6 },
  delay: { enabled: true, time: 3, feedback: 0.5, tone: 0.5, mix: 0.4, stereo: 0.5 },
});

/** The notes 57, 45 (accented) and a slide to 52, played by the real worklet and WASM on the given messages. */
async function render(messages: readonly Sent[]): Promise<Float32Array> {
  const { proc, send } = await startWorklet('db303', 'DB303', (DB303Synth as unknown as { transformDB303Glue(c: string): string }).transformDB303Glue);
  for (const m of messages) await send(m);
  const out: number[] = [];
  for (const [note, velocity, slide] of [[57, 90, false], [45, 127, false], [52, 90, true]] as const) {
    await send({ type: 'noteOn', note, velocity, slide });
    for (let i = 0; i < 60; i++) { const o = stereoOutputs(1, 128); proc.process([], o); out.push(...o[0][0], ...o[0][1]); }
  }
  return Float32Array.from(out);
}
const loudest = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const apart = (a: Float32Array, b: Float32Array) => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);

const SMALLER = ['original', 'devilFish', 'moddedOut'] as const;

describe('TB-303 models', () => {
  it('each model has every control of the model before it', () => {
    const { original, devilFish, moddedOut } = TB303_MODEL_CONTROLS as Record<string, readonly string[]>;
    expect(devilFish).toEqual(expect.arrayContaining([...original]));
    expect(moddedOut).toEqual(expect.arrayContaining([...devilFish]));
    expect(tb303ModelHasControl(undefined, 'Delay Mix')).toBe(true);
    expect(tb303HiddenParams(undefined)).toEqual({});
  });

  it('names every control as the panel does', () => {
    // has: the model without a filter, so the table gives every control it can name.
    const p = new Proxy({ config: DEFAULT_TB303, has: () => true } as Record<string, unknown>, { get: (o, k) => o[k as string] ?? (() => undefined) });
    const labels = [true, false].flatMap((waveformSwitch) =>
      Object.values(db303PhoneControls(p as never, { waveformSwitch, onChange: () => undefined } as never)).flat().map((c) => c.label));
    const named = [...Object.values(TB303_MODEL_CONTROLS).flatMap((c) => (c === 'all' ? [] : c)), ...Object.keys(TB303_NEUTRAL)];
    // 'Pulse' is the waveform switch in its other position.
    expect(named.filter((label) => label !== 'Pulse' && !labels.includes(label))).toEqual([]);
  });

  it.each(SMALLER)('%s: a mod it lacks stays neutral in the engine, also when automation moves it', (model) => {
    const { synth, engine } = makeSynth();
    synth.applyConfig(wild(model));
    const hidden = tb303HiddenParams(model);
    expect(Object.keys(hidden).length).toBeGreaterThan(15);
    expect(engine()).toMatchObject(hidden);
    expect(engine()).not.toHaveProperty('cutoffHz');
    expect(engine()).not.toHaveProperty('envModPercent');
    for (const param of Object.keys(hidden)) synth.set(param, 0.77);
    expect(engine()).toMatchObject(hidden);
  });

  it('switching back restores every stored value, a value automation wrote meanwhile included', () => {
    const { synth, engine } = makeSynth();
    synth.applyConfig(wild());
    const before = engine();
    synth.applyConfig(wild('original'));
    synth.applyConfig(wild());
    expect(engine()).toEqual({ ...before, cutoff: 0.4, envMod: 0.6 }); // the normal knob range was used in between
    synth.applyConfig(wild('original'));
    synth.set('subOscGain', 0.11);
    synth.set('normalDecay', 0.55);
    expect(engine()).toMatchObject({ subOscGain: 0, normalDecay: 0.3 });
    (synth as unknown as { applyModel(m?: TB303Model): void }).applyModel('everything');
    expect(engine()).toMatchObject({ subOscGain: 0.11, normalDecay: 0.55 });
  });

  it('the original 303 has one decay: the Decay knob', () => {
    const { synth, engine } = makeSynth();
    synth.applyConfig(wild('original'));
    expect(engine()).toMatchObject({ decay: 0.3, normalDecay: 0.3 });
    synth.set('decay', 0.45);
    expect(engine()).toMatchObject({ decay: 0.45, normalDecay: 0.45 });
  });

  it('a hammer note jumps without a glide on a model without the Slide knob', () => {
    const { synth, sent } = makeSynth();
    synth.applyConfig(wild('original'));
    sent.length = 0;
    synth.triggerAttack(220, 0, 1, false, true, true);
    expect(sent[0]).toMatchObject({ paramId: 'slideTime', value: 0 });
  });

  it('a song without a model sends its stored values untouched, the same as "everything"', () => {
    const none = makeSynth(), everything = makeSynth();
    none.synth.applyConfig(wild());
    everything.synth.applyConfig(wild('everything'));
    expect(everything.sent).toEqual(none.sent);
    expect(none.engine()).toMatchObject({
      softAttack: 0.5, accentDecay: 0.8, normalDecay: 0.9, slideTime: 0.9, subOscGain: 0.7, pulseWidth: 0.6, pitchToPw: 0.3,
      passbandCompensation: 0.5, filterInputDrive: 0.8, filterSelect: 5, lfoPitchDepth: 0.3, chorusMode: 3, phaserMix: 0.6, delayMix: 0.4,
    });
  });

  it('in the sound: the original with every mod turned up plays exactly as an engine whose mods were never touched', async () => {
    const own = ['cutoff', 'resonance', 'envMod', 'decay', 'normalDecay', 'accent', 'waveform', 'volume', 'oversamplingOrder'];
    const { synth, sent } = makeSynth();
    synth.applyConfig(wild('original'));
    // Attack and glide have no untouched state to compare with, their times are set to the engine's own on both sides.
    const plain = [...sent.filter((m) => own.includes(m.paramId)), ...[['softAttack', 0.25], ['accentSoftAttack', 0.349485], ['delayMix', 0], ['duffingAmount', 0]]
      .map(([paramId, value]) => ({ type: 'setParameter', paramId, value }) as Sent)];
    const original = await render(sent);
    expect(loudest(original)).toBeGreaterThan(0.05);
    expect(apart(original, await render(plain))).toBeLessThan(loudest(original) * 0.001);

    const all = makeSynth();
    all.synth.applyConfig(wild());
    expect(apart(original, await render(all.sent))).toBeGreaterThan(loudest(original) * 0.5);
  }, 60000);
});
