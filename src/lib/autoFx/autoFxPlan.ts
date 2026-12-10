/**
 * Auto FX: from a few facts about the loaded song (format family, tempo, the
 * role of each channel) pick a light master chain (EQ + ceiling) and
 * per-channel insert chains that carry the character, by role.
 *
 * Pure: no stores, no engine. The chains come from the measured FX_PRESETS
 * library, so every parameter set here was tuned and level-matched already;
 * this module only chooses and trims.
 */
import type { EffectConfig } from '@typedefs/instrument';
import type { ChannelRole } from '@/bridge/analysis/MusicAnalysis';
import type { ChannelSubrole } from '@/bridge/analysis/ChannelNaming';
import { FX_PRESETS } from '@/constants/fxPresets';
import { bpmToSeconds, type SyncDivision } from '@/engine/bpmSync';

export type AutoFxFamily = 'amiga' | 'chip' | 'pc' | 'other';
export type AutoFxEffect = Omit<EffectConfig, 'id'>;

export interface AutoFxProfile {
  family: AutoFxFamily;
  bpm: number;
  roles: ReadonlyArray<ChannelRole>;
  /** Drum detail per channel from the same analysis (kick, snare, hat ...). */
  subroles?: ReadonlyArray<ChannelSubrole | undefined>;
}

export interface AutoFxPlan {
  master: AutoFxEffect[];
  gainCompensationDb: number;
  /** One insert chain per channel, index = channel; empty = leave dry. */
  channels: AutoFxEffect[][];
}

/** A channel holds at most this many inserts (useMixerStore.addChannelInsertEffect). */
export const MAX_CHANNEL_INSERTS = 4;

const AMIGA_MODES = new Set(['hively', 'musicline', 'jamcracker', 'tfmx', 'maxtrax', 'suntronic']);
const CHIP_MODES = new Set(['furnace', 'goattracker', 'sidfactory2', 'cheesecutter', 'klystrack', 'sc68']);

/**
 * Sound family of the loaded song. `registryFamily` is the FormatRegistry
 * family of the source file name, `editorMode` the format store's editor.
 */
export function autoFxFamilyOf(song: {
  registryFamily?: string | null;
  songFormat?: string | null;
  editorMode?: string | null;
}): AutoFxFamily {
  const mode = song.editorMode ?? '';
  if (AMIGA_MODES.has(mode)) return 'amiga';
  if (CHIP_MODES.has(mode)) return 'chip';
  const family = song.registryFamily ?? '';
  if (family === 'amiga-native' || family === 'uade-only') return 'amiga';
  if (family === 'c64-chip' || family === 'chip-dump' || family === 'furnace') return 'chip';
  // ProTracker MOD is Paula music even though libopenmpt plays it.
  if ((song.songFormat ?? '').toUpperCase() === 'MOD') return 'amiga';
  if (family === 'pc-tracker' || family === 'libopenmpt') return 'pc';
  return 'other';
}

function preset(name: string): { effects: AutoFxEffect[]; gain: number } {
  const p = FX_PRESETS.find((x) => x.name === name);
  if (!p) throw new Error(`Auto FX: preset "${name}" is missing from FX_PRESETS`);
  return { effects: p.effects.map((e) => ({ ...e, parameters: { ...e.parameters } })), gain: p.gainCompensationDb ?? 0 };
}

const isCeiling = (e: AutoFxEffect): boolean => e.type === 'Maximizer' || e.type === 'Limiter';

/** The last stage of every auto master chain: nothing leaves above -1 dB. */
const CEILING: AutoFxEffect = { category: 'wasm', type: 'Maximizer', enabled: true, wet: 100, parameters: { ceiling: -1, release: 60, mix: 1 } };

/**
 * The master chain is glue only: a tonal EQ for the family and the ceiling.
 * Everything that changes character (saturation, compression, room, delay,
 * chorus) goes on the channels that suit it, so the bass is never put in a
 * reverb and the drums never get a lead's echo.
 */
function masterFor(family: AutoFxFamily): { effects: AutoFxEffect[]; gain: number } {
  // shortcut: gain 0 dB is not level-measured for the EQ-only chains (the ceiling
  // catches peaks); measure with Tone.Offline if the owner hears a level jump.
  // Paula: fuller lows, 8-bit harshness tamed (the measured Amiga EQ).
  if (family === 'amiga') return { effects: presetEffect('Modern Amiga Master', 'EQ8Band'), gain: 0 };
  // PC tracker: mono-safe lows, a little air (the measured glue EQ).
  if (family === 'pc') return { effects: presetEffect('Modern Glue & Air', 'EQ8Band'), gain: 0 };
  // Chip and the rest: a gentle tilt.
  return { effects: presetEffect('Clean Master', 'EQ3'), gain: 0 };
}

function presetEffect(name: string, type: string): AutoFxEffect[] {
  return preset(name).effects.filter((e) => e.type === type);
}

/** A short, dark room: depth without a tail that smears the beat. */
function room(wet: number, size: number): AutoFxEffect {
  const base = presetEffect('Room Glue', 'MVerb')[0];
  return { ...base, wet, parameters: { ...base.parameters, size, decay: Math.min(Number(base.parameters.decay), size) } };
}

function delay(bpm: number, division: SyncDivision, wet: number): AutoFxEffect {
  // `time` is set from the tempo as well as flagged for sync: a bus that does
  // not follow bpmSync still starts in time.
  return { category: 'tonejs', type: 'PingPongDelay', enabled: true, wet,
    parameters: { time: Number(bpmToSeconds(bpm, division).toFixed(4)), feedback: 0.3, bpmSync: 1, syncDivision: division } };
}

function insertsFor(role: ChannelRole, subrole: ChannelSubrole | undefined, bpm: number): AutoFxEffect[] {
  switch (role) {
    // Bass: weight and an even level, never a room or an echo (mud).
    case 'bass': return preset('Warm Bass').effects.map((e) => (e.type === 'TapeSaturation' ? { ...e, wet: 35 } : e));
    // Drums: punch; a short room only where it helps (snare, clap, mixed kit),
    // a kick or hi-hat stays tight.
    case 'percussion': {
      const punch = preset('Punchy Drums').effects;
      return subrole === 'kick' || subrole === 'hat' ? punch : [...punch, room(8, 0.3)];
    }
    // Lead: an echo in time and a little space around it.
    case 'lead': return [delay(bpm, '1/8d', 12), room(12, 0.45)];
    case 'arpeggio': return [delay(bpm, '1/16', 10), room(10, 0.4)];
    // Pad and chords: width and a wider room.
    case 'pad':
    case 'chord': return [{ category: 'tonejs', type: 'Chorus', enabled: true, wet: 20, parameters: { frequency: 0.3, delayTime: 5, depth: 0.8 } }, room(15, 0.55)];
    // skank, fx, empty and unknown channels stay dry: no safe guess improves them.
    default: return [];
  }
}

export function planAutoFx(profile: AutoFxProfile): AutoFxPlan {
  const bpm = Number.isFinite(profile.bpm) && profile.bpm > 0 ? profile.bpm : 125;
  const master = masterFor(profile.family);
  if (!master.effects.some(isCeiling)) master.effects.push({ ...CEILING, parameters: { ...CEILING.parameters } });
  return {
    master: master.effects,
    gainCompensationDb: master.gain,
    channels: profile.roles.map((role, ch) => insertsFor(role, profile.subroles?.[ch], bpm).slice(0, MAX_CHANNEL_INSERTS)),
  };
}
