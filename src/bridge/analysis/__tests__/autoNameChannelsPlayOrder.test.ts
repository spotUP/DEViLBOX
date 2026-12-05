import { expect, it, vi } from 'vitest';
import { loadCorpusSong } from './classifierCorpus';
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));

// Sleng Teng: channel 3 plays only in a pattern reached late in the order and
// shares the chord instrument with channel 4. Without the play order the namer
// saw channel 3 as empty and left it at the parser default "Channel 3".
// The name is the role word the chip shows: a chord channel is the Skank.
it('auto-names a channel that plays only late in the play order', async () => {
  const { autoNameChannels } = await import('../ChannelNaming');
  const song = await loadCorpusSong('src/__tests__/fixtures/classifier-corpus/slengtengting.mod');
  const lookup = new Map(song.instruments.map((i) => [i.id, i]));
  const renames = autoNameChannels(song.patterns, lookup, song.songPositions ?? []);
  const names = Object.fromEntries(renames.map((r) => [r.index, r.newName]));
  expect(names[2]).toBe('Skank');
  expect(names[3]).toBe('Skank');
});
