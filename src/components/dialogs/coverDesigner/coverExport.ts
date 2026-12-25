/**
 * Cover designer: the drawn SVG as a picture. The fonts of the art are written into the SVG as data first,
 * because an SVG drawn as an image cannot load the fonts of the page.
 */
import type { SongCover } from '@typedefs/project';
import { bytesToBase64, coverFromFile } from '@/lib/song/songInfo';
import { normalizeUrl } from '@/utils/urlUtils';
import type { CoverFont } from './coverArt';
import { GOOGLE_REQUEST } from './googleFonts';

const fontCssCache = new Map<string, Promise<string>>();

/** What CSS calls a font file type, where that is not the file ending. */
const CSS_FORMAT: Record<string, string> = { ttf: 'truetype', otf: 'opentype' };

async function fontFaceRule(font: CoverFont, address: string, name: string, range?: string, init?: RequestInit): Promise<string> {
  let source = address;
  let kind = name.endsWith('.ttf') ? 'ttf' : 'woff2';
  if (address.startsWith('data:')) kind = address.slice('data:font/'.length, address.indexOf(';')); // an own font is data already
  else {
    const response = await fetch(address, init);
    if (!response.ok) throw new Error(`Font ${name} did not load (${response.status})`);
    source = `data:font/${kind};base64,${bytesToBase64(new Uint8Array(await response.arrayBuffer()))}`;
  }
  return `@font-face{font-family:'${font.family}';font-weight:${font.weight};src:url(${source}) format('${CSS_FORMAT[kind] ?? kind}');${range ? `unicode-range:${range};` : ''}}`;
}

async function buildFontCss(fonts: CoverFont[]): Promise<string> {
  const faces = await Promise.all(fonts.flatMap((font) => [
    // Same family and weight twice: the later face is asked first and the earlier one fills its missing characters.
    ...font.files.map((file) => fontFaceRule(font, normalizeUrl(`/fonts/${file}`), file)),
    ...(font.faces ?? []).map(({ url, range }) => fontFaceRule(font, url, font.family, range, GOOGLE_REQUEST)),
  ]));
  return faces.join('\n');
}

/** The @font-face rules of `fonts` with the font files inside them. Read once per font list; a failed read is retried. */
export function coverFontCss(fonts: CoverFont[]): Promise<string> {
  const key = fonts.flatMap((f) => [...f.files, ...(f.faces ?? []).map((face) => face.url)]).join('|');
  let css = fontCssCache.get(key);
  if (!css) {
    css = buildFontCss(fonts);
    css.catch(() => fontCssCache.delete(key));
    fontCssCache.set(key, css);
  }
  return css;
}

/** The SVG as a file of its own, `scale` times its viewBox size, with `fonts` embedded. Works on a nested SVG too. */
export async function standaloneSvg(svg: SVGSVGElement, fonts: CoverFont[], scale = 1): Promise<{ text: string; width: number; height: number }> {
  const [, , w, h] = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  if (!w || !h) throw new Error('The picture has no size');
  const css = await coverFontCss(fonts);
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.removeAttribute('x');
  copy.removeAttribute('y');
  copy.removeAttribute('class');
  copy.setAttribute('width', String(w * scale));
  copy.setAttribute('height', String(h * scale));
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = css;
  copy.insertBefore(style, copy.firstChild);
  return { text: new XMLSerializer().serializeToString(copy), width: w * scale, height: h * scale };
}

/** The drawn SVG as a PNG, `scale` times its viewBox size. */
export async function svgToPng(svg: SVGSVGElement, fonts: CoverFont[], scale = 2): Promise<Blob> {
  const { text, width, height } = await standaloneSvg(svg, fonts, scale);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No drawing surface for the picture');
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Could not encode the picture');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The cover art as a song cover: drawn at its own 600 pixels, then through the same path as an uploaded cover. */
export async function coverFromSvg(art: SVGSVGElement, fonts: CoverFont[]): Promise<SongCover> {
  return coverFromFile(new File([await svgToPng(art, fonts, 1)], 'cover.png', { type: 'image/png' }));
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
