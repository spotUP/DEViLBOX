/**
 * KLYS-BUZZ-RETRIGGER: a buzz (YM envelope) instrument keyed on while the channel's envelope is still in RELEASE
 * (note-off and note-on in the same block, or a previous instrument's release tail) must restart its envelope.
 * Before the fix in cyd_enable_gate (klystrack-wasm/common/cyd.c) the envelope stayed in RELEASE, the next cycle
 * set DONE and cleared the gate, and the retriggered note was silent. Real worklet + WASM.
 */
import { describe, it, expect } from 'vitest';
import { KLYS_PRESETS } from '@constants/klysPresets';
import { klysInstrumentToEngine } from '@/engine/klystrack/klysSongData';
import { loadKlysWorklet, rmsOf, SAMPLE_RATE } from './klysPresetRender';
import { stereoOutputs } from './workletHarness';

describe('klystrack buzz retrigger', () => {
  it('a buzz note retriggered right after its release sounds', { timeout: 120_000 }, async () => {
    const preset = KLYS_PRESETS.find((p) => p.name === 'Buzz Bass')!;
    const { packKlysInstrument } = await import('@/engine/klystrack/KlysEngine');
    const w = await loadKlysWorklet();
    const out = stereoOutputs(1);
    const render = (seconds: number): Float32Array => {
      const blocks = Math.ceil((seconds * SAMPLE_RATE) / 128);
      const mono = new Float32Array(blocks * 128);
      for (let b = 0; b < blocks; b++) {
        w.proc.process([], out);
        for (let k = 0; k < 128; k++) mono[b * 128 + k] = (out[0][0][k] + out[0][1][k]) / 2;
      }
      return mono;
    };

    await w.send({ type: 'setInstrumentData', idx: 1, data: packKlysInstrument(klysInstrumentToEngine(preset.instrument)).buffer });
    await w.send({ type: 'previewNoteOn', inst: 1, note: preset.note });
    const first = render(0.4);
    // Release and key on again with no render in between: the envelope is still in RELEASE.
    await w.send({ type: 'previewNoteOff' });
    await w.send({ type: 'previewNoteOn', inst: 1, note: preset.note });
    const second = render(0.6);
    await w.send({ type: 'previewNoteOff' });

    const firstRms = rmsOf(first, 0.1, 0.4);
    const secondRms = rmsOf(second, 0.1, 0.6);
    expect(firstRms).toBeGreaterThan(0.01);
    expect(secondRms).toBeGreaterThan(firstRms * 0.5);
  });
});
