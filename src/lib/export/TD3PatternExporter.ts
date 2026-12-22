/**
 * TD-3 Pattern Exporter (.seq format)
 * Generates Behringer Synthtribe compatible pattern files
 */

import type { TD3PatternData } from '@/midi/types';
import type { InstrumentConfig } from '@typedefs/instrument';
import { instrumentToDbiJson, type DbiSongInfo } from './exporters';
import { encodeTD3Record } from '@/lib/import/TD3PatternLoader';

// The .seq header every SynthTribe export carries (TD3PatternLoader: file layout), then the record word 00 70 00 00.
const SEQ_HEADER = new Uint8Array([
  0x23, 0x98, 0x54, 0x76, 0x00, 0x00, 0x00, 0x08,
  0x00, 0x54, 0x00, 0x44, 0x00, 0x2d, 0x00, 0x33, // "TD-3"
  0x00, 0x00, 0x00, 0x0a, 0x00, 0x31, 0x00, 0x2e,
  0x00, 0x33, 0x00, 0x2e, 0x00, 0x37, 0x00, 0x00, // "1.3.7"
  0x00, 0x70, 0x00, 0x00,
]);

/**
 * Export a TD-3 pattern to a one-pattern .seq file (146 bytes). `base` (a 146-byte .seq) gives the header and
 * record word; the 110-byte record is always written whole by the shared codec.
 */
export function exportTD3PatternToSeq(data: TD3PatternData, base?: Uint8Array): Uint8Array {
  const buffer = new Uint8Array(146);
  buffer.set(base && base.length >= 146 ? base.subarray(0, 36) : SEQ_HEADER, 0);
  encodeTD3Record(data, buffer, 36);
  return buffer;
}

/**
 * The X.dbi sidecar written next to X.seq/X.sqs: the instrument the pattern's notes play, with every 303 knob,
 * waveform and Devil Fish setting, and the song's BPM and info when given (a .seq holds only steps). Null when no cell names an instrument the song has.
 */
export function td3SidecarDbi(rows: ReadonlyArray<{ instrument?: number }>, instruments: readonly InstrumentConfig[], baseName: string, song?: DbiSongInfo): { name: string; data: Uint8Array } | null {
  const id = rows.find((r) => (r.instrument ?? 0) > 0)?.instrument;
  const inst = instruments.find((i) => i.id === id);
  return inst ? { name: `${baseName}.dbi`, data: new TextEncoder().encode(instrumentToDbiJson(inst, false, song)) } : null;
}
