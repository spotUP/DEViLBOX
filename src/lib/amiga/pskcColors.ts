/**
 * Sample colours in a MOD, as ProTracker 2.3FC by PSK stores them: the file
 * ends with ASCII "PSKc" and 32 big-endian Amiga colour words 0x0RGB (68 bytes).
 * Entry 0 is the default colour (every sample without its own); entries 1..31
 * are samples 1..31. An entry equal to entry 0 means "no own colour".
 */

const TAG = 'PSKc';
export const PSKC_CHUNK_BYTES = 4 + 32 * 2;
/** Entry 0 when DEViLBOX writes the chunk: a neutral grey (PT2.3FC's own default comes from PT.CONF). */
const DEFAULT_WORD = 0x0aaa;
/** PT2.3FC writes 0xFFFF for a sample with no colour of its own. */
const NO_COLOR = 0xffff;

function wordToHex(w: number): string {
  return '#' + [(w >> 8) & 15, (w >> 4) & 15, w & 15].map((n) => (n * 17).toString(16).padStart(2, '0')).join('');
}

function hexToWord(hex: string): number | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
  const n = (i: number) => Math.round(parseInt(h.slice(i, i + 2), 16) / 17);
  return (n(0) << 8) | (n(2) << 4) | n(4);
}

/** The 32 raw words of a trailing PSKc chunk; null when the file has none. */
export function readPSKcWords(buffer: ArrayBuffer): number[] | null {
  if (buffer.byteLength < PSKC_CHUNK_BYTES) return null;
  const view = new DataView(buffer, buffer.byteLength - PSKC_CHUNK_BYTES);
  if (String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)) !== TAG) return null;
  return Array.from({ length: 32 }, (_, i) => view.getUint16(4 + i * 2));
}

/** A sample's own colour from its word: 0xFFFF and the default (entry 0) mean none. */
function ownColor(words: number[], sample: number): string | undefined {
  const w = words[sample];
  return w === undefined || w === NO_COLOR || (w & 0x0fff) === (words[0] & 0x0fff) ? undefined : wordToHex(w);
}

/** Colours (CSS hex) by sample number 1..31 from the chunk's words. */
export function colorsFromPSKcWords(words: number[]): Map<number, string> {
  const colors = new Map<number, string>();
  for (let i = 1; i < 32; i++) { const c = ownColor(words, i); if (c) colors.set(i, c); }
  return colors;
}

/**
 * The PSKc chunk for these sample colours (index = sample number 1..31).
 * `asRead` is the chunk the file had: a sample whose colour is unchanged keeps
 * its word (0xFFFF, a default-equal entry), so an unedited chunk is written
 * byte-exact. Null when there was no chunk and no instrument has a colour.
 */
export function buildPSKcChunk(colorOf: (sample: number) => string | undefined, asRead?: number[]): Uint8Array | null {
  const own: (number | null)[] = [];
  for (let i = 1; i < 32; i++) {
    const c = colorOf(i);
    own.push(asRead && c === ownColor(asRead, i) ? null : c ? hexToWord(c) : null);
  }
  if (!asRead && own.every((w) => w === null)) return null;
  // Entry 0 must differ from every own colour, or that sample reads back as "no colour".
  let def = asRead ? asRead[0] : DEFAULT_WORD;
  while (own.some((w) => w !== null && (w & 0x0fff) === (def & 0x0fff))) def = ((def & 0x0fff) + 1) & 0x0fff;
  const words = [def, ...own.map((w, i) => {
    if (w !== null) return w;
    // Unchanged: the word as read, unless it named the old default and the default moved; cleared: the default.
    const old = asRead?.[i + 1];
    if (old !== undefined && colorOf(i + 1) === ownColor(asRead!, i + 1)) {
      return old !== NO_COLOR && (old & 0x0fff) === (asRead![0] & 0x0fff) ? def : old;
    }
    return def;
  })];
  const out = new Uint8Array(PSKC_CHUNK_BYTES);
  for (let i = 0; i < 4; i++) out[i] = TAG.charCodeAt(i);
  words.forEach((w, i) => { out[4 + i * 2] = w >> 8; out[5 + i * 2] = w & 0xff; });
  return out;
}
