// Regression: a loop of 0/0 (SampleConfig "whole sample") reached osl_set_sample_loop as end <= start, so libopenmpt never looped it.
import { expect, it } from 'vitest';
import { shimOpenMptScriptTag } from '@lib/export/__tests__/openMptShim';

it('a 0/0 forward loop loops the whole sample in libopenmpt', async () => {
  shimOpenMptScriptTag();
  const osl = await import('@lib/import/wasm/OpenMPTSoundlib');
  expect(await osl.createNewModule(1, 4, 1)).toBeTruthy();
  try {
    expect(await osl.ensureSampleSlot(1)).toBe(true);
    expect(await osl.setSampleData(1, new Int16Array(1000).fill(1000), 8363, false)).toBe(true);
    expect(await osl.setSampleLoop(1, 0, 0, 'forward')).toBe(true);
    const info = await osl.getSampleInfo(1);
    expect(info.hasLoop).toBe(true);
    expect(info.loopStart).toBe(0);
    expect(info.loopEnd).toBe(1000);
    // Off stays off, with no end filled in.
    expect(await osl.setSampleLoop(1, 0, 0, 'off')).toBe(true);
    expect((await osl.getSampleInfo(1)).hasLoop).toBe(false);
  } finally {
    await osl.destroyModule();
  }
});
