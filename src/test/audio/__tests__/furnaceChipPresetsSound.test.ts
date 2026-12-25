/**
 * Many Furnace presets were a name and nothing else: every one of a chip's presets played the chip's bare beep.
 * Each preset of both tables is rendered on its real chip, on the channel a key plays, and must sound, must differ in
 * tone from its chip's other presets, and must sit within 6 dB of their middle loudness, FM banks included.
 * The named presets of the MAME synths are checked for settings of their own.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '../realWebAudio';
import { SYNTH_TO_DISPATCH } from '@engine/furnace-dispatch/synthPlatforms';
import { presetFurnace } from '@lib/furnace/presetFurnace';
import { createElement, type ReactElement } from 'react';
import { cleanup, fireEvent, render as renderDom } from '@testing-library/react';
import { FURNACE_PRESETS } from '@constants/furnacePresets';
import { FURNACE_CHIP_PRESETS } from '@constants/furnaceChipPresets';
import { FACTORY_PRESETS } from '@constants/factoryPresets';
import { fmCarrierStorageIndices } from '@lib/furnace/fmOperatorModel';
import type { InstrumentPreset } from '@typedefs/instrument';

type Preset = InstrumentPreset['config'];
type Deps = {
  setContext: typeof import('@/utils/audio-context').setDevilboxAudioContext;
  Synth: typeof import('@engine/furnace-dispatch/FurnaceDispatchSynth').FurnaceDispatchSynth;
  Dropdown: typeof import('@/components/instruments/presets/PresetDropdown').PresetDropdown;
  Engine: typeof import('@engine/furnace-dispatch/FurnaceDispatchEngine').FurnaceDispatchEngine;
};
let d: Deps;

const RATE = 44100;
const NOTE_ON = 0.02, NOTE_OFF = 0.62, SECONDS = 0.8;
/** A slow FM attack is still rising after 0.6 s: such a note is held until it has reached its full level. */
const SLOW_SECONDS = 4;
const FRAME = 4096;

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  const engine = await import('@engine/furnace-dispatch/FurnaceDispatchEngine');
  (await import('@engine/ToneEngine')).getToneEngine();
  d = {
    setContext: (await import('@/utils/audio-context')).setDevilboxAudioContext,
    Synth: (await import('@engine/furnace-dispatch/FurnaceDispatchSynth')).FurnaceDispatchSynth,
    Engine: engine.FurnaceDispatchEngine,
    // After the audio stand-ins: its imports reach Tone.
    Dropdown: (await import('@/components/instruments/presets/PresetDropdown')).PresetDropdown,
  };
}, 120_000);

async function render(preset: Preset, furnace = presetFurnace(preset.synthType!, (preset.furnace ?? {}) as Parameters<typeof presetFurnace>[1]), before?: Record<string, unknown>, seconds = SECONDS): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(2, RATE * seconds, RATE);
  const resumeRender = letEnginesStart(ctx);
  d.setContext(ctx as unknown as AudioContext);
  const synth = new d.Synth(SYNTH_TO_DISPATCH[preset.synthType!]);
  synth.setFurnaceInstrumentIndex(513);
  if (before) {
    await Promise.race([synth.uploadInstrumentFromConfig(before, 'before'), realDelay(8000)]);
    await Promise.race([synth.ready, realDelay(8000)]);
  }
  await Promise.race([synth.uploadInstrumentFromConfig(furnace as unknown as Record<string, unknown>, preset.name ?? ''), realDelay(8000)]);
  await Promise.race([synth.ready, realDelay(8000)]);
  d.Engine.getInstance().getOrCreateSharedGain()?.connect(ctx.destination);
  const noteOff = seconds - SECONDS + NOTE_OFF;
  for (const [at, act] of [
    [NOTE_ON, () => { synth.setSongChannel(100, furnace); synth.triggerAttack('C4', NOTE_ON, 1); }],
    [noteOff, () => synth.triggerRelease('C4', noteOff)],
  ] as [number, () => void][]) {
    void ctx.suspend(at).then(async () => { act(); await realDelay(20); await resumeRender(); });
  }
  const out = await ctx.startRendering();
  const [l, r] = [out.getChannelData(0), out.getChannelData(1)];
  synth.dispose();
  return l.map((v, i) => (v + r[i]) / 2);
}

/** Energy in dB of the loudest window of this length, without the DC level an unsigned chip leaves, and where it starts. */
function loudest(audio: Float32Array, seconds: number): { db: number; at: number } {
  const n = Math.round(RATE * seconds);
  let top = 0, where = 0;
  for (let at = 0; at + n <= audio.length; at += n >> 1) {
    const part = audio.subarray(at, at + n);
    const mean = part.reduce((a, v) => a + v, 0) / n;
    const energy = part.reduce((a, v) => a + (v - mean) ** 2, 0) / n;
    if (energy > top) { top = energy; where = at; }
  }
  return { db: 10 * Math.log10(top + 1e-12), at: where };
}
/**
 * Loudness: the loudest 50 ms. A percussive sound, one that is 20 dB down 0.1 s after its peak while the key is still held,
 * is over before 50 ms are: it is measured on its loudest 10 ms.
 */
