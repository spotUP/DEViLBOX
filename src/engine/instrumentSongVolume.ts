/**
 * The volume of a sample instrument in the notes the song's own engine sounds.
 *
 * ToneEngine never plays a module's own instrument in the song, so its level cannot act there.
 * An engine with isolation slots plays the instrument through a slot of its own, at the slot's gain;
 * Art of Noise takes the volume into its instrument table and uses it from the next note.
 */
import type { InstrumentConfig } from '@/types/instrument';
import { getInstrumentStoreRefOrNull, scheduleWasmEffectRebuild } from '@/stores/storeAccess';
import { ArtOfNoiseEngine } from './artofnoise/ArtOfNoiseEngine';
import { bridgePlaysSampler, levelRest } from './libopenmpt/OpenMPTEditBridge';
import { getChannelRoutedEffectsManager, getPlayingIsolationEngine } from './tone/ChannelRoutedEffects';
import { volumeTrimDb } from './tone/samplePlayerLoop';

type SongInstrument = Pick<InstrumentConfig, 'id' | 'volume' | 'metadata'>;

/** Linear gain between the instrument's volume and the one it loaded with (none for a sample the edit bridge wrote: its level is in the PCM), times what a rendered take needs over a full-scale sample. */
export function songVolumeGain(inst: SongInstrument): number {
  return levelRest(inst.id) * (bridgePlaysSampler(inst.id) ? 1 : Math.pow(10, volumeTrimDb(inst.volume, inst.metadata?.loadedVolume) / 20));
}

export function moveInstrumentSongVolume(inst: SongInstrument): void {
  if (ArtOfNoiseEngine.hasInstance()) ArtOfNoiseEngine.getInstance().setInstrumentVolume(inst.id, inst.volume);
  if (bridgePlaysSampler(inst.id) || !getPlayingIsolationEngine()) return;
  if (!getChannelRoutedEffectsManager()?.updateInstrumentSlotGain(inst.id, songVolumeGain(inst))) scheduleWasmEffectRebuild();
}

/** The edit bridge wrote a rendered take: its slot takes the new gain. Before play there is no slot, and play builds it. */
export function moveLevelRest(instrumentId: number): void {
  const inst = getInstrumentStoreRefOrNull()?.getState().instruments.find((i) => i.id === instrumentId);
  if (!inst || !getPlayingIsolationEngine()) return;
  if (!getChannelRoutedEffectsManager()?.updateInstrumentSlotGain(instrumentId, songVolumeGain(inst))) scheduleWasmEffectRebuild();
}
