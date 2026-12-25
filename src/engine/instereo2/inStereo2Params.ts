import type { InStereo2Config } from '@/types/instrument';

const RENAMED: Partial<Record<keyof InStereo2Config, string>> = {
  egStartLen: 'startLen', egStopRep: 'stopRep', egSpeedUp: 'speedUp', egSpeedDown: 'speedDown',
};
/** The replayer's set_instrument_param() key for an editor value. */
export const inStereo2ParamName = (key: keyof InStereo2Config): string => RENAMED[key] ?? key;

/** The editor's instrument as the replayer's own keys; the tables and waveforms have none, so only numbers go. */
export function inStereo2Params(c: InStereo2Config | undefined): Record<string, unknown> {
  if (!c) return {};
  return Object.fromEntries(Object.entries(c).map(([key, value]) => [inStereo2ParamName(key as keyof InStereo2Config), value]));
}
