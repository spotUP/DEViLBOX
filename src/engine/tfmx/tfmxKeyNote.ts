import type { TFMXNativeData } from '@/types/tfmxNative';

/**
 * The TFMX note (0-63, the pattern note byte) a MIDI key plays: the grid shows note + 13 for the byte
 * (TFMXParser.tfmxNoteToXM) and the key stands for grid note key - 11.
 */
export function tfmxNoteForKey(midi: number): number {
  return Math.max(0, Math.min(63, midi - 24));
}

/**
 * The relative volume (0-15, the pattern note's own field) a new note of macro `macro` gets, from a key and in
 * the grid: the one the song gives its notes most often (the louder of two as common), 15 for a macro no pattern
 * plays. The macro adds it to its own volume, so a fixed 15 is far louder than the song, often at Paula's limit of 64.
 */
export function tfmxTypedVolume(native: Pick<TFMXNativeData, 'patterns'> | null | undefined, macro: number): number {
  const uses = new Array<number>(16).fill(0);
  for (const pattern of native?.patterns ?? []) {
    for (const c of pattern) if ((c.type === 'note' || c.type === 'noteWait') && ((c.macro ?? 0) & 0x7f) === macro) uses[c.relVol ?? 0]++;
  }
  const most = Math.max(...uses);
  return most > 0 ? uses.lastIndexOf(most) : 15;
}
