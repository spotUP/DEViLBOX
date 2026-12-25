/**
 * The own font of a cover: a font file the user picked. It stays on this computer and is saved in the song
 * (SongInfo.coverFont, next to the finished cover). Once loaded it is a cover font like a Google one, with
 * widths measured in the page, so fitting, mockups and the saved picture need nothing of their own for it.
 */
import type { SongCoverFont } from '@typedefs/project';
import { bytesToBase64 } from '@/lib/song/songInfo';
import { addLoadedCoverFont, coverFontRow, removeLoadedCoverFont, type CoverFontRow } from './coverFonts';

/** Largest font file taken. In the song it takes a third more (base64), so at most 2.7 MB. */
export const OWN_FONT_MAX_BYTES = 2_000_000;

/** A song holds one own font, so the page needs one name for it. */
const PAGE_FAMILY = 'CoverOwnFont';
const WEIGHT = 400;
const PREFIX = 'own:';

/** The design value of an own font; it holds the shown name, so a song without the file can still say which font is missing. */
export const ownFontValue = (font: SongCoverFont): string => PREFIX + font.name;
export const ownFontName = (value: string): string | null => (value.startsWith(PREFIX) ? value.slice(PREFIX.length) : null);

const FORMATS: Record<string, SongCoverFont['format']> = {
  '\0\x01\0\0': 'ttf', true: 'ttf', OTTO: 'otf', wOFF: 'woff', wOF2: 'woff2',
};
const tagAt = (bytes: Uint8Array, at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));

/** The bytes of the `name` table; a WOFF 2 file keeps it packed in a way the browser cannot unpack for us. */
async function nameTable(bytes: Uint8Array, format: SongCoverFont['format']): Promise<Uint8Array<ArrayBuffer> | null> {
  if (format === 'woff2') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const woff = format === 'woff';
  const [first, step] = woff ? [44, 20] : [12, 16];
  for (let i = 0, at = first; i < view.getUint16(woff ? 12 : 4); i++, at += step) {
    if (tagAt(bytes, at) !== 'name') continue;
    const start = view.getUint32(at + (woff ? 4 : 8));
    const length = view.getUint32(at + (woff ? 8 : 12));
    const table = bytes.slice(start, start + length);
    if (!woff || length === view.getUint32(at + 12)) return table;
    const unpacked = new Response(table).body?.pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(unpacked).arrayBuffer());
  }
  return null;
}

/** The family name inside a font file: name 16 (typographic family) before name 1, Windows and Unicode text before old Mac text. */
async function familyName(bytes: Uint8Array, format: SongCoverFont['format']): Promise<string> {
  try {
    const table = await nameTable(bytes, format);
    if (!table) return '';
    const view = new DataView(table.buffer);
    const texts = view.getUint16(4);
    let best = { rank: 0, name: '' };
    for (let i = 0, at = 6; i < view.getUint16(2); i++, at += 12) {
      const platform = view.getUint16(at), language = view.getUint16(at + 4), id = view.getUint16(at + 6);
      if (id !== 1 && id !== 16) continue;
      const start = texts + view.getUint16(at + 10);
      const text = new TextDecoder(platform === 1 ? 'macintosh' : 'utf-16be').decode(table.subarray(start, start + view.getUint16(at + 8)));
      const rank = 1 + (id === 16 ? 4 : 0) + (platform === 1 ? 0 : 2) + (language === 0x409 || language === 0 ? 1 : 0);
      if (rank > best.rank && text.trim()) best = { rank, name: text };
    }
    return best.name;
  } catch { return ''; } // a damaged name table: the file name is shown
}

/** Reads and checks a picked font file. Rejects with a reason in plain words. */
export async function readOwnFont(file: File): Promise<SongCoverFont> {
  if (file.size > OWN_FONT_MAX_BYTES) throw new Error(`${file.name} is ${(file.size / 1e6).toFixed(1)} MB. A font file can be ${OWN_FONT_MAX_BYTES / 1e6} MB at most, because it is saved in the song`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const tag = tagAt(bytes, 0);
  if (tag === 'ttcf') throw new Error(`${file.name} holds several fonts in one file. Choose a file with one font`);
  const format = FORMATS[tag];
  if (!format) throw new Error(`${file.name} is not a font file. Choose a TTF, OTF, WOFF or WOFF2 file`);
  const face = pageFace(bytes);
  await face.load().catch(() => { throw new Error(`${file.name} is damaged, or not a font this browser can use`); });
  const name = (await familyName(bytes, format)).replace(/\s+/g, ' ').trim() || file.name.replace(/\.[^.]*$/, '');
  return { name: name.slice(0, 80), format, base64: bytesToBase64(bytes) };
}

const pageFace = (bytes: Uint8Array): FontFace => new FontFace(PAGE_FAMILY, bytes as Uint8Array<ArrayBuffer>, { weight: String(WEIGHT), display: 'block' });

/** Makes the own font of a song known to the page and to the cover art. Resolves with the way to take it out again. */
export async function loadOwnFont(font: SongCoverFont): Promise<() => void> {
  const face = await pageFace(Uint8Array.from(atob(font.base64), (c) => c.charCodeAt(0))).load();
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('No drawing surface to measure the font');
  document.fonts.add(face);
  const value = ownFontValue(font);
  const row: CoverFontRow = {
    value, name: font.name, family: PAGE_FAMILY, weight: WEIGHT, files: [], licence: 'Chosen by the user',
    faces: [{ url: `data:font/${font.format};base64,${font.base64}`, range: 'U+0-10FFFF' }],
    widths: (t) => {
      context.font = `${WEIGHT} 1000px "${PAGE_FAMILY}", sans-serif`;
      return context.measureText(t).width;
    },
  };
  addLoadedCoverFont(row);
  return () => {
    document.fonts.delete(face);
    if (coverFontRow(value) === row) removeLoadedCoverFont(value); // a later load of the same font stays
  };
}
