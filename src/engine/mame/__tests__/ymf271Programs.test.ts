// @vitest-environment node
/**
 * YMF271: "its 8 presets do nothing". The chip has no built-in programs, so a preset stored only its number. Each
 * program is now a set of register values; this plays C-4 through the shipped wasm and compares spectrum and envelope.
 * The second case holds the Votrax preset names against the phoneme table of the chip's own source.
 */
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ connect: () => {}, gain: { value: 1 } }) }),
}));

import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { YMF271Synth } from '@engine/ymf271/YMF271Synth';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { MAME_CHIP_PRESETS } from '@/constants/mameChipPresets';
import type { InstrumentConfig } from '@typedefs/instrument';

const RATE = 48000;
const C4 = 261.626;
const SLOT = RATE / 10;
const db = (x: number, floor: number) => Math.max(floor, 20 * Math.log10(x + 1e-9));
const rms = (s: Float32Array) => Math.sqrt(s.reduce((a, x) => a + x * x, 0) / s.length);

function harmonic(s: Float32Array, n: number): number {
  let re = 0, im = 0;
  for (let i = 0; i < s.length; i++) {
    const w = s[i] * (1 - Math.cos((2 * Math.PI * i) / s.length));
    re += w * Math.cos((2 * Math.PI * n * C4 * i) / RATE);
    im += w * Math.sin((2 * Math.PI * n * C4 * i) / RATE);
  }
  return Math.hypot(re, im) / s.length;
}

/** C-4 held for 1 s, then 0.5 s of release, with the parameters a preset stores */
async function play(parameters: InstrumentConfig['parameters']) {
  const { proc, send } = await startWorklet('mame', 'YMF271', (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'));
  const synth = Object.assign(new YMF271Synth(), {
    _isReady: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m as Parameters<typeof send>[0]); } } },
  });
  applyChipParameters(synth as unknown as Parameters<typeof applyChipParameters>[0], { synthType: 'MAMEYMF271', parameters } as InstrumentConfig);
  synth.triggerAttack(60, 0, 1);
  const s = new Float32Array(RATE * 1.5);
  for (let at = 0; at + 128 <= s.length; at += 128) {
    if (at === RATE) {
      (synth as unknown as { heldNotes: Map<number, { wallTime: number }> }).heldNotes.forEach((h) => { h.wallTime = 0; });
      synth.triggerRelease();
    }
    const out = stereoOutputs(1);
    proc.process([], out);
    s.set(out[0][0], at);
  }
  const slots = Array.from({ length: 15 }, (_, i) => rms(s.subarray(i * SLOT, (i + 1) * SLOT)));
  const early = s.subarray(SLOT * 2, SLOT * 5);
  const harmonics = Array.from({ length: 17 }, (_, n) => harmonic(early, n));
  const top = Math.max(...harmonics.slice(1));
  return {
    peak: s.reduce((m, x) => Math.max(m, Math.abs(x)), 0),
    dc: db(harmonics[0] / 2 / top, -99),
    envelope: slots.map((x) => db(x / Math.max(...slots), -40)),
    spectrum: harmonics.slice(1).map((x) => db(x / top, -60)),
  };
}
const apart = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / a.length;

it('YMF271: every preset has a sound of its own, neither silent nor at full scale', { timeout: 300_000 }, async () => {
  vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
  const { presetNames, presetCount } = CHIP_SYNTH_DEFS.MAMEYMF271;
  expect(RATE % 128).toBe(0);
  const sounds = [];
  for (let program = 0; program < presetCount; program++) {
    const preset = MAME_CHIP_PRESETS.find((p) => (p as InstrumentConfig).synthType === 'MAMEYMF271' && (p as InstrumentConfig).parameters?._program === program) as InstrumentConfig;
    sounds.push({ name: presetNames![program], ...(await play(preset.parameters)) });
  }
  const wrong: string[] = [];
  let nearest = [99, 99];
  for (const [i, a] of sounds.entries()) {
    if (!(a.peak > 0.1 && a.peak < 0.9)) wrong.push(`${a.name}: peak ${a.peak.toFixed(3)}`);
    if (a.dc > -30) wrong.push(`${a.name}: direct current ${a.dc.toFixed(0)} dB`);
    for (const b of sounds.slice(i + 1)) {
      const spectrum = apart(a.spectrum, b.spectrum);
      const envelope = apart(a.envelope, b.envelope);
      nearest = [Math.min(nearest[0], spectrum), Math.min(nearest[1], envelope)];
      if (spectrum < 3 || envelope < 1.5) wrong.push(`${a.name} and ${b.name}: spectrum ${spectrum.toFixed(1)} dB, envelope ${envelope.toFixed(1)} dB apart`);
    }
  }
  expect(wrong).toEqual([]);
});

it('Votrax: every preset has the name of the phoneme it speaks', () => {
  const source = readFileSync('wasm/chip-players/mame-wasm/votrax/VotraxSynth.cpp', 'utf8');
  const table = [...source.slice(source.indexOf('PHONEME_NAMES')).split('}')[0].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  expect(table).toHaveLength(64);
  const { presetNames, presetCount } = CHIP_SYNTH_DEFS.MAMEVotrax;
  expect(presetNames).toEqual(table.slice(0, presetCount));
});
