// Sample editor export: IFF 8SVX and raw 8-bit come from OpenMPT's own writers (osl_save_sample8) and must round-trip.
import { expect, it } from 'vitest';
import { parseIFF8SVX, isIFF8SVX } from '@lib/audio/IFF8SVXParser';
import { shimOpenMptScriptTag } from './openMptShim';

const pcm = Int8Array.from({ length: 64 }, (_, i) => ((i * 7) % 256) - 128);

it('IFF 8SVX export round-trips through the 8SVX importer', async () => {
  shimOpenMptScriptTag();
  const { saveSample8 } = await import('@lib/import/wasm/OpenMPTSoundlib');
  const out = await saveSample8(pcm, 16726, 'iff8svx', 16, 48);
  expect(out).toBeTruthy();
  expect(isIFF8SVX(out!)).toBe(true);
  const parsed = parseIFF8SVX(out!);
  expect(Array.from(parsed.pcm)).toEqual(Array.from(pcm));
  expect(parsed.sampleRate).toBe(16726);
  expect(parsed.loopStart).toBe(16);
  expect(parsed.loopEnd).toBe(48);
});

it('raw 8-bit export is the signed PCM bytes as-is', async () => {
  shimOpenMptScriptTag();
  const { saveSample8 } = await import('@lib/import/wasm/OpenMPTSoundlib');
  const out = await saveSample8(pcm, 8363, 'raw8');
  expect(Array.from(new Int8Array(out!))).toEqual(Array.from(pcm));
});
