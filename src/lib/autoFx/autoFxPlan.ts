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
/** TrackerFormat values of Amiga songs: the only clue when the song has no file name or an unregistered one. */
const AMIGA_SONG_FORMATS = new Set([
  'HVL', 'AHX', 'ML', '8 Voices', 'OKT', 'MED', 'DIGI', 'DBM', 'FC', 'SFX', 'SMON', 'SIDMON2', 'FRED', 'DMUG', 'UADE',
  'StoneTracker', 'AmigaHybrid', 'MusicMaker', 'JamCracker', 'FuturePlayer', 'SteveTurner', 'PreTracker', 'TFMX',
]);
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
  // Before the MOD test: importers of PC trackers (MTM, DSM, XMF ...) tag their songs MOD too.
  if (family === 'pc-tracker') return 'pc';
  // ProTracker MOD is Paula music even though libopenmpt plays it.
  if ((song.songFormat ?? '').toUpperCase() === 'MOD') return 'amiga';
  if (family === 'libopenmpt') return 'pc';
  if (AMIGA_SONG_FORMATS.has(song.songFormat ?? '')) return 'amiga';
  return 'other';
}

function preset(name: string): { effects: AutoFxEffect[]; gain: number } {
  const p = FX_PRESETS.find((x) => x.name === name);
  if (!p) throw new Error(`Auto FX: preset "${name}" is missing from FX_PRESETS`);
  return { effects: p.effects.map((e) => ({ ...e, parameters: { ...e.parameters } })), gain: p.gainCompensationDb ?? 0 };
}

/**
 * The treble the Paula output and the A500 filter took away (owner 2026-12-22: on
 * every Amiga format). Amount 30 is AMIGA_ENHANCER_DEFAULT_AMOUNT
 * (a literal, so this module stays free of Tone; the test holds them equal); it boosts without
 * makeup, so it sits before the Clipper and the ceiling, never after them.
 */
const AMIGA_ENHANCER: AutoFxEffect = { category: 'tonejs', type: 'AmigaSoundEnhancer', enabled: true, wet: 100, parameters: { amount: 30 } };

const isCeiling = (e: AutoFxEffect): boolean => e.type === 'Maximizer' || e.type === 'Limiter';

/** The last stage of every auto master chain: nothing leaves above -1 dB. */
const CEILING: AutoFxEffect = { category: 'wasm', type: 'Maximizer', enabled: true, wet: 100, parameters: { ceiling: -1, release: 60, mix: 1 } };

/**
 * "Polished + louder" (owner 2026-12-10): after the family EQ, every family gets
 * a low-end lift (80 Hz shelf, 280 Hz mud out), air from the Exciter (harmonics
 * above 6 kHz only, no EQ boost of aliasing), slow glue compression, then a soft
 * clipper driving the Maximizer so the mix lands near a modern level. All of it
 * sits before the ceiling: nothing leaves above -1 dB.
 */
const POLISH: AutoFxEffect[] = [
  { category: 'wasm', type: 'EQ8Band', enabled: true, wet: 100, parameters: { hpFreq: 25, lpFreq: 20000, lowShelfFreq: 80, lowShelfGain: 3, peak1Freq: 280, peak1Gain: -1.5, peak1Q: 1, peak2Freq: 900, peak2Gain: 0, peak2Q: 1, peak3Freq: 3500, peak3Gain: 0, peak3Q: 1.2, peak4Freq: 6300, peak4Gain: 0, peak4Q: 0.8, highShelfFreq: 10000, highShelfGain: 0, mix: 1 } },
  { category: 'wasm', type: 'Exciter', enabled: true, wet: 100, parameters: { frequency: 6000, amount: 0.25, blend: 0.4, ceil: 16000, mix: 1 } },
  { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 2, attack: 0.02, release: 0.25 } },
  { category: 'wasm', type: 'Clipper', enabled: true, wet: 100, parameters: { inputGain: 4, ceiling: -0.5, softness: 1 } },
];

/**
 * The master chain: a tonal EQ for the family, then POLISH and the ceiling.
 * Everything that changes character (saturation, compression, room, delay,
 * chorus) goes on the channels that suit it, so the bass is never put in a
 * reverb and the drums never get a lead's echo.
 */
