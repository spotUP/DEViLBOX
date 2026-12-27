/**
 * An instrument turned into a synth goes back to its original sample, also after the song was saved as a .dbx and opened
 * again. The file holds that sample as a place in the stored module (projectCompression.ts), not as a copy.
 */
import { expect, it, vi } from 'vitest';
import { compressProject, decompressProject } from '@/lib/projectCompression';
import { createEmptyPattern } from '@/stores/useTrackerStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { savedSongToApply, savedSongToJson } from '../savedSong';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

it('goes back to the original sample after save and reopen', async () => {
  const module = Uint8Array.from({ length: 4000 }, (_, i) => (i * i * 31) >> 4 & 0xff);
  const wav = Buffer.alloc(44 + 2 * 1500);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
  wav.write('data', 36); wav.writeUInt32LE(3000, 40);
  for (let i = 0; i < 1500; i++) wav[44 + 2 * i + 1] = module[2000 + i];
  const url = `data:audio/wav;base64,${wav.toString('base64')}`;
  const base64 = Buffer.from(module).toString('base64');

  const file = compressProject(savedSongToJson({
    metadata: { name: 'riddim', author: '', description: '' }, bpm: 125, patterns: [createEmptyPattern()], patternOrder: [0],
    originalModuleData: { base64, format: 'MOD' },
    instruments: [{
      id: 1, name: 'Bass', type: 'synth', synthType: 'MonoSynth', effects: [], volume: -9, pan: 0, parameters: { sampleUrl: url },
      metadata: { preservedSample: { url, baseNote: 'C3', detune: 0, loop: true, loopStart: 10, loopEnd: 1400 } },
    }],
  }));
  const song = savedSongToApply(JSON.parse(decompressProject(file)));
  expect(song.originalModuleData?.base64).toBe(base64);

  useInstrumentStore.getState().loadInstruments(song.instruments);
  await Promise.resolve(); // the store takes the instruments a microtask later
  useInstrumentStore.getState().revertToSample(1);
  const back = useInstrumentStore.getState().instruments.find((i) => i.id === 1);
  expect(back?.synthType).toBe('Sampler');
  expect(back?.sample).toMatchObject({ url, baseNote: 'C3', loop: true, loopStart: 10, loopEnd: 1400 });
});
