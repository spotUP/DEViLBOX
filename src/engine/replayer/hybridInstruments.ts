/**
 * Which instruments hybrid playback fires through ToneEngine.
 *
 * When a whole-song engine drives playback (libopenmpt, UADE, Hively, the
 * Furnace WASM sequencer…), its position callbacks also fire ToneEngine notes
 * for "replaced" instruments — ones the user swapped for a DEViLBOX synth —
 * so the swapped sound plays over the engine's own. Anything the engine
 * already plays must NOT be in that set, or every note is played twice.
 *
 * The Furnace sequencer was missing from this rule: its instruments are
 * FurnaceOPN, FurnacePSG and the like, not Sampler/Player and not a known
 * whole-player type, so every instrument of every Furnace song counted as
 * replaced. Each note then went out twice — once from the sequencer and once
 * through the instrument's own synth, with a forced instrument, full volume
 * and its own pitch rounding — on the same chip channel: detuned, retriggered,
 * one voice apparently broken.
 */
import { moduleIns2Of } from '@engine/furnace-dispatch/ins2Uploads';
import type { InstrumentConfig } from '@typedefs/instrument';

/** Synth types a whole-song player drives internally through its own engine. */
export const NATIVE_WHOLE_PLAYER_TYPES: ReadonlySet<string> = new Set([
  'HivelySynth', 'UADESynth', 'UADEEditableSynth', 'SymphonieSynth',
  'MusicLineSynth', 'JamCrackerSynth', 'MaxTraxSynth', 'PreTrackerSynth', 'FuturePlayerSynth',
  'TFMXSynth', 'FCSynth', 'C64SID',
  // OPL3: AdPlug streaming player handles audio when adplugFileData is present.
  // The replayer displays patterns and follows position — same as UADE editable.
  'OPL3',
  // WASM player-pool synths — each has a fixed-size pool, must dedup
  'SoundMonSynth', 'SidMonSynth', 'SidMon1Synth', 'DigMugSynth',
  'FredSynth', 'OctaMEDSynth',
  'HippelCoSoSynth', 'RobHubbardSynth', 'SteveTurnerSynth', 'HippelStSynth',
  'DavidWhittakerSynth', 'SonicArrangerSynth',
  'InStereo2Synth', 'InStereo1Synth', 'StartrekkerAMSynth',
  'DeltaMusic1Synth', 'DeltaMusic2Synth',
  // JayTrax: the JXS WASM replayer plays the module; JxsSynth is the keyboard voice only
  'JxsSynth',
  // ProTrekkr: the ProTrekkr WASM replayer plays the song; ProTrekkrSynth is the keyboard voice only
  'ProTrekkrSynth',
]);

/**
 * Is this instrument one hybrid playback must fire itself?
 *
 * `furnaceSequencer` — the song is played by the Furnace WASM sequencer
 * (it carries `furnaceNative`). The sequencer plays every instrument that
 * still carries its module's INS2; one the user swapped for another synth
 * no longer does, and stays hybrid.
 */
export function isReplacedInstrument(inst: InstrumentConfig, furnaceSequencer: boolean): boolean {
  if (inst.synthType === 'Sampler' || inst.synthType === 'Player') return false;
  if (NATIVE_WHOLE_PLAYER_TYPES.has(inst.synthType || '')) return false;
  if (furnaceSequencer && moduleIns2Of(inst) !== null) return false;
  // A module of a loaded .sunvox song: the SunVox player plays it. The same synth in another song stays hybrid.
  if (inst.synthType === 'SunVoxModular' && inst.sunvox?.isSong === true) return false;
  return true;
}

/**
 * Synths whose note velocity carries the tracker note volume: SoundFont and SFZ players, whose
 * instrument files map velocity to a level curve, filter and sample layers. A lane gain would
 * skip all three (every General MIDI chord then played at full velocity).
 * DUB-1 (Fm1Dub): each instrument is a whole engine whose echo, plate and cloud ring on past the
 * note; a lane gain stepped at each note-on jumps that tail and clicks. The velocity scales only
 * the new voice, as in the machine. AMB-1 (Fm1Amb) likewise: its echo and reverb ring past the note,
 * and the velocity sets the engine's output gain.
 */
export const NOTE_VELOCITY_VOLUME_SYNTH_TYPES: ReadonlySet<string> = new Set(['FluidSynth', 'Sfizz', 'Fm1Dub', 'Fm1Amb']);

export function noteVolumeIsVelocity(synthType: string | undefined): boolean {
  return synthType !== undefined && NOTE_VELOCITY_VOLUME_SYNTH_TYPES.has(synthType);
}

/**
 * A synth note's velocity from the tracker channel volume (0-64) plus the groove offset.
 * On the hybrid path the SynthEffectProcessor applies the channel volume to a per-channel
 * synth's lane level, so that note's velocity must not scale it a second time; a SoundFont
 * or SFZ player is the exception (noteVolumeIsVelocity) and keeps it in the velocity.
 */
export function synthNoteVelocity(channelVolume: number, grooveOffset: number, volumeOnLane: boolean): number {
  const level = volumeOnLane ? 1 : channelVolume / 64;
  return Math.max(0, Math.min(1, level + grooveOffset));
}
