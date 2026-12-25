/**
 * Sections of the Furnace editor that did nothing, heard on the real chips through the product synth: the wave synth on
 * the wavetable chips, Use Note Map and Use Wavetable on a SNES instrument with no sample chosen (silence), the volume
 * and arpeggio macros of the VERA, and the filter of the SID3.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { cleanup, fireEvent, render as renderDom, screen } from '@testing-library/react';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '../realWebAudio';
import { SYNTH_TO_DISPATCH } from '@engine/furnace-dispatch/synthPlatforms';
import { presetFurnace } from '@lib/furnace/presetFurnace';
import type { FurnaceConfig, FurnaceMacro, FurnaceSID3Config, FurnaceWaveSynthConfig, SynthType } from '@typedefs/instrument';

type Deps = {
  setContext: typeof import('@/utils/audio-context').setDevilboxAudioContext;
  Synth: typeof import('@engine/furnace-dispatch/FurnaceDispatchSynth').FurnaceDispatchSynth;
  Engine: typeof import('@engine/furnace-dispatch/FurnaceDispatchEngine').FurnaceDispatchEngine;
  SNESPanel: typeof import('@components/instruments/editors/SNESPanels').SNESPanel;
};
let d: Deps;
const RATE = 44100, NOTE_ON = 0.02, SECONDS = 0.7;
const SILENT_DB = -55;

beforeAll(async () => {
  installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch();
  const { FurnaceDispatchEngine: Engine } = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
  (await import('@engine/ToneEngine')).getToneEngine();
  d = {
    Engine,
    setContext: (await import('@/utils/audio-context')).setDevilboxAudioContext,
    Synth: (await import('@engine/furnace-dispatch/FurnaceDispatchSynth')).FurnaceDispatchSynth,
    SNESPanel: (await import('@components/instruments/editors/SNESPanels')).SNESPanel,
  };
}, 120_000);

/** C4 held to the end, on a fresh chip. */
async function play(synthType: SynthType, change: Partial<FurnaceConfig>): Promise<Float32Array> {
  const furnace: FurnaceConfig = { ...presetFurnace(synthType, {}), ...change };
  const ctx = new OfflineAudioContext(2, RATE * SECONDS, RATE);
  const resumeRender = letEnginesStart(ctx);
  d.setContext(ctx as unknown as AudioContext);
  const synth = new d.Synth(SYNTH_TO_DISPATCH[synthType]);
  synth.setFurnaceInstrumentIndex(513);
  await Promise.race([synth.uploadInstrumentFromConfig(furnace as unknown as Record<string, unknown>, 'Test'), realDelay(8000)]);
  await Promise.race([synth.ready, realDelay(8000)]);
  d.Engine.getInstance().getOrCreateSharedGain()?.connect(ctx.destination);
  void ctx.suspend(NOTE_ON).then(async () => {
    synth.setSongChannel(100, furnace);
    synth.triggerAttack('C4', NOTE_ON, 1);
    await realDelay(20);
    await resumeRender();
  });
  const out = await ctx.startRendering();
  const [l, r] = [out.getChannelData(0), out.getChannelData(1)];
  synth.dispose();
  return l.map((v, i) => (v + r[i]) / 2);
}

/** Level in dB of a stretch, without its resting DC level. */
function level(audio: Float32Array, from: number, to: number): number {
  const part = audio.subarray(Math.round(from * RATE), Math.round(to * RATE));
  const mean = part.reduce((a, v) => a + v, 0) / part.length;
  return 10 * Math.log10(part.reduce((a, v) => a + (v - mean) ** 2, 0) / part.length + 1e-12);
}
/** Levels in dB of the first 24 harmonics of C4 in each of eight 50 ms windows, floored 40 dB under the loudest. */
function harmonics(audio: Float32Array): number[] {
  const n = Math.round(RATE * 0.05), levels: number[] = [];
  for (let w = 0; w < 8; w++) {
    const at = Math.round(RATE * 0.15) + w * n;
    for (let h = 1; h <= 24; h++) {
      let re = 0, im = 0;
      for (let i = 0; i < n; i++) {
        const x = audio[at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)), a = (2 * Math.PI * 261.63 * h * i) / RATE;
        re += x * Math.cos(a); im += x * Math.sin(a);
      }
      levels.push(10 * Math.log10(re * re + im * im + 1e-12));
    }
  }
  const top = Math.max(...levels);
  return levels.map((v) => Math.max(-40, v - top));
}
const apart = (a: Float32Array, b: Float32Array): number => {
  const x = harmonics(a), y = harmonics(b);
  return x.reduce((sum, v, i) => sum + Math.abs(v - y[i]), 0) / x.length;
};
const macro = (code: number, data: number[], loop = -1): FurnaceMacro => ({ code, type: 0, data, loop, release: -1, mode: 0 });

