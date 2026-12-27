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
import { getInitialConfig } from '@stores/instrument/presetOps';
import type { FurnaceC64Config, FurnaceConfig, FurnaceMacro, FurnaceSID3Config, FurnaceWaveSynthConfig, SynthType } from '@typedefs/instrument';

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

/** C4 held to the end, on a fresh chip; `beside` is a second instrument that holds G3 on the same chip. */
async function play(synthType: SynthType, change: Partial<FurnaceConfig>, beside?: Partial<FurnaceConfig>): Promise<Float32Array> {
  const furnace: FurnaceConfig = { ...presetFurnace(synthType, {}), ...change };
  const ctx = new OfflineAudioContext(2, RATE * SECONDS, RATE);
  const resumeRender = letEnginesStart(ctx);
  d.setContext(ctx as unknown as AudioContext);
  const synth = new d.Synth(SYNTH_TO_DISPATCH[synthType]);
  synth.setFurnaceInstrumentIndex(513);
  await Promise.race([synth.uploadInstrumentFromConfig(furnace as unknown as Record<string, unknown>, 'Test'), realDelay(8000)]);
  await Promise.race([synth.ready, realDelay(8000)]);
  const second = beside && { synth: new d.Synth(SYNTH_TO_DISPATCH[synthType]), furnace: { ...presetFurnace(synthType, {}), ...beside } as FurnaceConfig };
  if (second) {
    second.synth.setFurnaceInstrumentIndex(514);
    await Promise.race([second.synth.uploadInstrumentFromConfig(second.furnace as unknown as Record<string, unknown>, 'Second'), realDelay(8000)]);
    await Promise.race([second.synth.ready, realDelay(8000)]);
  }
  d.Engine.getInstance().getOrCreateSharedGain()?.connect(ctx.destination);
  void ctx.suspend(NOTE_ON).then(async () => {
    synth.setSongChannel(100, furnace);
    synth.triggerAttack('C4', NOTE_ON, 1);
    if (second) {
      second.synth.setSongChannel(101, second.furnace);
      second.synth.triggerAttack('G3', NOTE_ON, 1);
    }
    await realDelay(20);
    await resumeRender();
  });
  const out = await ctx.startRendering();
  const [l, r] = [out.getChannelData(0), out.getChannelData(1)];
  second?.synth.dispose();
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

describe('an N163 instrument with its own waves', () => {
  it('plays the wave its Wave knob names', async () => {
    const wavetables = [0, 1].map((id) => ({ id, max: 15, data: Array.from({ length: 32 }, (_, i) => (id ? (Math.floor(i / 2) % 2) * 15 : Math.floor(i / 2))) }));
    const n163 = { wave: 0, wavePos: 0, waveLen: 32, waveMode: 3, perChPos: false };
    const first = await play('FurnaceN163', { n163, wavetables }), second = await play('FurnaceN163', { n163: { ...n163, wave: 1 }, wavetables });
    expect(level(first, 0.15, 0.55)).toBeGreaterThan(SILENT_DB);
    expect(level(second, 0.15, 0.55)).toBeGreaterThan(SILENT_DB);
    expect(apart(first, second)).toBeGreaterThan(2);
  }, 60_000);
});

describe('a Game Boy instrument', () => {
  it('starts its hardware envelope at the Envelope Volume', async () => {
    const gb = { envVol: 15, envDir: 0, envLen: 0, soundLen: 64, softEnv: false, alwaysInit: false };
    const loud = level(await play('FurnaceGB', { gb }), 0.15, 0.55), soft = level(await play('FurnaceGB', { gb: { ...gb, envVol: 5 } }), 0.15, 0.55);
    console.info(`[gb] envelope start 15: ${loud.toFixed(1)} dB, 5: ${soft.toFixed(1)} dB`);
    expect(soft).toBeGreaterThan(SILENT_DB);
    expect(loud - soft).toBeGreaterThan(6);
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
    // The old Use Note Map left a tail at -39.7 dB, 27 dB under the note: a silence limit does not see that.
    expect(after).toBeGreaterThan(before - 6);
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

describe('a new SID3 instrument with its factory preset', () => {
  it('is heard to change when the panel changes its waves and envelope', async () => {
    const furnace = getInitialConfig('FurnaceSID3').furnace!;
    const edit = (change: Partial<FurnaceSID3Config>) => play('FurnaceSID3', { ...furnace, sid3: { filters: [], ...furnace.sid3, ...change } as FurnaceSID3Config });
    const saw = await edit({ sawOn: true, specialWaveOn: false }), noSaw = await edit({ sawOn: false, triOn: true, specialWaveOn: false });
    const slow = await edit({ sawOn: true, specialWaveOn: false, a: 180 });
    const row = { saw: level(saw, 0.15, 0.55), wave: apart(saw, noSaw), attack: level(saw, 0.05, 0.1) - level(slow, 0.05, 0.1) };
    console.info(`[sid3 preset] ${JSON.stringify(row)}`);
    expect(row.saw).toBeGreaterThan(SILENT_DB);
    expect(row.wave).toBeGreaterThan(2);
    expect(row.attack).toBeGreaterThan(3);
  }, 60_000);
});

describe('a new Furnace instrument without a preset', () => {
  it.each<SynthType>(['FurnaceSID3', 'FurnaceLynx', 'FurnaceVRC7', 'FurnaceOPLL'])('sounds on %s with the default of its chip', async (synthType) => {
    const db = level(await play(synthType, {}), 0.15, 0.55);
    console.info(`[default] ${synthType} ${db.toFixed(1)} dB`);
    expect(db).toBeGreaterThan(SILENT_DB);
  }, 60_000);

  it.each<SynthType>(['FurnaceOPLL', 'FurnaceVRC7'])('holds a held key on %s', async (synthType) => {
    const furnace = presetFurnace(synthType, {});
    const fade = async (ssg: number) => {
      const out = await play(synthType, { ...furnace, operators: furnace.operators.map((op) => ({ ...op, ssg })) });
      return level(out, 0.1, 0.2) - level(out, 0.45, 0.55);
    };
    const row = { own: await fade(furnace.operators[0].ssg ?? 0), without: await fade(0) };
    console.info(`[held default] ${synthType} ${JSON.stringify(row)}`);
    expect(row.own).toBeLessThan(row.without - 1);
  }, 60_000);
});

describe('controls that need a partner', () => {
  it('Separate Noise Pitch of a SID3 is heard with a noise arpeggio macro, and does nothing alone', async () => {
    const sid3 = { ...presetFurnace('FurnaceSID3', {}).sid3!, sawOn: false, noiseOn: true, s: 255 };
    const noise = (separateNoisePitch: boolean, slots: FurnaceMacro[][] = []) =>
      play('FurnaceSID3', { macros: [], sid3: { ...sid3, separateNoisePitch }, opMacroArrays: [0, 1, 2, 3].map((op) => slots[op] ?? []) });
    const arpeggio = [[], [], [], [macro(0, [24])]], pitch = [[macro(1, [100])]];
    const plain = await noise(false), separate = await noise(true);
    const row = {
      level: level(plain, 0.15, 0.55), alone: apart(plain, separate),
      arpeggio: apart(await noise(false, arpeggio), await noise(true, arpeggio)),
      // sid3.h stores this macro and never uses it, so the editor does not offer it. Offer it when this fails.
      pitch: apart(separate, await noise(true, pitch)),
    };
    console.info(`[sid3 noise] ${JSON.stringify(row)}`);
    expect(row.level).toBeGreaterThan(SILENT_DB);
    expect(row.alone).toBeLessThan(0.5);
    expect(row.arpeggio).toBeGreaterThan(2);
    expect(row.pitch).toBeLessThan(0.5);
  }, 60_000);

  it('Parameter 1 of the phase modulation wave synth is heard when Parameter 2 is above zero', async () => {
    const waves = [0, 1].map((id) => ({ id, max: 15, data: Array.from({ length: 32 }, (_, i) => (id ? i >> 1 : i < 16 ? 15 : 0)) }));
    const ws: FurnaceWaveSynthConfig = { enabled: true, wave1: 0, wave2: 1, rateDivider: 1, effect: 136, oneShot: false, global: false, speed: 7, param1: 4, param2: 200, param3: 0, param4: 0 };
    const slow = await play('FurnaceN163', { wavetables: waves, ws }), fast = await play('FurnaceN163', { wavetables: waves, ws: { ...ws, param1: 64 } });
    console.info(`[wave synth parameter 1] ${apart(slow, fast).toFixed(2)} dB apart`);
    expect(apart(slow, fast)).toBeGreaterThan(1);
  }, 60_000);

  it('Oscillator Sync of a C64 voice is heard when voice 3 sounds, and does nothing alone', async () => {
    const c64: FurnaceC64Config = {
      triOn: false, sawOn: true, pulseOn: false, noiseOn: false, a: 0, d: 0, s: 15, r: 0, duty: 2048, ringMod: false, oscSync: false,
      toFilter: false, initFilter: false, filterCutoff: 0, filterResonance: 0, filterLP: false, filterBP: false, filterHP: false, filterCh3Off: false,
      dutyIsAbs: true, filterIsAbs: true, noTest: false, resetDuty: true,
    };
    const synced = { c64: { ...c64, oscSync: true } }, voice3 = { c64, previewChannel: 2 };
    const alone = apart(await play('FurnaceC64', { c64 }), await play('FurnaceC64', synced));
    const together = apart(await play('FurnaceC64', { c64 }, voice3), await play('FurnaceC64', synced, voice3));
    console.info(`[c64 sync] alone ${alone.toFixed(2)} dB, with voice 3 ${together.toFixed(2)} dB`);
    expect(alone).toBeLessThan(0.5);
    expect(together).toBeGreaterThan(2);
  }, 60_000);
});
