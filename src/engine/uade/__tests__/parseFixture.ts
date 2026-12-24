/** Reads and parses one encoder fixture (fixtures.map.ts) the way the app does: shared by the encoder table tests. */
import { readFileSync } from 'fs';
import { join } from 'path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { detectFormat } from '@/lib/import/FormatRegistry';

export function readFixture(rel: string): Uint8Array {
  const b = readFileSync(join(process.cwd(), rel));
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
}

/** Parse a fixture through the app's FormatRegistry detection + native parser.
 *  An explicit `override` (fixtures.map `parser` field) names the real dispatcher
 *  parser for sub-formats whose extension resolves to a different registry entry. */
export async function parseFixture(rel: string, raw: Uint8Array, override?: { module: string; parseFn: string }): Promise<TrackerSong> {
  const name = rel.split('/').pop() ?? rel;
  let moduleId: string, parseFnName: string;
  if (override) {
    moduleId = override.module;
    parseFnName = override.parseFn;
  } else {
    const fmt = detectFormat(name);
    if (!fmt?.nativeParser?.parseFn) throw new Error(`no native parser for ${name}`);
    moduleId = fmt.nativeParser.module;
    parseFnName = fmt.nativeParser.parseFn;
  }
  const mod = (await import(/* @vite-ignore */ moduleId)) as Record<string, unknown>;
  const fn = mod[parseFnName];
  if (typeof fn !== 'function') throw new Error(`parseFn ${parseFnName} missing`);
  const parse = fn as (b: ArrayBuffer | Uint8Array, n: string) => TrackerSong | Promise<TrackerSong>;
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  // Some native parsers accept only an ArrayBuffer (e.g. they `new DataView(buf)`),
  // others accept only a Uint8Array, and several *return null* (rather than throwing)
  // when handed the shape they don't want. Try the ArrayBuffer first, then fall back to
  // the Uint8Array on EITHER a throw OR a null/undefined result, so a fixture whose
  // parser is Uint8Array-only still gets exercised instead of silently unmeasured.
  let parsed: TrackerSong | null | undefined;
  try {
    parsed = await Promise.resolve(parse(ab, name));
  } catch {
    parsed = null;
  }
  if (!parsed) {
    parsed = await Promise.resolve(parse(raw, name));
  }
  return parsed as TrackerSong;
}
