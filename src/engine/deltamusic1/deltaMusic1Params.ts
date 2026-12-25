import type { DeltaMusic1Config } from '@/types/instrument';

/** The editor's instrument as the replayer's own set_instrument_param() keys; the two tables go byte by byte. */
export function deltaMusic1Params(c: DeltaMusic1Config | undefined): Record<string, unknown> {
  if (!c) return {};
  const bytes = (name: string, table: number[] | null | undefined) => Object.fromEntries((table ?? []).map((v, i) => [`${name}${i}`, v]));
  return { ...c, ...bytes('arpeggio', c.arpeggio), ...bytes('table', c.table) };
}
