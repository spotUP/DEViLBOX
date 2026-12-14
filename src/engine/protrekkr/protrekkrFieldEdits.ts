/**
 * ProTrekkr song-field edits (ptk_shim.cpp field table: MIDI map, and any other song field a panel edits).
 * The edits live in the format store keyed `name:index` over the loaded file (protrekkrFileData); the exporter
 * writes them into the module before ptk_save, so Export and the next Play (editedModuleForPlay) carry them.
 */
import { useFormatStore } from '@stores/useFormatStore';
import { openProTrekkrSong, readProTrekkrField, writeProTrekkrField, type ProTrekkrModule } from './protrekkrGridWasm';

const key = (name: string, index: number): string => `${name}:${index}`;

/** Record one song-field edit. */
export function setProTrekkrField(name: string, index: number, value: number): void {
  useFormatStore.setState((s) => { s.protrekkrFieldEdits[key(name, index)] = value; });
}

/** Write every recorded edit into an opened module (the exporter, before ptk_save). */
export function applyProTrekkrFieldEdits(m: ProTrekkrModule, edits: Record<string, number>): void {
  for (const [k, v] of Object.entries(edits)) {
    const at = k.lastIndexOf(':');
    writeProTrekkrField(m, k.slice(0, at), Number(k.slice(at + 1)), v);
  }
}

/** The loaded file's values of fields `name` for indices 0..count-1 (edits not applied). */
export async function readProTrekkrFileFields(file: ArrayBuffer, name: string, count: number): Promise<number[]> {
  const m = await openProTrekkrSong(new Uint8Array(file));
  return Array.from({ length: count }, (_, i) => readProTrekkrField(m, name, i));
}

/** The value a panel shows: the edit when there is one, else the file's value. */
export function protrekkrFieldValue(edits: Record<string, number>, file: readonly number[], name: string, index: number): number {
  return edits[key(name, index)] ?? file[index] ?? 0;
}
