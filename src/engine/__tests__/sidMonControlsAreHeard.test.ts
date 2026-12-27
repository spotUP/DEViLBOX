/**
 * SidMon and SidMon 1 editor controls that seemed to do nothing. Vibrato depth was a real fault: the voice cut the note
 * number to a whole semitone, so a depth below 32 (one semitone) gave no rise and a full semitone drop. The other controls
 * work, but only beside another setting; each is held here with the setting it needs.
 */
import { describe, expect, it } from 'vitest';
import { exposeHeapTransform, previewRender, previewVoice, renderTicks, risingEdges, FPT } from './keyboardPreviewHarness';
import { serializeSidMonConfig } from '@/engine/sidmon/SidMonSynth';
import { serializeSidMon1Config } from '@/engine/sidmon1/SidMon1Synth';
import { DEFAULT_SIDMON, DEFAULT_SIDMON1 } from '@/types/instrument/defaults';
import type { SidMonConfig, SidMon1Config } from '@/types/instrument';

const sidMon = (c: Partial<SidMonConfig>, ticks = 100) =>
  previewRender('sidmon', 'SidMon', serializeSidMonConfig({ ...DEFAULT_SIDMON, ...c }), 60, ticks, 100, exposeHeapTransform);
const sidMon1 = (c: Partial<SidMon1Config>, ticks = 150) =>
  previewRender('sidmon1', 'SidMon1', serializeSidMon1Config({ ...DEFAULT_SIDMON1, ...c }), 60, ticks, 100, exposeHeapTransform);
const differs = (a: Float32Array, b: Float32Array) => a.some((v, i) => Math.abs(v - b[i]) > 1e-4);

describe('SidMon', { timeout: 60000 }, () => {
  it('vibrato depth 16 bends the note half a semitone up and half a semitone down', async () => {
    // Speed 8: one vibrato step per 8 ticks, 64 steps a cycle, so the top is at tick 128 and the bottom at tick 384.
    const second = (x: Float32Array, middle: number) => risingEdges(x.subarray((middle - 25) * FPT, (middle + 25) * FPT));
    const plain = await sidMon({}, 420);
    const bent = await sidMon({ vibDepth: 16, vibSpeed: 8 }, 420);
    expect(second(plain, 128)).toBeGreaterThan(200);
    expect(Math.abs(second(bent, 128) - second(plain, 128) * 2 ** (0.5 / 12))).toBeLessThan(2);
    expect(Math.abs(second(bent, 384) - second(plain, 384) * 2 ** (-0.5 / 12))).toBeLessThan(2);
  });

  it('a held note follows the vibrato speed', async () => {
    // 63 is the knob's top: the record keeps six bits, so 64 would be depth 0, no vibrato at all.
    const held = async (vibSpeed: number) => {
      const v = await previewVoice('sidmon', 'SidMon', serializeSidMonConfig({ ...DEFAULT_SIDMON, vibDepth: 63, vibSpeed: 1 }), 60, 100, exposeHeapTransform);
      renderTicks(v.proc, 10);
      await v.send({ type: 'loadInstrument', handle: v.handle, buffer: serializeSidMonConfig({ ...DEFAULT_SIDMON, vibDepth: 63, vibSpeed }) });
      return renderTicks(v.proc, 60);
    };
    expect(differs(await held(1), await held(20))).toBe(true);
  });

  it.each<[string, Partial<SidMonConfig>, Partial<SidMonConfig>]>([
    ['vibrato speed, with a depth', { vibDepth: 16, vibSpeed: 1 }, { vibSpeed: 4 }],
    ['vibrato delay, with a depth', { vibDepth: 16, vibSpeed: 1 }, { vibDelay: 20 }],
    ['pulse width, on the pulse wave', { waveform: 2 }, { pulseWidth: 40 }],
    ['arpeggio speed, with an arpeggio', { arpTable: [0, 4, 7, 0, 0, 0, 0, 0], arpSpeed: 2 }, { arpSpeed: 5 }],
    ['resonance, with the filter below 250', { filterCutoff: 100 }, { filterResonance: 10 }],
    ['filter mode, with the filter below 250', { filterCutoff: 100 }, { filterMode: 1 }],
  ])('%s, is heard', async (_name, setting, edit) => {
    expect(differs(await sidMon(setting), await sidMon({ ...setting, ...edit }))).toBe(true);
  });
});

describe('SidMon 1', { timeout: 60000 }, () => {
  const phaseWave = Array.from({ length: 32 }, (_, i) => (i < 16 ? 60 : -60));
  it.each<[string, Partial<SidMon1Config>, Partial<SidMon1Config>]>([
    ['release speed, once the sustain time is over', { sustain: 1 }, { releaseSpeed: 1 }],
    ['release minimum, once the sustain time is over', { sustain: 1 }, { releaseMin: 20 }],
    ['phase speed, with a phase shift and a phase wave', { phaseShift: 1, phaseWave }, { phaseSpeed: 30 }],
  ])('%s, is heard', async (_name, setting, edit) => {
    expect(differs(await sidMon1(setting), await sidMon1({ ...setting, ...edit }))).toBe(true);
  });
});
