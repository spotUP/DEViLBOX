/**
 * Instrument tables of module files. A cell names its instrument by id, and most module formats read that number as the
 * place in the file's instrument table (id n = entry n). The song's instrument list has no such order: after a deletion
 * or a merge its ids have gaps. A writer that fills the table from the list puts the wrong sound on every later cell.
 */
import type { InstrumentConfig } from '@/types/instrument';

/** The list with id n at index n - 1 and an empty instrument in each gap; the same array when it already is. */
export function instrumentsBySlot(instruments: InstrumentConfig[]): InstrumentConfig[] {
  if (instruments.every((inst, i) => inst.id === i + 1)) return instruments;
  const byId = new Map(instruments.map((inst) => [inst.id, inst]));
  return Array.from({ length: Math.max(0, ...byId.keys()) }, (_, i) => byId.get(i + 1)
    ?? { id: i + 1, name: '', type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0 });
}

/** The song with its instruments in table order; the same song when they already are. */
export function withInstrumentSlots<T extends { instruments: InstrumentConfig[] }>(song: T): T {
  const instruments = instrumentsBySlot(song.instruments ?? []);
  return instruments === song.instruments ? song : { ...song, instruments };
}