function masterFor(family: AutoFxFamily): { effects: AutoFxEffect[]; gain: number } {
  // shortcut: gain 0 dB is not level-measured for the EQ-only chains (the ceiling
  // catches peaks); measure with Tone.Offline if the owner hears a level jump.
  // Paula: the 31-band restoration curve (rumble out, 63-100 Hz body, top softened by
  // 2-4 dB). Gentler than a mastering EQ: the role EQs already tame each channel's
  // images, and a second hard top cut on the mix makes chip leads go dark.
  // The curve stays first: a GEQ31-led chain gets no second Amiga head (withAmigaHead).
  if (family === 'amiga') return { effects: [...presetEffect('Amiga Restoration', 'GEQ31'), { ...AMIGA_ENHANCER, parameters: { ...AMIGA_ENHANCER.parameters } }], gain: 0 };
  // PC tracker: mono-safe lows, a little air (the measured glue EQ).
  if (family === 'pc') return { effects: presetEffect('Modern Glue & Air', 'EQ8Band'), gain: 0 };
  // Chip and the rest: a gentle tilt.
  return { effects: presetEffect('Clean Master', 'EQ3'), gain: 0 };
}

function presetEffect(name: string, type: string): AutoFxEffect[] {
  return preset(name).effects.filter((e) => e.type === type);
}

function delay(bpm: number, division: SyncDivision, wet: number): AutoFxEffect {
  // `time` is set from the tempo as well as flagged for sync: a bus that does
  // not follow bpmSync still starts in time.
  return { category: 'tonejs', type: 'PingPongDelay', enabled: true, wet,
    parameters: { time: Number(bpmToSeconds(bpm, division).toFixed(4)), feedback: 0.3, bpmSync: 1, syncDivision: division } };
}

/** The parametric EQ with every band at rest; a role EQ names only what it moves. */
const EQ_REST = {
  hpFreq: 20, lpFreq: 20000, lowShelfFreq: 90, lowShelfGain: 0, peak1Freq: 280, peak1Gain: 0, peak1Q: 1,
  peak2Freq: 900, peak2Gain: 0, peak2Q: 1, peak3Freq: 3500, peak3Gain: 0, peak3Q: 1.2,
  peak4Freq: 6300, peak4Gain: 0, peak4Q: 0.8, highShelfFreq: 10000, highShelfGain: 0, mix: 1,
};
type RoleEq = Partial<typeof EQ_REST>;

/**
 * One EQ per role. `body` shapes the instrument (any source); `paula` is the
 * part that exists because of Paula: a low-rate 8-bit sample played through a
 * zero-order hold leaves images and quantisation hiss above its own bandwidth,
 * so the top is cut where that role has no music. Other families get no
 * low-pass and half of those cuts: their samples are cleaner.
 */
function roleEq(family: AutoFxFamily, body: RoleEq, paula: RoleEq): AutoFxEffect {
  const top: RoleEq = family === 'amiga' ? paula
    : Object.fromEntries(Object.entries(paula).filter(([k]) => k !== 'lpFreq').map(([k, v]) => [k, k.endsWith('Gain') ? v / 2 : v]));
  return { category: 'wasm', type: 'EQ8Band', enabled: true, wet: 100, parameters: { ...EQ_REST, ...body, ...top } };
}

