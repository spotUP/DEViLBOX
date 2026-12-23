/**
 * The 8xy sub-effects of ProTracker 4.1, as its player performs them (protracker4-wasm/libpt4/src/replay.c, efx8_set
 * and efx8_tick; the pair blend in voice.c). They exist in songs of up to 8 channels: with 9 or more channels 8xx sets
 * the panning, which the general effect table describes.
 */
import { describeEffectSlot, type EffectCellDescription } from '@/utils/effectCellDescription';
import type { EffectDescription } from '@/utils/ft2EffectDescriptions';

const parameters = (what: string) => `y=${what}, 0 or F=off`;
const TICKS = 'ticks (1-E)';

/** By x of 8xy. */
export const PROTRACKER4_SUB_EFFECTS: Record<number, EffectDescription> = {
  1: { command: '81y', name: 'Play Backwards', description: 'Plays the sounding sample backwards', parameters: 'y=1-E backwards, F=forwards again', tick: 'tick-0', category: 'sample' },
  2: { command: '82y', name: 'Volume Slide Up', description: 'Raises the volume on every tick until it is switched off', parameters: parameters('step (1-E)'), tick: 'tick-N', category: 'volume' },
  3: { command: '83y', name: 'Volume Slide Down', description: 'Lowers the volume on every tick until it is switched off', parameters: parameters('step (1-E)'), tick: 'tick-N', category: 'volume' },
  4: { command: '84y', name: 'Channel Pair Blend', description: 'Blends this channel with its partner four channels away: channels 1 to 4 get quieter, channels 5 to 8 louder', parameters: parameters('blend (1-E)'), tick: 'tick-0', category: 'volume' },
  6: { command: '86y', name: 'Retrigger And Fade', description: 'Starts the sample again at an interval, 4 volume steps quieter each time', parameters: parameters(TICKS), tick: 'tick-N', category: 'timing' },
  7: { command: '87y', name: 'Tremor', description: 'Switches the sound on and off at an interval', parameters: parameters(TICKS), tick: 'tick-N', category: 'volume' },
};

/** The sub-effects a song has; none outside ProTracker 4 and in its songs of 9 or more channels. */
export function proTracker4SubEffects(layout: { formatId?: string; numChannels?: number } | null | undefined): EffectDescription[] | undefined {
  return layout?.formatId === 'pt41' && (layout.numChannels ?? 0) <= 8 ? Object.values(PROTRACKER4_SUB_EFFECTS) : undefined;
}

export function proTracker4DescribeCell(cell: object | undefined, slot: number): EffectCellDescription | null {
  const { effTyp, eff = 0 } = (cell ?? {}) as Record<string, number | undefined>;
  if (slot !== 0 || effTyp !== 8) return describeEffectSlot(cell, slot);
  const x = (eff >> 4) & 15, y = eff & 15;
  const command = `8${x.toString(16).toUpperCase()}${y.toString(16).toUpperCase()}`;
  if (y === 0) return { command, name: 'Background Colour', meaning: 'Sets the background colour of the original tracker. It changes no sound.', value: `Colour ${x}` };
  const effect = PROTRACKER4_SUB_EFFECTS[x];
  if (!effect) return { command, name: 'Unused Command', meaning: 'ProTracker 4 does nothing with this command.', value: '' };
  return { command, name: effect.name, meaning: `${effect.description}.`, value: y === 15 ? 'Off' : `${y}` };
}
