/**
 * Project file compression for .dbx files.
 *
 * Binary container format:
 *   [4 bytes] Magic: "DVBZ" (0x44 0x56 0x42 0x5A)
 *   [1 byte]  Version: 1, 2 or 3
 *   [4 bytes] Uncompressed size (little-endian uint32)
 *   [N bytes] Compressed body: deflate (versions 1 and 2) or LZMA (version 3)
 *
 * Version 1 body: the UTF-8 JSON.
 * Version 2 and 3 body: the JSON with every long base64 run taken out and stored once, as bytes. A song made from a
 * module holds the module twice and each sample up to three times; a .dbx was larger than its .mod.
 *   [4 bytes] text length, [text] the JSON, a run replaced by NUL index NUL (JSON never holds a raw NUL)
 *   [4 bytes] table length, [table] JSON: one BlobEntry per blob
 *   [bytes]   the stored blobs, one after another
 * Reading gives back the same JSON text, character for character, so no reader of a song sees a difference.
 *
 * Backward compatibility: if the first byte is NOT 'D' (0x44)
 * or magic doesn't match DVBZ, the data is treated as raw UTF-8 JSON.
 */

import pako from 'pako';
import lzmaWorker from 'lzma/src/lzma_worker.js'; // no ESM entry, see NanoExporter
import { base64ToBytes, bytesToBase64 } from '@/lib/persistence/typedJson';

const MAGIC = new Uint8Array([0x44, 0x56, 0x42, 0x5A]); // "DVBZ"
const VERSION_JSON = 1;
const VERSION_BLOBS = 2;
const VERSION_BLOBS_LZMA = 3;
const HEADER_SIZE = 9; // 4 magic + 1 version + 4 size

/**
 * shortcut: LZMA (a fifth smaller than deflate) runs on the main thread at about 1 MB a second, so a bigger body is
 * deflated; move it to a worker if big songs must be smaller too.
 */
const MAX_LZMA_BODY = 512 * 1024;

/** Shorter runs stay in the text: a marker, a table entry and the lost text matches cost more than they save. */
const MIN_BLOB_CHARS = 256;

/**
 * A stored blob's length, or a 16-bit WAV of an 8-bit sample another blob holds (a module's sample):
 * [blob index, offset in it, samples, bytes before the PCM, bytes after it]; only the bytes around the PCM are stored.
 */
type BlobEntry = number | [source: number, at: number, samples: number, head: number, tail: number];

/** One character per byte (windows-1252 maps all 256 apart), so the engine's own string search finds bytes. */
const byteText = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

/** Where the PCM of a WAV starts and how long it is; null when `bytes` is no WAV with 8-bit content in 16-bit samples. */
function widenedPcm(bytes: Uint8Array): { start: number; samples: Uint8Array } | null {
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 44 || text(0) !== 'RIFF' || text(8) !== 'WAVE') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let at = 12;
  while (at + 8 <= bytes.length && text(at) !== 'data') at += 8 + view.getUint32(at + 4, true);
  if (at + 8 > bytes.length) return null;
  const start = at + 8;
  const size = view.getUint32(at + 4, true);
  if (size < 2 || size % 2 || start + size > bytes.length) return null;
  const samples = new Uint8Array(size / 2);
  for (let i = 0; i < samples.length; i++) {
    if (bytes[start + 2 * i] !== 0) return null;
    samples[i] = bytes[start + 2 * i + 1];
  }
  return { start, samples };
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const withLength = (bytes: Uint8Array): Uint8Array[] => {
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, bytes.length, true);
  return [length, bytes];
};

/** The version 2 and 3 body, or null when the JSON holds no long base64 run. */
function packBlobs(json: string): Uint8Array | null {
  if (json.includes('\0')) return null;
  const indexOf = new Map<string, number>();
  const blobs: Uint8Array[] = [];
  const text = json.replace(/[A-Za-z0-9+/]{64,}={0,2}/g, (run) => {
    if (run.length < MIN_BLOB_CHARS || run.length % 4) return run;
    let index = indexOf.get(run);
    if (index === undefined) {
      const bytes = base64ToBytes(run);
      if (bytesToBase64(bytes) !== run) return run;
      index = blobs.push(bytes) - 1;
      indexOf.set(run, index);
    }
    return `\0${index}\0`;
  });
  if (blobs.length === 0) return null;

  const wavs = blobs.map(widenedPcm);
  const sources = blobs.flatMap((bytes, index) => (wavs[index] ? [] : [{ index, text: byteText(bytes) }]));
  const stored: Uint8Array[] = [];
  const table = blobs.map((bytes, index): BlobEntry => {
    const wav = wavs[index];
    if (wav) {
      const needle = byteText(wav.samples);
      for (const source of sources) {
        const at = source.text.indexOf(needle);
        if (at < 0) continue;
        const tail = bytes.subarray(wav.start + 2 * wav.samples.length);
        stored.push(bytes.subarray(0, wav.start), tail);
        return [source.index, at, wav.samples.length, wav.start, tail.length];
      }
    }
    stored.push(bytes);
    return bytes.length;
  });
  const encoder = new TextEncoder();
  return concat([...withLength(encoder.encode(text)), ...withLength(encoder.encode(JSON.stringify(table))), ...stored]);
}

