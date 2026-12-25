import type { InStereo2Config } from '@/types/instrument';

const RENAMED: Partial<Record<keyof InStereo2Config, string>> = {
  egStartLen: 'startLen', egStopRep: 'stopRep', egSpeedUp: 'speedUp', egSpeedDown: 'speedDown',
};
/** The replayer's set_instrument_param() key for an editor value. */
export const inStereo2ParamName = (key: keyof InStereo2Config): string => RENAMED[key] ?? key;

const TABLES = [['adsrTable', 'adsrTable'], ['lfoTable', 'lfoTable'], ['egTable', 'egTable'], ['waveform1', 'waveformA'], ['waveform2', 'waveformB']] as const;

/** The editor's instrument as the replayer's own keys; a table goes value by value (`adsrTable0`, `adsrTable1`, ...). */
export function inStereo2Params(c: InStereo2Config | undefined): Record<string, unknown> {
  if (!c) return {};
  return Object.fromEntries([
    ...Object.entries(c).map(([key, value]) => [inStereo2ParamName(key as keyof InStereo2Config), value]),
    ...TABLES.flatMap(([key, name]) => Array.from(c[key] ?? [], (v, i) => [`${name}${i}`, v])),
    ...(c.arpeggios ?? []).flatMap((arp, n) => [
      [`arpLength${n}`, arp.length], [`arpRepeat${n}`, arp.repeat],
      ...arp.values.slice(0, 14).map((v, i) => [`arpValue${n * 14 + i}`, v]),
    ]),
  ]);
}
