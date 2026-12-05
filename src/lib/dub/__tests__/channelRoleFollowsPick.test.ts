/**
 * One role per channel, name follows (owner 2026-12-05): a role pick from the
 * tracker header chip or the Dub Deck dropdown changes the channel name, the
 * chip and the deck value together; user-typed names stay.
 */
import { expect, it, vi } from 'vitest';
import { loadCorpusSong } from '@/bridge/analysis/__tests__/classifierCorpus';
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {}, results: new Map() }) },
}));
vi.mock('@/stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {}, results: new Map() }) },
}));

it('a role pick renames the channel and the chip and deck read the same role', async () => {
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
  const { useMixerStore } = await import('@/stores/useMixerStore');
  const { classifySongRoles } = await import('@/bridge/analysis/ChannelNaming');
  const { channelRoleLabel, DUB_ROLE_OPTIONS } = await import('@/components/dub/channelRoleLabels');
  const { setChannelRole } = await import('../channelRole');

  const song = await loadCorpusSong('src/__tests__/fixtures/classifier-corpus/slengtengting.mod');
  useInstrumentStore.setState({ instruments: song.instruments });
  useTrackerStore.setState({ patterns: song.patterns, patternOrder: song.songPositions ?? [] });
  useMixerStore.getState().resetDubRoles();
  useTrackerStore.getState().autoNameChannels();

  const names = () => useTrackerStore.getState().patterns[0].channels.slice(0, 4).map(c => c.name);
  const auto = classifySongRoles(song.patterns, new Map(song.instruments.map(i => [i.id, i])), song.songPositions ?? []);
  const chip = (ch: number) => channelRoleLabel(useMixerStore.getState().channels[ch].dubRole, auto[ch]);
  const deckValue = (ch: number) => useMixerStore.getState().channels[ch].dubRole ?? '';
  const deckText = (ch: number) => DUB_ROLE_OPTIONS.find(o => o.value === deckValue(ch))?.label ?? channelRoleLabel(null, auto[ch]);

  expect(names()).toEqual(['Snare', 'Sub Bass', 'Chords 1', 'Chords 2']);
  expect([0, 1, 2, 3].map(chip)).toEqual(['Drums', 'Bass', 'Skank', 'Skank']);

  setChannelRole(3, 'lead');
  expect(names()).toEqual(['Snare', 'Sub Bass', 'Chords', 'Lead']);
  expect(chip(3)).toBe('Lead');
  expect(deckValue(3)).toBe('lead');
  expect(deckText(3)).toBe(chip(3));

  // Picking the role the classifier already gives keeps the auto name.
  setChannelRole(2, 'skank');
  expect(names()[2]).toBe('Chords');
  expect(chip(2)).toBe('Skank');

  // Back to auto restores the auto names.
  setChannelRole(3, null);
  setChannelRole(2, null);
  expect(names()).toEqual(['Snare', 'Sub Bass', 'Chords 1', 'Chords 2']);
  expect(deckText(3)).toBe(chip(3));

  // A user-typed name stays through a pick.
  useTrackerStore.getState().updateChannelName(1, 'My Dub Bass');
  setChannelRole(1, 'lead');
  expect(names()[1]).toBe('My Dub Bass');
  expect(chip(1)).toBe('Lead');
});
