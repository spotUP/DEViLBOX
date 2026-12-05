/**
 * Whole-bus Dub Bus presets (DUB-BUS-PRESETS, owner 2026-12-05: "the dub bus
 * should have real presets").
 *
 * A preset sets every SOUND field of the bus: the fields a preset leaves out
 * come from DEFAULT_DUB_BUS, so picking one gives the same sound whatever the
 * bus held before. Applied through `setDubBus`, the same write the knobs use.
 *
 * Not sound, so never touched by a preset: the on/off switch, sidechain
 * routing (which channel keys the duck), the deck tap and throw timing (how
 * the pads perform), the deck's Master BASS fader and the auto-EQ's last
 * detected genre (state, not a setting).
 *
 * Every value sits inside its knob's range in DubBusPanel.tsx.
 */
import { DEFAULT_DUB_BUS, DUB_CHARACTER_PRESETS, type DubBusSettings } from '@/types/dub';

export const DUB_BUS_NON_SOUND_FIELDS = [
  'enabled', 'sidechainSource', 'sidechainChannelIndex', 'deckTapAmount',
  'throwBeats', 'throwQuantize', 'masterBassDb', 'autoEqLastGenre',
] as const satisfies readonly (keyof DubBusSettings)[];

export type DubBusSound = Omit<DubBusSettings, typeof DUB_BUS_NON_SOUND_FIELDS[number]>;

export interface DubBusFactoryPreset {
  name: string;
  description: string;
  settings: Partial<DubBusSound>;
}

/** The sound fields of a full settings record. */
export function dubBusSoundOf(settings: DubBusSettings): DubBusSound {
  const sound: Partial<DubBusSettings> = { ...settings };
  for (const field of DUB_BUS_NON_SOUND_FIELDS) delete sound[field];
  return sound as DubBusSound;
}

/** Every sound field a preset sets: its own values over the factory bus. A
 *  non-sound field in `settings` (a character voicing spread in) is dropped. */
export function resolveDubBusPreset(settings: Partial<DubBusSound>): DubBusSound {
  return dubBusSoundOf({ ...DEFAULT_DUB_BUS, ...settings });
}

/** True when every sound field of `settings` equals the preset's. */
export function dubBusMatches(settings: DubBusSettings, preset: DubBusSound): boolean {
  const current = settings as unknown as Record<string, unknown>;
  return Object.entries(preset).every(([key, value]) => current[key] === value);
}

export const DUB_BUS_FACTORY_PRESETS: DubBusFactoryPreset[] = [
  {
    name: 'Heavy Tape Echo',
    description: 'Hot dotted-eighth tape repeats with stacked saturation and a thick bottom',
    settings: {
      echoEngine: 'tapeEcho2', echoSyncDivision: '1/8D', echoIntensity: 0.72, echoWet: 0.85,
      springWet: 0.2, tapeSatMode: 'stack', bassShelfGainDb: 4, bassShelfFreqHz: 110,
      echoFeedbackHpfHz: 180, echoFeedbackLpfHz: 3500, returnGain: 0.85,
    },
  },
  {
    name: 'Spring Room',
    description: 'Spring first, a short echo behind it, in a small room',
    settings: {
      chainOrder: 'springEcho', springWet: 0.85, echoWet: 0.3, echoIntensity: 0.35,
      echoSyncDivision: '1/8', clubSimEnabled: true, clubSimPreset: 'smallClub', clubSimMix: 0.4,
      stereoWidth: 0.9,
    },
  },
  {
    name: 'Steppers Dry',
    description: 'Tight eighth-note echo, little spring, hard ducking so the kick drives',
    settings: {
      returnGain: 0.6, hpfCutoff: 150, echoSyncDivision: '1/8', echoIntensity: 0.3, echoWet: 0.25,
      springWet: 0.15, sidechainAmount: 0.5, stereoWidth: 0.8, bassShelfGainDb: 0,
    },
  },
  {
    name: 'Long Dub Tail',
    description: 'Half-note repeats that darken as they ring out over a big spring',
    settings: {
      echoSyncDivision: '1/2', echoIntensity: 0.8, echoWet: 0.9, springWet: 0.5,
      echoFeedbackHpfHz: 300, echoFeedbackLpfHz: 2500, sidechainAmount: 0.25, stereoWidth: 1.2,
    },
  },
  {
    name: 'Clean Quarter Echo',
    description: 'Bright quarter-note repeats with the feedback filters wide open, no spring',
    settings: {
      echoEngine: 'spaceEcho', echoSyncDivision: '1/4', echoIntensity: 0.45, echoWet: 0.6,
      springWet: 0, echoFeedbackHpfHz: 80, echoFeedbackLpfHz: 12000, bassShelfGainDb: 0,
      tapeSatMode: 'single',
    },
  },
  {
    name: 'Hollow Mid Scoop',
    description: 'Scooped mids and no bus compression, so the echo leaves room for the lead',
    settings: {
      midScoopGainDb: -8, midScoopFreqHz: 800, midScoopQ: 1.2, glueBypass: true,
      echoSyncDivision: '1/8D', echoIntensity: 0.55, echoWet: 0.7, springWet: 0.35, stereoWidth: 1.1,
    },
  },
  {
    name: 'Phaser Space',
    description: 'Slow phaser sweep across a long echo',
    settings: {
      sweepMode: 'phaser', sweepAmount: 0.5, phaserRate: 0.3, phaserDepth: 0.7, phaserStages: 6,
      phaserFeedback: 0.4, echoSyncDivision: '1/4', echoIntensity: 0.6, echoWet: 0.7, springWet: 0.3,
    },
  },
  {
    name: 'Lo-Fi Sound System',
    description: 'Crushed, driven echo played back through a big sound system',
    settings: {
      lofiEnabled: true, lofiBits: 10, postEchoSatEnabled: true, postEchoSatDrive: 1.5,
      clubSimEnabled: true, clubSimPreset: 'soundSystem', clubSimMix: 0.5, bassShelfGainDb: 6,
      echoSyncDivision: '1/8D', echoIntensity: 0.6, echoWet: 0.75,
    },
  },
  {
    name: 'Plate Wash',
    description: 'Dense plate reverb under a soft echo, wide stereo',
    settings: {
      plateStage: 'dattorro', plateStageMix: 0.5, springWet: 0.2, echoWet: 0.4, echoIntensity: 0.4,
      echoSyncDivision: '1/4', stereoWidth: 1.6,
    },
  },
  {
    name: 'Wide Stereo Echo',
    description: 'Doubled side signal on a dotted-eighth echo with a liquid comb sweep',
    settings: {
      stereoWidth: 2, echoSyncDivision: '1/8D', echoIntensity: 0.6, echoWet: 0.75, springWet: 0.3,
      sweepMode: 'comb', sweepAmount: 0.3, sweepRateHz: 0.2, sweepDepthMs: 4, sweepFeedback: 0.4,
    },
  },
  {
    // Builds on the King Tubby character voicing, then sets the rest of the bus.
    name: 'Stepped Filter Weight',
    description: 'Stepped resonant high-pass, heavy bass shelf and a loose spring, narrow stereo',
    settings: {
      ...DUB_CHARACTER_PRESETS.tubby.overrides, characterPreset: 'tubby',
      echoSyncDivision: '1/8D', sirenPreset: 'dub-siren-foghorn',
    },
  },
];
