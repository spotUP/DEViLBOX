import { SIDECHAIN_KEY_DRUMS } from '@engine/tone/sidechainKey';

/**
 * The choices for a sidechain effect's key (its `sidechainSource`): its own
 * input, the song's drums found by the classifier, or a fixed channel. One
 * list for the master chain card and every sidechain effect editor.
 * `detectedDrumKey` (the channel "Drums (auto)" resolved to, -1 for none)
 * is shown in that option's label when given.
 */
export function sidechainKeyOptions(channelCount: number, channelNames: readonly (string | null | undefined)[], detectedDrumKey?: number | null): { value: string; label: string }[] {
  const drumsLabel = detectedDrumKey == null ? 'Drums (auto)'
    : detectedDrumKey < 0 ? 'Drums (auto): none found'
    : `Drums (auto): CH ${detectedDrumKey + 1}`;
  return [
    { value: '-1', label: 'Own input' },
    { value: String(SIDECHAIN_KEY_DRUMS), label: drumsLabel },
    ...Array.from({ length: channelCount }, (_, i) => {
      const name = channelNames[i]?.trim();
      return {
        value: String(i),
        label: name && !/^(ch|channel)\s*\d+$/i.test(name) ? `CH ${i + 1} ${name}` : `CH ${i + 1}`,
      };
    }),
  ];
}