/** The JSON text packBlobs was given. */
function unpackBlobs(body: Uint8Array): string {
  const view = new DataView(body.buffer, body.byteOffset, body.length);
  const decoder = new TextDecoder();
  let at = 0;
  const take = (length: number): Uint8Array => {
    if (at + length > body.length) throw new Error('The project file is cut short');
    at += length;
    return body.subarray(at - length, at);
  };
  const takeText = (): string => { const length = view.getUint32(at, true); at += 4; return decoder.decode(take(length)); };
  const text = takeText();
  const table = JSON.parse(takeText()) as BlobEntry[];
  const parts = table.map((entry) => (typeof entry === 'number' ? take(entry) : { head: take(entry[3]), tail: take(entry[4]) }));
  const base64 = table.map((entry, index) => {
    const part = parts[index];
    if (part instanceof Uint8Array) return bytesToBase64(part);
    const [source, from, samples] = entry as Exclude<BlobEntry, number>;
    const module = parts[source] as Uint8Array;
    const pcm = new Uint8Array(2 * samples);
    for (let i = 0; i < samples; i++) pcm[2 * i + 1] = module[from + i];
    return bytesToBase64(concat([part.head, pcm, part.tail]));
  });
  return text.replace(/\0(\d+)\0/g, (_, index) => base64[Number(index)]);
}

/**
 * Compress a JSON string into a DVBZ binary container.
 * Returns an ArrayBuffer suitable for Blob construction and file writing.
 */
export function compressProject(json: string): ArrayBuffer {
  const packed = packBlobs(json);
  const body = packed ?? new TextEncoder().encode(json);
  const lzma = packed !== null && packed.length <= MAX_LZMA_BODY;
  const compressed = lzma ? Uint8Array.from(lzmaWorker.LZMA.compress(body, 1)) : pako.deflate(body, { level: 9 });

  const result = new ArrayBuffer(HEADER_SIZE + compressed.length);
  const bytes = new Uint8Array(result);
  bytes.set(MAGIC, 0);
  bytes[4] = lzma ? VERSION_BLOBS_LZMA : packed ? VERSION_BLOBS : VERSION_JSON;
  new DataView(result).setUint32(5, body.length, true);
  bytes.set(compressed, HEADER_SIZE);

  return result;
}

/**
 * Decompress a project file from ArrayBuffer.
 * Handles both DVBZ compressed and raw JSON formats.
 */
export function decompressProject(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);

  // Check for DVBZ magic
  if (bytes.length >= HEADER_SIZE &&
      bytes[0] === MAGIC[0] && bytes[1] === MAGIC[1] &&
      bytes[2] === MAGIC[2] && bytes[3] === MAGIC[3]) {
    if (bytes[4] > VERSION_BLOBS_LZMA) throw new Error('This project was saved by a newer DEViLBOX');
    const compressed = bytes.subarray(HEADER_SIZE);
    if (bytes[4] === VERSION_BLOBS_LZMA) {
      const body = lzmaWorker.LZMA.decompress(compressed);
      return unpackBlobs(typeof body === 'string' ? new TextEncoder().encode(body) : Uint8Array.from(body));
    }
    const body = pako.inflate(compressed);
    return bytes[4] === VERSION_BLOBS ? unpackBlobs(body) : new TextDecoder().decode(body);
  }

  // Legacy: raw UTF-8 JSON
  const decoder = new TextDecoder();
  return decoder.decode(bytes);
}

/**
 * Check if an ArrayBuffer contains a DVBZ compressed project.
 */
export function isCompressedProject(data: ArrayBuffer): boolean {
  const bytes = new Uint8Array(data);
  return bytes.length >= HEADER_SIZE &&
    bytes[0] === MAGIC[0] && bytes[1] === MAGIC[1] &&
    bytes[2] === MAGIC[2] && bytes[3] === MAGIC[3];
}