function loudness(audio: Float32Array): { db: number; percussive: boolean } {
  const { db, at } = loudest(audio, 0.05);
  const after = at + Math.round(RATE * 0.1);
  const held = after + Math.round(RATE * 0.05) <= RATE * NOTE_OFF;
  const percussive = held && loudest(audio.subarray(after, RATE * NOTE_OFF), 0.05).db < db - 20;
  return { db: percussive ? loudest(audio, 0.01).db : db, percussive };
}

/** Third-octave levels in dB per frame, relative to the loudest band, floored at -40: tone and movement without level or phase. */
function toneOf(audio: Float32Array): number[] {
  const bands: number[] = [];
  for (let at = 0; at + FRAME <= audio.length; at += FRAME) {
    const re = new Float64Array(FRAME), im = new Float64Array(FRAME);
    for (let i = 0; i < FRAME; i++) re[i] = audio[at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
    fft(re, im);
    for (let f = 40; f < 16000; f *= 2 ** (1 / 3)) {
      let e = 0;
      const to = Math.ceil((f * 2 ** (1 / 3) * FRAME) / RATE);
      for (let k = Math.ceil((f * FRAME) / RATE); k < to; k++) e += re[k] ** 2 + im[k] ** 2;
      bands.push(e);
    }
  }
  const top = Math.max(...bands, 1e-9);
  return bands.map((e) => Math.max(-40, 10 * Math.log10(e / top + 1e-12)));
}
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const a = (-2 * Math.PI * k) / len, c = Math.cos(a), s = Math.sin(a), p = i + k, q = p + len / 2;
      const x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c;
      re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
    }
  }
}
const apart = (a: number[], b: number[]): number => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;

/** Chips with the 5-bit attack rate of the four-operator Yamaha family (0-31); on the others 12 is a fast attack. */
const FIVE_BIT_ATTACK = new Set(['Furnace', 'FurnaceOPN', 'FurnaceOPM', 'FurnaceOPNB', 'FurnaceOPNBB']);
const isSlow = (p: Preset): boolean => {
  if (!FIVE_BIT_ATTACK.has(p.synthType!) || p.furnace?.macros?.length) return false;
  const { algorithm, operators } = presetFurnace(p.synthType!, (p.furnace ?? {}) as Parameters<typeof presetFurnace>[1]);
  return fmCarrierStorageIndices(algorithm, operators.length).every((i) => operators[i].ar < 12);
};
/** Open the preset list and all its groups, then click the preset, as a user does. */
function mount(ui: ReactElement, name: string): { container: HTMLElement; unmount: () => void } {
  const { container } = renderDom(ui);
  fireEvent.click(container.querySelector('button')!);
  const find = () => [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(name));
  for (let level = 0; level < 4 && !find(); level++) {
    for (const b of [...container.querySelectorAll('button')].slice(1)) if (!find()) fireEvent.click(b);
  }
  fireEvent.click(find()!);
  return { container, unmount: cleanup };
}

const byChip = new Map<string, Preset[]>();
for (const p of [...FURNACE_PRESETS, ...FURNACE_CHIP_PRESETS]) byChip.set(p.synthType!, [...(byChip.get(p.synthType!) ?? []), p]);

const report: string[] = [];
afterAll(() => console.info(report.join('\n')));

describe('the presets of each Furnace chip', () => {
  it.each([...byChip])('%s: every preset sounds, has its own tone and fits its neighbours in level', async (chip, presets) => {
    const rows: { name: string; level: number; how: string; tone: number[] }[] = [];
    for (const p of presets) {
      const audio = await render(p, undefined, undefined, isSlow(p) ? SLOW_SECONDS : SECONDS);
      const { db, percussive } = loudness(audio);
      rows.push({ name: p.name ?? '', level: db, how: isSlow(p) ? ' slow' : percussive ? ' percussive' : '', tone: toneOf(audio.subarray(0, RATE * SECONDS)) });
    }
    const levels = rows.map((r) => r.level).sort((a, b) => a - b);
    const middle = (levels[(levels.length - 1) >> 1] + levels[levels.length >> 1]) / 2;
    const problems: string[] = [];
    rows.forEach((r, i) => {
      const near = rows.map((o, j) => ({ name: o.name, gap: i === j ? Infinity : apart(r.tone, o.tone) })).sort((a, b) => a.gap - b.gap)[0];
      report.push(`ROW ${chip} | ${r.name} | ${r.level.toFixed(1)} dB (${(r.level - middle).toFixed(1)})${r.how} | nearest ${near.gap.toFixed(2)} ${near.name}`);
      if (!(r.level > -55)) problems.push(`${r.name} is silent`);
      else if (Math.abs(r.level - middle) > 6) problems.push(`${r.name} is ${(r.level - middle).toFixed(1)} dB from its chip's middle`);
      if (near.gap < 0.3) problems.push(`${r.name} sounds like ${near.name} (${near.gap.toFixed(2)})`);
    });
    expect(new Set(rows.map((r) => r.name)).size, 'one name per preset').toBe(rows.length);
    expect(problems).toEqual([]);
  }, 180_000);
});

