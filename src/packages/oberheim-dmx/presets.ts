/** presets.ts - mixes and tunings for the common preset menu. The sounds themselves are the user's ROM files, so there are no kits. */
import { COLUMNS, PARAMS } from './machine';

type Mix = Partial<Record<(typeof COLUMNS)[number]['key'], number>>;
/** Rows a preset does not name stay open (undefined) and keep their values: the switches, the jacks, the master fader */
const mix = (name: string, volumes: Mix, tunes: Mix): { name: string; config: { params: Array<number | undefined> } } => ({
  name,
  config: {
    params: PARAMS.map((p) => {
      const column = COLUMNS.find((c) => p.key === `${c.key}_volume` || p.key === `${c.key}_tune`);
      if (!column) return undefined;
      return (p.key.endsWith('_volume') ? volumes : tunes)[column.key] ?? p.def;
    }),
  },
});

export const DMX_PRESETS = [
  mix('Default', {}, {}),
  mix('Tuned Down', {}, { bass: 20, snare: 15, hihat: 30, tom1: 15, tom2: 15, cymbal: 20, perc1: 25, perc2: 25 }),
  mix('Tuned Up', {}, { bass: 75, snare: 85, hihat: 80, tom1: 85, tom2: 85, cymbal: 75, perc1: 80, perc2: 80 }),
  mix('Kick and Snare in Front', { hihat: 72, tom1: 85, tom2: 85, cymbal: 72, perc1: 75, perc2: 80 }, {}),
  mix('Deep Kick, Tight Snare', { hihat: 80, cymbal: 80 }, { bass: 10, snare: 70 }),
];
