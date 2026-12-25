/**
 * Many Furnace presets were a name and nothing else: every one of a chip's presets played the chip's bare beep.
 * Each preset of both tables is rendered on its real chip, on the channel a key plays, and must sound, must differ in
 * tone from its chip's other presets, and must sit at about their loudness. FM banks are exempt from the loudness check: their levels are printed, not judged.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio, letEnginesStart, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '../realWebAudio';
import { SYNTH_TO_DISPATCH } from '@engine/furnace-dispatch/synthPlatforms';
import { presetFurnace } from '@lib/furnace/presetFurnace';
import { createElement, type ReactElement } from 'react';
import { cleanup, fireEvent, render as renderDom } from '@testing-library/react';
import { FURNACE_PRESETS } from '@constants/furnacePresets';
import { FURNACE_CHIP_PRESETS } from '@constants/furnaceChipPresets';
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

async function render(preset: Preset, furnace = presetFurnace(preset.synthType!, (preset.furnace ?? {}) as Parameters<typeof presetFurnace>[1]), before?: Record<string, unknown>): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(2, RATE * SECONDS, RATE);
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
  for (const [at, act] of [
    [NOTE_ON, () => { synth.setSongChannel(100, furnace); synth.triggerAttack('C4', NOTE_ON, 1); }],
    [NOTE_OFF, () => synth.triggerRelease('C4', NOTE_OFF)],
  ] as [number, () => void][]) {
    void ctx.suspend(at).then(async () => { act(); await realDelay(20); await resumeRender(); });
  }
  const out = await ctx.startRendering();
  const [l, r] = [out.getChannelData(0), out.getChannelData(1)];
  synth.dispose();
  return l.map((v, i) => (v + r[i]) / 2);
}

/** Energy in dB of the loudest 50 ms, without the DC level an unsigned chip leaves. */
function loudness(audio: Float32Array): number {
  const n = Math.round(RATE * 0.05);
  let top = 0;
  for (let at = 0; at + n <= audio.length; at += n >> 1) {
    const part = audio.subarray(at, at + n);
    const mean = part.reduce((a, v) => a + v, 0) / n;
    top = Math.max(top, part.reduce((a, v) => a + (v - mean) ** 2, 0) / n);
  }
  return 10 * Math.log10(top + 1e-12);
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

const FM_CHIPS = new Set(['Furnace', 'FurnaceOPN', 'FurnaceOPM', 'FurnaceOPL', 'FurnaceOPLL', 'FurnaceOPNB', 'FurnaceOPNBB']);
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

describe('the presets of each Furnace chip', () => {
  const report: string[] = [];
  afterAll(() => console.info(report.join('\n')));

  it.each([...byChip])('%s: every preset sounds, has its own tone and fits its neighbours in level', async (chip, presets) => {
    const rows: { name: string; level: number; tone: number[] }[] = [];
    for (const p of presets) {
      const audio = await render(p);
      rows.push({ name: p.name ?? '', level: loudness(audio), tone: toneOf(audio) });
    }
    const levels = rows.map((r) => r.level).sort((a, b) => a - b);
    const middle = (levels[(levels.length - 1) >> 1] + levels[levels.length >> 1]) / 2;
    const problems: string[] = [];
    rows.forEach((r, i) => {
      const near = rows.map((o, j) => ({ name: o.name, gap: i === j ? Infinity : apart(r.tone, o.tone) })).sort((a, b) => a.gap - b.gap)[0];
      report.push(`ROW ${chip} | ${r.name} | ${r.level.toFixed(1)} dB (${(r.level - middle).toFixed(1)}) | nearest ${near.gap.toFixed(2)} ${near.name}`);
      if (!(r.level > -55)) problems.push(`${r.name} is silent`);
      // An FM bank's drums and slow pads lie further apart, each set by its own operators.
      else if (!FM_CHIPS.has(chip) && Math.abs(r.level - middle) > 6) problems.push(`${r.name} is ${(r.level - middle).toFixed(1)} dB from its chip's middle`);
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
