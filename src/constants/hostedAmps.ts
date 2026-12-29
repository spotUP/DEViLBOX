/**
 * The two amp plugins that run as copies on our own site (public/wam/, THIRD_PARTY_NOTICES.md). Their controls, under
 * the plugins' own parameter ids, so songs keep their settings as they stored them.
 */
import type { EffectPreset } from '@typedefs/instrument';
import type { MutableParam } from './cloudsWarps';

export interface HostedAmp {
  /** Address below public/. */
  entry: string;
  prefix: string;
  /** `route`: the MIDI name; the plugin's id where it is a plain word. */
  params: readonly (MutableParam & { route: string })[];
  presets: readonly EffectPreset[];
}

const vox = (route: string, def: number, step?: true) =>
  ({ key: `/GuitarAmpSim60s/${route}`, route, label: route, min: 0, max: 1, def, ...(step && { step }) });
const voxPreset = (name: string, volume: number, master: number, bass: number, middle: number, treble: number, bright: 0 | 1): EffectPreset => ({
  name,
  params: Object.fromEntries(Object.entries({ Volume: volume, Master: master, Bass: bass, Middle: middle, Treble: treble, Bright: bright }).map(([key, v]) => [`/GuitarAmpSim60s/${key}`, v])),
});

const disto = (key: string, label: string, def: number) => ({ key, route: key, label, min: 0, max: 10, def });
/** The plugin's own ten sounds: `preset` picks clipping, filters, cabinet and room, the knobs stand as it sets them. */
const distoPreset = (name: string, preset: number, [volume, master, drive, bass, middle, treble, reverb, presence]: number[]): EffectPreset =>
  ({ name, params: { preset, volume, master, drive, bass, middle, treble, reverb, presence } });

export const HOSTED_AMPS = {
  WAMVoxAmp: {
    entry: 'wam/GuitarAmpSim60s/index.js', prefix: 'voxAmp',
    params: [vox('Volume', 0.5), vox('Master', 0.5), vox('Bass', 0.5), vox('Middle', 0.5), vox('Treble', 0.5), vox('Bright', 0, true)],
    presets: [
      voxPreset('Everything at Noon', 0.5, 0.5, 0.5, 0.5, 0.5, 0),
      voxPreset('Chime', 0.25, 0.7, 0.35, 0.45, 0.75, 1),
      voxPreset('Crunch Rhythm', 0.7, 0.5, 0.45, 0.6, 0.6, 1),
      voxPreset('Cranked', 1, 0.45, 0.4, 0.65, 0.6, 0),
      voxPreset('Round Bass', 0.35, 0.65, 0.8, 0.45, 0.3, 0),
      voxPreset('Middle Bark', 0.8, 0.45, 0.25, 0.95, 0.5, 0),
      voxPreset('Dark Small Room', 0.55, 0.55, 0.6, 0.5, 0.1, 0),
    ],
  },
  WAMDistoMachine: {
    entry: 'wam/disto_machine/src/index.js', prefix: 'distoMachine',
    params: [
      { key: 'preset', route: 'preset', label: 'Sound', min: 0, max: 9, def: 5, step: true },
      disto('volume', 'Volume', 2), disto('master', 'Master', 5.5), disto('drive', 'Drive', 5.2), disto('bass', 'Bass', 8.7),
      disto('middle', 'Middle', 8), disto('treble', 'Treble', 3.8), disto('reverb', 'Reverb', 0.7), disto('presence', 'Presence', 9.4),
    ],
    presets: [
      distoPreset('Default', 0, [3, 3, 3, 3, 3, 3, 3, 3]),
      distoPreset('Jimmy HDX', 1, [2, 3.7, 10, 6.7, 5, 5, 1.7, 8.9]),
      distoPreset('Slasher', 2, [2.3, 4.6, 4.4, 5.5, 7.7, 2.7, 1.2, 10]),
      distoPreset('Metal', 3, [1.8, 2.8, 8, 8.7, 7.6, 3.8, 0.7, 9.4]),
      distoPreset('Hard Rock Classic 1', 4, [1.9, 7.2, 7.8, 8.2, 8.2, 3.8, 2, 6.9]),
      distoPreset('Hard Rock Classic 2', 5, [2, 5.5, 5.2, 8.7, 8, 3.8, 0.7, 9.4]),
      distoPreset('Clean and Warm', 6, [3, 7.2, 7.8, 6.7, 4.7, 3.2, 1.4, 6.9]),
      distoPreset('Strong and Warm', 7, [7, 5.9, 7.8, 8.2, 6.7, 5, 1.1, 6.9]),
      distoPreset('Another Clean Sound', 8, [7, 3.7, 6.4, 6.7, 5, 5, 2, 8.9]),
      distoPreset('Hard Rock Classic 3', 9, [2.7, 5.5, 5.2, 8.7, 8, 3.8, 0.7, 9.4]),
    ],
  },
} as const satisfies Record<string, HostedAmp>;

export type HostedAmpType = keyof typeof HOSTED_AMPS;
export const HOSTED_AMP_TYPES = Object.keys(HOSTED_AMPS) as HostedAmpType[];
export const hostedAmpUrl = (type: HostedAmpType): string => `${import.meta.env?.BASE_URL || '/'}${HOSTED_AMPS[type].entry}`;