describe('the wave synth section', () => {
  const wave = (id: number, max: number, at: (i: number) => number) => ({ id, max, data: Array.from({ length: 32 }, (_, i) => Math.round(at(i) * max)) });
  const WIPE = 129; // two waves
  const ws: FurnaceWaveSynthConfig = { enabled: true, wave1: 0, wave2: 1, rateDivider: 1, effect: WIPE, oneShot: false, global: false, speed: 0, param1: 0, param2: 0, param3: 0, param4: 0 };
  it.each<[SynthType, number]>([['FurnacePCE', 31], ['FurnaceVB', 63], ['FurnaceSWAN', 15], ['FurnaceSCC', 255], ['FurnaceN163', 15]])(
    'changes the sound of %s, from the waves of the instrument', async (synthType, max) => {
      const wavetables = [wave(0, max, (i) => i / 31), wave(1, max, (i) => (Math.floor(i / 2) % 2))];
      const plain = await play(synthType, { wavetables });
      const wiped = await play(synthType, { wavetables, ws });
      const otherFirst = await play(synthType, { wavetables, ws: { ...ws, effect: 0, wave1: 1 } });
      const off = await play(synthType, { wavetables, ws: { ...ws, enabled: false } });
      const row = { plain: level(plain, 0.15, 0.55), wiped: apart(plain, wiped), otherFirst: apart(plain, otherFirst), off: apart(plain, off) };
      console.info(`[wave synth] ${synthType} ${JSON.stringify(row)}`);
      expect(row.plain).toBeGreaterThan(SILENT_DB);
      expect(row.wiped).toBeGreaterThan(2);
      expect(row.otherFirst).toBeGreaterThan(2);
      expect(row.off).toBeLessThan(1);
    }, 60_000);
});

describe('a SNES instrument with no sample chosen', () => {
  it.each(['Use Note Map', 'Use Wavetable'])('still sounds after %s', async (name) => {
    let change: Partial<FurnaceConfig> = {};
    renderDom(createElement(d.SNESPanel, { config: presetFurnace('FurnaceSNES', {}), onChange: (u: Partial<FurnaceConfig>) => { change = u; } }));
    fireEvent.click(screen.getByRole('button', { name }));
    cleanup();
    expect(change.amiga).toBeDefined();
    const before = level(await play('FurnaceSNES', {}), 0.15, 0.55), after = level(await play('FurnaceSNES', change), 0.15, 0.55);
    console.info(`[snes] ${name}: ${before.toFixed(1)} dB before, ${after.toFixed(1)} dB after`);
    expect(before).toBeGreaterThan(SILENT_DB);
    expect(after).toBeGreaterThan(SILENT_DB);
  }, 60_000);
});

describe('a VERA instrument', () => {
  it('follows its volume and arpeggio macros', async () => {
    const plain = await play('FurnaceVERA', {});
    const faded = await play('FurnaceVERA', { macros: [macro(0, [...Array<number>(12).fill(63), 0])] });
    const arpeggio = await play('FurnaceVERA', { macros: [macro(1, [0, 0, 0, 12, 12, 12], 0)] });
    const row = { early: level(faded, 0.05, 0.15), late: level(faded, 0.4, 0.6), plainLate: level(plain, 0.4, 0.6), arpeggio: apart(plain, arpeggio) };
    console.info(`[vera] ${JSON.stringify(row)}`);
    expect(row.early).toBeGreaterThan(SILENT_DB);
    expect(row.plainLate).toBeGreaterThan(SILENT_DB);
    expect(row.late).toBeLessThan(row.early - 20);
    expect(row.arpeggio).toBeGreaterThan(2);
  }, 60_000);
});

describe('a SID3 instrument', () => {
  it('sounds with its own settings, and its filter and wavetable channel are heard', async () => {
    const sid3: FurnaceSID3Config = {
      triOn: false, sawOn: true, pulseOn: false, noiseOn: false, dutyIsAbs: true, a: 0, d: 64, s: 255, sr: 0, r: 0, mixMode: 0, duty: 32768,
      ringMod: false, oscSync: false, phaseMod: false, specialWaveOn: false, oneBitNoise: false, separateNoisePitch: false, doWavetable: false,
      resetDuty: false, phaseModSource: 0, ringModSource: 0, syncSource: 0, specialWave: 0, phaseInv: 0, feedback: 0, filters: [],
    };
    const filter = {
      enabled: true, init: true, absoluteCutoff: false, bindCutoffToNote: false, bindCutoffToNoteDir: false, bindCutoffOnNote: false,
      bindResonanceToNote: false, bindResonanceToNoteDir: false, bindResonanceOnNote: false, cutoff: 1500, resonance: 0, outputVolume: 255,
      distortion: 0, mode: 0x31, filterMatrix: 0, bindCutoffToNoteStrength: 0, bindCutoffToNoteCenter: 0, bindResonanceToNoteStrength: 0, bindResonanceToNoteCenter: 0,
    };
    const saw = await play('FurnaceSID3', { sid3 });
    const triangle = await play('FurnaceSID3', { sid3: { ...sid3, sawOn: false, triOn: true } });
    const filtered = await play('FurnaceSID3', { sid3: { ...sid3, filters: [filter] } });
    const wavetable = await play('FurnaceSID3', { sid3: { ...sid3, doWavetable: true } });
    const row = { saw: level(saw, 0.15, 0.55), triangle: apart(saw, triangle), filtered: apart(saw, filtered), wavetable: level(wavetable, 0.15, 0.55) };
    console.info(`[sid3] ${JSON.stringify(row)}`);
    expect(row.saw).toBeGreaterThan(SILENT_DB);
    expect(row.triangle).toBeGreaterThan(2);
    expect(row.filtered).toBeGreaterThan(2);
    expect(row.wavetable).toBeGreaterThan(SILENT_DB);
  }, 60_000);
});
