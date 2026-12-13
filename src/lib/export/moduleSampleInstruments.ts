/**
 * Which instruments a sample-only module file (MOD / XM / IT / S3M) can hold.
 * The OpenMPT writer skips every other instrument; the save paths name them
 * from this same predicate, so the notice and the file never disagree.
 */
import type { InstrumentConfig } from '@/types/instrument';
import { FORMAT_LIMITS } from '@/lib/formatCompatibility';

/** True when the module writer writes this instrument's sample; false means it is left out of the file. */
export function writesAsModuleSample(inst: Pick<InstrumentConfig, 'synthType'>): boolean {
  return inst.synthType === 'Sampler' || inst.synthType === 'Player';
}

/** The song's instruments the module writer leaves out (synths, drum kits, any non-sample voice). */
export function instrumentsLeftOutOfModule<T extends Pick<InstrumentConfig, 'synthType'>>(instruments: readonly T[]): T[] {
  return instruments.filter((inst) => !writesAsModuleSample(inst));
}

/** The save notice naming each left-out instrument and the action that turns it into samples; null when none. */
export function leftOutInstrumentsWarning(
  instruments: readonly Pick<InstrumentConfig, 'id' | 'name' | 'synthType'>[],
  format: string,
): string | null {
  if (instruments.length === 0) return null;
  const names = instruments
    .map((inst) => `${inst.id} "${inst.name ?? ''}" (${inst.synthType === 'DrumKit' ? 'drum kit' : 'synth'})`)
    .join(', ');
  const hasKit = instruments.some((inst) => inst.synthType === 'DrumKit');
  const hasSynth = instruments.some((inst) => inst.synthType !== 'DrumKit');
  const fixes = [
    hasSynth ? 'turn a synth into a sample with Bake in its instrument editor' : '',
    hasKit ? 'turn a drum kit into sample instruments with Create Sliced Instruments in the Beat Slicer' : '',
  ].filter(Boolean).join('; ');
  return `${instruments.length} instrument(s) missing from the ${format.toUpperCase()} file: ${names}. Before saving, ${fixes}.`;
}

/**
 * The save notice for each pattern with more rows than the file holds. MOD and S3M patterns are 64 rows by layout and the
 * writer cuts the rest; XM and IT store the row count, so nothing is cut there.
 */
export function droppedRowsWarnings(patterns: readonly { length: number }[], format: string): string[] {
  const limits = { mod: FORMAT_LIMITS.MOD, s3m: FORMAT_LIMITS.S3M }[format];
  if (!limits) return [];
  return patterns.flatMap((pat, i) => ((pat?.length ?? 0) > limits.maxPatternLength
    ? [`Pattern ${i} has ${pat.length} rows but ${format.toUpperCase()} holds ${limits.maxPatternLength}; extra rows truncated.`] : []));
}
