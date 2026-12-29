/** Reading and writing the stored settings of a packaged synth (PackageConfig): one value per row of its table. */
import type { PackageConfig, PackageParam, SynthPackage } from './SynthDescriptor';

/** Full vector: defaults where the instrument stores nothing, the rest inside the control's range */
export const packageValues = (table: readonly PackageParam[], stored: readonly (number | null | undefined)[] = []): number[] =>
  table.map((d, i) => {
    const v = stored[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return d.def;
    const inRange = Math.min(d.max, Math.max(d.min, v));
    return d.continuous ? inRange : Math.round(inRange);
  });

/** A preset: only what differs from the defaults */
export interface PackagePreset {
  name: string;
  values: Readonly<Record<string, number>>;
}

export const packagePresets = (table: readonly PackageParam[], presets: readonly PackagePreset[]): NonNullable<SynthPackage['factoryPresets']> =>
  presets.map(({ name, values }) => ({ name, config: { params: table.map((d) => values[d.key] ?? d.def) } satisfies PackageConfig }));
