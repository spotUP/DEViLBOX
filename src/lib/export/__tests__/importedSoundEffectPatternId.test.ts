/** Undo and a shared session find a pattern by its id, so an imported sound effect must not repeat one of the song. */
import { expect, it, vi } from 'vitest';
import { createEmptyPattern } from '@/stores/useTrackerStore';
import { importSFX } from '../exporters';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

it('a sound effect imported twice into the song it was saved from gives three patterns with three ids', async () => {
  const pattern = createEmptyPattern(4, 1);
  const text = JSON.stringify({ format: 'devilbox-sfx', version: '1.0.0', name: 'a', instrument: { id: 1, name: 'a', synthType: 'Synth' }, pattern, bpm: 125 });
  const [one, two] = [await importSFX(new File([text], 'a.sfx.json')), await importSFX(new File([text], 'a.sfx.json'))];
  expect(new Set([pattern.id, one!.pattern.id, two!.pattern.id]).size).toBe(3);
  expect({ ...one!.pattern, id: '' }).toEqual({ ...JSON.parse(JSON.stringify(pattern)), id: '' });
});