function roleEqFor(role: ChannelRole, subrole: ChannelSubrole | undefined, family: AutoFxFamily): AutoFxEffect | null {
  switch (role) {
    // Bass: weight at 80 Hz (never below 30: rumble), 260 Hz mud out, 900 Hz so the
    // line reads on small speakers. Nothing musical above 6 kHz: images and hiss go.
    case 'bass': return roleEq(family,
      { hpFreq: 30, lowShelfFreq: 80, lowShelfGain: 5, peak1Freq: 260, peak1Gain: -3.5, peak2Gain: 2 },
      { peak4Gain: -3, lpFreq: 9000 });
    case 'percussion':
      // Kick: 70 Hz thump, 300 Hz cardboard out, 3 kHz beater click.
      if (subrole === 'kick') return roleEq(family,
        { hpFreq: 30, lowShelfFreq: 65, lowShelfGain: 4.5, peak1Freq: 300, peak1Gain: -4, peak3Freq: 3000, peak3Gain: 3 },
        { lpFreq: 10000 });
      // Hi-hat: nothing below 300 Hz belongs to it. No air boost: an 8-bit hat is
      // mostly aliasing up there, so 7 kHz comes down a little and no low-pass dulls it.
      if (subrole === 'hat') return roleEq(family, { hpFreq: 300 }, { peak4Freq: 7000, peak4Gain: -1.5 });
      // Snare, clap, mixed kit: 80 Hz weight, 400 Hz box out, 2.5 kHz snap.
      return roleEq(family,
        { hpFreq: 30, lowShelfFreq: 80, lowShelfGain: 3, peak1Freq: 400, peak1Gain: -3, peak3Freq: 2500, peak3Gain: 3.5 },
        { peak4Gain: -2 });
    // Lead: out of the bass's way (100 Hz), 2 kHz presence, 6.3 kHz harshness down.
    case 'lead': return roleEq(family,
      { hpFreq: 100, peak1Freq: 300, peak1Gain: -2.5, peak3Freq: 2000, peak3Gain: 3.5, peak3Q: 0.9 },
      { peak4Gain: -2.5, highShelfGain: -2, lpFreq: 14000 });
    // Arpeggio: as the lead but without the presence lift, so it sits behind it.
    case 'arpeggio': return roleEq(family,
      { hpFreq: 120, peak1Freq: 300, peak1Gain: -2.5 },
      { peak4Gain: -2, highShelfGain: -1.5, lpFreq: 14000 });
    // Pad and chords: 350 Hz mud out, 3 kHz dipped for the lead. A sustained 8-bit
    // loop shows its quantisation noise more than any other role: firmest top cut.
    case 'pad':
    case 'chord': return roleEq(family,
      { hpFreq: 150, peak1Freq: 350, peak1Gain: -3.5, peak1Q: 0.8, peak3Freq: 3000, peak3Gain: -2 },
      { peak4Freq: 7000, peak4Gain: -3, highShelfGain: -2, lpFreq: 12000 });
    default: return null;
  }
}

function insertsFor(role: ChannelRole, subrole: ChannelSubrole | undefined, bpm: number, family: AutoFxFamily): AutoFxEffect[] {
  const eq = roleEqFor(role, subrole, family);
  if (!eq) return []; // skank, fx, empty and unknown channels stay dry: no safe guess improves them.
  switch (role) {
    // Bass: weight and an even level, never a room or an echo (mud). The EQ is
    // first: the saturator would make harmonics of the images it removes.
    case 'bass': return [eq, ...preset('Warm Bass').effects.map((e) => (e.type === 'TapeSaturation' ? { ...e, wet: 35 } : e))];
    // No reverb anywhere in Auto (owner 2026-12-10): a room changes the song's
    // character, Auto only shapes tone and dynamics.
    // Drums: punch, then the EQ (after the compressor, so the lift is not
    // compressed away).
    case 'percussion': return [...presetEffect('Punchy Drums', 'Compressor'), eq];
    // Lead: an echo in time. EQ first on every melodic role: the echo repeats
    // whatever hiss it is fed.
    case 'lead': return [eq, delay(bpm, '1/8d', 12)];
    case 'arpeggio': return [eq, delay(bpm, '1/16', 10)];
    // Pad and chords: width.
    case 'pad':
    case 'chord': return [eq, { category: 'tonejs', type: 'Chorus', enabled: true, wet: 20, parameters: { frequency: 0.3, delayTime: 5, depth: 0.8 } }];
    default: return [];
  }
}

export function planAutoFx(profile: AutoFxProfile): AutoFxPlan {
  const bpm = Number.isFinite(profile.bpm) && profile.bpm > 0 ? profile.bpm : 125;
  const master = masterFor(profile.family);
  master.effects.push(...POLISH.map((e) => ({ ...e, parameters: { ...e.parameters } })));
  if (!master.effects.some(isCeiling)) master.effects.push({ ...CEILING, parameters: { ...CEILING.parameters } });
  return {
    master: master.effects,
    gainCompensationDb: master.gain,
    channels: profile.roles.map((role, ch) => insertsFor(role, profile.subroles?.[ch], bpm, profile.family).slice(0, MAX_CHANNEL_INSERTS)),
  };
}
