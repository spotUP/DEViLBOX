/**
 * Cover designer: fonts of the Google Fonts library, loaded from Google when one is picked. No file is shipped.
 * The family list comes from our own server (server/src/routes/googleFonts.ts); stylesheets and font files come
 * from Google straight to the browser. Everything is fetched in CORS mode, which a cross-origin isolated page allows.
 *
 * In the page a family gets a name of its own (`googleAlias`), so Google's Inter never replaces the Inter of the
 * app, and no name from the list is ever written into CSS or SVG as it is.
 */
import { API_URL } from '@/lib/apiBase';
import { addLoadedCoverFont, removeLoadedCoverFont, type CoverFontFace } from './coverFonts';

export interface GoogleFamily { family: string; category: string; popularity: number; weights: number[] }
export interface GoogleFontPick { family: string; weight: number }

/** Sent with every request to Google: no cookies, no address of the page. */
export const GOOGLE_REQUEST: RequestInit = { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' };

/** The weight a title is set in: the one nearest to bold. */
export const titleWeight = (weights: number[]): number =>
  weights.reduce((best, w) => (Math.abs(w - 700) < Math.abs(best - 700) ? w : best));

/** What a design stores for a Google font: `google:<weight>:<family>`. */
export const googleFontValue = ({ family, weight }: GoogleFontPick): string => `google:${weight}:${family}`;

export function parseGoogleFontValue(value: string): GoogleFontPick | null {
  const match = /^google:(\d{1,4}):(.+)$/.exec(value);
  return match ? { weight: Number(match[1]), family: match[2] } : null;
}

/** A name for the page and the picture made of letters, digits, dashes and underscores only; different for every family. */
export const googleAlias = (family: string, kind: 'font' | 'preview' = 'font'): string =>
  `google-${kind}-${family.replace(/[^A-Za-z0-9]/g, (c) => `_${c.charCodeAt(0).toString(16)}_`)}`;

/** The css2 address of one family in one weight; with `text` only the glyphs of that text. */
export const googleCssAddress = ({ family, weight }: GoogleFontPick, text?: string): string =>
  `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}&display=block${text === undefined ? '' : `&text=${encodeURIComponent(text)}`}`;

/** The font files a css2 answer names. Only woff2 files on Google's font server are taken. */
export function parseGoogleCss(css: string): CoverFontFace[] {
  const faces: CoverFontFace[] = [];
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const url = /url\(\s*['"]?(https:\/\/fonts\.gstatic\.com\/[\w\-.~:/?&=%+,]+)['"]?\s*\)\s*format\(\s*['"]woff2['"]\s*\)/.exec(body)?.[1];
    const range = /unicode-range:\s*([Uu0-9A-Fa-f+\-?,\s]+)/.exec(body)?.[1].trim();
    if (url) faces.push({ url, range: range || 'U+0-10FFFF' });
  }
  if (!faces.length) throw new Error('Google Fonts sent no font file');
  return faces;
}

export async function fetchGoogleFamilies(): Promise<GoogleFamily[]> {
  const response = await fetch(`${API_URL}/google-fonts`);
  const data = await response.json().catch(() => null) as { families?: GoogleFamily[]; error?: string } | null;
  if (!response.ok) throw new Error(data?.error ?? `the server returned ${response.status}`);
  if (!Array.isArray(data?.families)) throw new Error('the server sent no font list');
  return data.families;
}

interface LoadedFamily { faces: CoverFontFace[]; pageFaces: FontFace[] }

/** Makes the font known to the page. The browser reads a file only when a text needs it. */
async function addToPage(alias: string, pick: GoogleFontPick, text?: string): Promise<LoadedFamily> {
  const response = await fetch(googleCssAddress(pick, text), GOOGLE_REQUEST);
  if (!response.ok) throw new Error(`Google Fonts returned ${response.status}`);
  const faces = parseGoogleCss(await response.text());
  const pageFaces = faces.map(({ url, range }) =>
    new FontFace(alias, `url(${url}) format('woff2')`, { weight: String(pick.weight), unicodeRange: range, display: 'block' }));
  pageFaces.forEach((face) => document.fonts.add(face));
  return { faces, pageFaces };
}

/** Families the page knows, by page name and weight. A failed one is forgotten, so the next ask tries again. */
const known = new Map<string, Promise<LoadedFamily>>();

async function load(alias: string, pick: GoogleFontPick, shown: string, subset?: string): Promise<CoverFontFace[]> {
  const key = `${alias}:${pick.weight}`;
  const entry = known.get(key) ?? addToPage(alias, pick, subset);
  known.set(key, entry);
  try {
    const { faces } = await entry;
    await document.fonts.load(`${pick.weight} 100px "${alias}"`, shown);
    return faces;
  } catch (e) {
    if (known.get(key) === entry) known.delete(key);
    void entry.then(({ pageFaces }) => pageFaces.forEach((face) => document.fonts.delete(face)), () => {});
    throw e;
  }
}

/**
 * Loads the font a design names, with the files `text` needs, and hands it to the cover art with widths measured
 * in the page. Rejects when Google does not answer: the art then sets the text in the style's own font.
 */
export async function loadGoogleFont(value: string, text: string): Promise<void> {
  const pick = parseGoogleFontValue(value);
  if (!pick) throw new Error('This is not a Google font');
  const alias = googleAlias(pick.family);
  try {
    const faces = await load(alias, pick, text);
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('No drawing surface to measure the font');
    context.font = `${pick.weight} 1000px "${alias}", sans-serif`;
    addLoadedCoverFont({
      value, name: pick.family, family: alias, weight: pick.weight, files: [], faces,
      licence: 'Open licence, see fonts.google.com', widths: (t) => context.measureText(t).width,
    });
  } catch (e) {
    removeLoadedCoverFont(value);
    throw e;
  }
}

/** Loads just the glyphs of the family's own name; resolves with the page name to show it in. */
export async function loadGooglePreview(family: GoogleFamily): Promise<string> {
  const alias = googleAlias(family.family, 'preview');
  await load(alias, { family: family.family, weight: titleWeight(family.weights) }, family.family, family.family);
  return alias;
}