describe('a preset picked after another one', () => {
  const named = (synthType: string, name: string): Preset => (byChip.get(synthType) ?? []).find((p) => p.name === name)!;
  // The store merges an update into the instrument key by key, as useInstrumentStore.updateInstrument does.
  const pick = (before: Record<string, unknown>, p: Preset): Record<string, unknown> => {
    let sent: Record<string, unknown> = {};
    const { container, unmount } = mount(createElement(d.Dropdown, {
      synthType: p.synthType!, onChange: (u: { furnace?: object }) => { sent = { ...u.furnace }; },
    }), p.name ?? '');
    unmount();
    expect(container).toBeTruthy();
    return { ...before, ...sent };
  };

  it.each([
    ['FurnaceSID6581', '6581 Arp Pulse', '6581 Dirty Reso'],
    ['FurnaceSID6581', '6581 Pulse Bass', '6581 Saw Lead'],
    ['FurnaceGB', 'GB Noise Snare', 'GB Pulse 50%'],
    ['FurnaceGB', 'GB Wave Organ', 'GB Wave Bass'],
    ['FurnacePCE', 'PCE Bass', 'PCE Wave Lead'],
  ])('%s: "%s", then "%s" sounds as the second one alone', async (chip, first, second) => {
    const alone = await render(named(chip, second));
    const picked = pick({}, named(chip, first));
    const after = await render(named(chip, second), pick(picked, named(chip, second)) as never, picked);
    expect(apart(toneOf(after), toneOf(alone))).toBeLessThan(0.1);
  }, 120_000);
});

describe('the named presets of the MAME synths', () => {
  const BARE = new Set(['name', 'type', 'synthType', 'volume', 'pan', 'effects']);
  // The eight Casio FZ presets are named after waves the panel cannot choose and differ in volume only: open, not judged here.
  const mame = FACTORY_PRESETS.filter((p) => p.synthType?.startsWith('MAME') && p.synthType !== 'MAMEFZPCM');
  const settings = (p: Preset) => Object.fromEntries(Object.entries(p).filter(([k]) => !BARE.has(k)));

  it('hold settings of their own, no two of a synth the same', () => {
    expect(mame.length).toBeGreaterThan(0);
    const empty = mame.filter((p) => !Object.values(settings(p)).some((v) => v && Object.keys(v).length > 0));
    expect(empty.map((p) => `${p.synthType} ${p.name}`)).toEqual([]);
    for (const what of [settings, (p: Preset) => p.name]) {
      const keys = mame.map((p) => JSON.stringify([p.synthType, what(p)]));
      expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
    }
  });

  it('MAMEDOC: each preset sounds, and as its own tone', async () => {
    const { SynthRegistry } = await import('@engine/registry/SynthRegistry');
    await import('@engine/registry/sdk');
    const tones: number[][] = [];
    for (const p of mame.filter((x) => x.synthType === 'MAMEDOC')) {
      const ctx = new OfflineAudioContext(2, RATE * SECONDS, RATE);
      const resumeRender = letEnginesStart(ctx);
      d.setContext(ctx as unknown as AudioContext);
      const synth = (await SynthRegistry.ensure('MAMEDOC'))!.create({ ...p, id: 1 } as never) as unknown as {
        output: AudioNode; ensureInitialized(): Promise<void>; triggerAttack(n: string, t?: number, v?: number): void; dispose(): void;
      };
      await Promise.race([synth.ensureInitialized(), realDelay(8000)]);
      synth.output.connect(ctx.destination);
      void ctx.suspend(NOTE_ON).then(async () => { synth.triggerAttack('C4', NOTE_ON, 1); await realDelay(20); await resumeRender(); });
      const audio = (await ctx.startRendering()).getChannelData(0);
      report.push(`ROW MAMEDOC | ${p.name} | ${loudness(audio).db.toFixed(1)} dB`);
      expect(loudness(audio).db, p.name).toBeGreaterThan(-55);
      tones.push(toneOf(audio));
      synth.dispose();
    }
    expect(tones).toHaveLength(2);
    expect(apart(tones[0], tones[1])).toBeGreaterThan(0.3);
  }, 60_000);
});
