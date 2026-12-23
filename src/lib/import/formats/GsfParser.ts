/**
 * GsfParser.ts - GSF (Game Boy Advance Sound Format): PSF container, version byte 0x22.
 *
 * A GSF holds an ARM program, not a pattern, so the cells stay empty and the song opens in the scope view.
 * Most songs are a few bytes (.minigsf) laid over a program their set shares (.gsflib), named by the `_lib` tag.
 * The song and every library it names travel as one buffer to the player (wasm/chip-players/gsf-wasm/src/gsf_wasm.c).
 */

import { songNameFromFilename } from '../songNameFromFilename';
import { FormatRefusedError } from '../FormatRefusedError';
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { ChannelData, InstrumentConfig } from '@/types';

/** The hardware's voices, in the order of the player's mute mask. */
const VOICES = ['Pulse 1', 'Pulse 2', 'Wave', 'Noise', 'Sample A', 'Sample B'];
const ROWS = 64;

const baseName = (path: string): string => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);

const startsWith = (bytes: Uint8Array, ...magic: number[]): boolean => bytes.length >= magic.length && magic.every((v, i) => bytes[i] === v);
const isPsf = (bytes: Uint8Array): boolean => startsWith(bytes, 0x50, 0x53, 0x46, 0x22); // "PSF" + version 0x22
/** "GSFB": a song packed with its libraries (packGsf), the form a saved project holds and opens again. */
const isPacked = (bytes: Uint8Array): boolean => startsWith(bytes, 0x47, 0x53, 0x46, 0x42);

export const isGsfFormat = (bytes: Uint8Array): boolean => isPsf(bytes) || isPacked(bytes);

/** The song's own file, the first of a pack. */
function songFile(bytes: Uint8Array): Uint8Array {
  if (!isPacked(bytes) || bytes.length < 12) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = 12 + view.getUint32(4, true);
  return bytes.subarray(start, start + view.getUint32(8, true));
}

/** The `key=value` lines after `[TAG]`, keys in lower case. */
export function readGsfTags(bytes: Uint8Array): Map<string, string> {
  const tags = new Map<string, string>();
  if (!isPsf(bytes) || bytes.length < 16) return tags;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const block = bytes.subarray(Math.min(bytes.length, 16 + view.getUint32(4, true) + view.getUint32(8, true)));
  // shortcut: tags without the utf8 mark are read as Western text, ask for the set's encoding when a Japanese set shows wrong letters
  const encoding = /\nutf8=/i.test(new TextDecoder('windows-1252').decode(block)) ? 'utf-8' : 'windows-1252';
  const text = new TextDecoder(encoding).decode(block);
  if (!text.startsWith('[TAG]')) return tags;
  for (const line of text.slice(5).split(/\r?\n/)) {
    const equals = line.indexOf('=');
    const key = line.slice(0, equals).trim().toLowerCase();
    if (equals > 0 && !tags.has(key)) tags.set(key, line.slice(equals + 1).trim());
  }
  return tags;
}

/** The library files a song names: `_lib`, `_lib2`, `_lib3` ... */
const libraryNames = (tags: Map<string, string>): string[] =>
  [...tags].filter(([key, value]) => /^_lib\d*$/.test(key) && value).map(([, value]) => value);

/** The song and every library it needs, as one buffer: "GSFB", then per file name length, data length, name, data. */
export function packGsf(song: Uint8Array, filename: string, companions: Map<string, ArrayBuffer>): ArrayBuffer {
  const byName = new Map([...companions].map(([path, data]) => [baseName(path).toLowerCase(), new Uint8Array(data)]));
  const files = new Map<string, Uint8Array>([[filename, song]]);
  const queue = libraryNames(readGsfTags(song));
  for (const wanted of queue) {
    if (files.has(wanted)) continue;
    const data = byName.get(baseName(wanted).toLowerCase());
    if (!data) {
      throw new FormatRefusedError(`${filename}: missing library file ${baseName(wanted)}. Open the song together with it, from the same folder.`);
    }
    if (!isPsf(data)) throw new FormatRefusedError(`${filename}: the library file ${baseName(wanted)} is damaged`);
    files.set(wanted, data);
    queue.push(...libraryNames(readGsfTags(data)));
  }

  const parts = [...files].map(([name, data]) => ({ name: new TextEncoder().encode(name), data }));
  const out = new Uint8Array(parts.reduce((sum, p) => sum + 8 + p.name.length + p.data.length, 4));
  const view = new DataView(out.buffer);
  out.set([0x47, 0x53, 0x46, 0x42]); // "GSFB"
  let at = 4;
  for (const { name, data } of parts) {
    view.setUint32(at, name.length, true);
    view.setUint32(at + 4, data.length, true);
    out.set(name, at + 8);
    out.set(data, at + 8 + name.length);
    at += 8 + name.length + data.length;
  }
  return out.buffer;
}

export function parseGsfFile(buffer: ArrayBuffer, filename: string, companions: Map<string, ArrayBuffer> = new Map()): TrackerSong {
  const bytes = new Uint8Array(buffer);
  const tags = readGsfTags(songFile(bytes));
  const gsfFileData = isPacked(bytes) ? buffer.slice(0) : packGsf(bytes, filename, companions);

  const instrument: InstrumentConfig = {
    id: 1, name: 'Game Boy Advance', type: 'synth', synthType: 'GsfSynth', effects: [], volume: 0, pan: 0,
  };
  const channels = VOICES.map((name, i): ChannelData => ({
    id: `ch${i}`, name, muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
    rows: Array.from({ length: ROWS }, () => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })),
  }));

  return {
    name: tags.get('title') || tags.get('game') || songNameFromFilename(filename),
    author: tags.get('artist') || undefined,
    format: 'MOD' as TrackerFormat,
    patterns: [{ id: 'p0', name: 'Pattern 1', length: ROWS, channels }],
    instruments: [instrument],
    songPositions: [0],
    songLength: 1,
    restartPosition: 0,
    numChannels: VOICES.length,
    initialSpeed: 6,
    initialBPM: 125,
    gsfFileData,
  };
}
