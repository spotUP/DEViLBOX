/**
 * The Google Fonts part of the cover designer: nothing asks Google before it is opened, only visible rows load a
 * preview, a picked family is kept by name and loaded again on reopening, a failure falls back with a message, and
 * the saved picture holds the files its text needs. Google, the font set of the page and the canvas are stand-ins.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CoverDesignerModal } from '../CoverDesignerModal';
import { COVER_STYLES, coverFontsFor } from '../coverArt';
import { coverFontRow, facesForText, fitText, textWidth } from '../coverFonts';
import { DEFAULT_COVER_LOOK, type CoverDesign } from '../coverDesign';
import { standaloneSvg } from '../coverExport';
import { googleAlias, googleCssAddress, loadGoogleFont, parseGoogleCss, titleWeight } from '../googleFonts';

const face = (file: string, range: string): string =>
  `@font-face {\n  font-family: 'X';\n  font-weight: 400;\n  src: url(https://fonts.gstatic.com/s/x/v1/${file}.woff2) format('woff2');\n  unicode-range: ${range};\n}\n`;
const CSS = face('cyrillic', 'U+0301, U+0400-045F') + face('latin-ext', 'U+0100-02BA') + face('latin', 'U+0000-00FF, U+0131');

const FAMILIES = [
  { family: 'Bungee', category: 'Display', popularity: 1, weights: [400] },
  { family: 'Roboto Slab', category: 'Serif', popularity: 2, weights: [100, 400, 900] },
  ...Array.from({ length: 500 }, (_, i) => ({ family: `Filler ${i}`, category: 'Sans Serif', popularity: 3 + i, weights: [400, 700] })),
];

let asked: { url: string; init?: RequestInit }[] = [];
let googleUp = true;
let listUp = true;
const toGoogle = () => asked.filter(({ url }) => /googleapis|gstatic/.test(url));
const pageFonts = new Set<{ family: string }>();

beforeEach(() => {
  asked = [];
  googleUp = true;
  listUp = true;
  pageFonts.clear();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    asked.push({ url: String(url), init });
    if (String(url).endsWith('/google-fonts')) return new Response(JSON.stringify(listUp ? { families: FAMILIES } : { error: 'no list today' }), { status: listUp ? 200 : 502 });
    if (/googleapis|gstatic/.test(String(url)) && !googleUp) throw new Error('offline');
    if (String(url).includes('googleapis')) return new Response(CSS);
    return new Response(new Uint8Array([1, 2, 3]));
  }));
  vi.stubGlobal('FontFace', class { family: string; constructor(family: string) { this.family = family; } });
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { add: (f: { family: string }) => pageFonts.add(f), delete: (f: { family: string }) => pageFonts.delete(f), load: vi.fn(async () => []) },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (t: string) => ({ width: t.length * 900 }) } as never);
  // The list box shows eight rows.
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(224);
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(260);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'fonts');
});

const open = () => render(
  <CoverDesignerModal isOpen onClose={() => {}} onTextChange={() => {}} onUseCover={() => {}} onSongFontChange={() => {}}
    text={{ title: 'Zz Song', artist: 'Zz Artist', label: '', year: '', note: '' }} />,
);
const titleFamily = () => Array.from(screen.getByTestId('mockup-flat').querySelectorAll('text')).find((t) => t.textContent?.includes('Zz'))?.getAttribute('font-family');
const browse = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Browse Google Fonts' }));
  await screen.findByRole('button', { name: 'Bungee' });
};

describe('Google Fonts in the cover designer', () => {
  it('asks Google for nothing before the part is opened, then only for the rows in view', async () => {
    open();
    await new Promise((r) => setTimeout(r, 250));
    expect(asked.filter(({ url }) => url.includes('google') || url.includes('gstatic'))).toEqual([]);
    expect(screen.getByText(/it sees your IP address/)).toBeTruthy();
    await browse();
    await waitFor(() => expect(toGoogle().length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 250));
    expect(toGoogle().length).toBeLessThan(15);
    expect(toGoogle()[0].url).toContain('&text=Bungee');
    for (const { init } of toGoogle()) expect(init).toMatchObject({ mode: 'cors', credentials: 'omit' });
  });

  it('searches the list and filters it by category', async () => {
    open();
    await browse();
    fireEvent.change(screen.getByLabelText('Search Google Fonts'), { target: { value: 'slab' } });
    expect(await screen.findByText('1 of 502 fonts')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bungee' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Search Google Fonts'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Category/ }));
    fireEvent.click(await screen.findByText('Display'));
    expect(await screen.findByText('1 of 502 fonts')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bungee' })).toBeTruthy();
  });

  it('sets the cover in the picked family and loads it again when the designer is reopened', async () => {
    const first = open();
    await browse();
    fireEvent.click(screen.getByRole('button', { name: 'Bungee' }));
    await waitFor(() => expect(titleFamily()).toContain(googleAlias('Bungee')));
    expect(screen.queryByTestId('cover-google-font')).toBeNull();
    expect(localStorage.getItem('devilbox-cover-look-v1')).toContain('google:400:Bungee');
    first.unmount();
    vi.mocked(document.fonts.load).mockClear();
    open();
    await waitFor(() => expect(document.fonts.load).toHaveBeenCalledWith(expect.stringContaining(googleAlias('Bungee')), 'Zz Artist Zz Song'));
    expect(titleFamily()).toContain(googleAlias('Bungee'));
  });

  it('falls back to the font of the style with a message when Google is out of reach, and recovers', async () => {
    localStorage.setItem('devilbox-cover-look-v1', JSON.stringify({ font: 'google:700:Zz Offline' }));
    googleUp = false;
    open();
    await waitFor(() => expect(screen.getByTestId('cover-google-font').textContent).toContain('Zz Offline did not load from Google Fonts (offline)'));
    expect(titleFamily()).toContain('Archivo');
    googleUp = true;
    // The connection comes back: the browser says so, no click needed.
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fireEvent(window, new Event('offline'));
    await waitFor(() => expect(titleFamily()).toContain(googleAlias('Zz Offline')));
    expect(screen.queryByTestId('cover-google-font')).toBeNull();
  });

  it('keeps the shipped fonts and says why when the list does not load', async () => {
    listUp = false;
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Browse Google Fonts' }));
    expect((await screen.findByRole('alert')).textContent).toContain('no list today');
    expect(titleFamily()).toContain('Archivo');
  });

  it('writes only the files the text needs into the picture', async () => {
    const design = (title: string): CoverDesign => ({ ...DEFAULT_COVER_LOOK, style: COVER_STYLES[0].value, title, artist: '', label: '', year: '', catalogue: '', note: '', font: 'google:400:Export Test' });
    await loadGoogleFont('google:400:Export Test', 'Zz');
    const files = (title: string) => coverFontsFor(design(title)).flatMap((f) => f.faces ?? []).map((f) => f.url.split('/').pop());
    expect(files('Zz')).toEqual(['latin.woff2']);
    expect(files('Zz \u0416')).toEqual(['cyrillic.woff2', 'latin.woff2']);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 10 10');
    const { text } = await standaloneSvg(svg, coverFontsFor(design('Zz')));
    expect(text).toContain(`font-family:'${googleAlias('Export Test')}';font-weight:400;src:url(data:font/woff2;base64,AQID) format('woff2');unicode-range:U+0000-00FF, U+0131;`);
    expect(text).not.toMatch(/url\((?!data:|#)/);
    // The widths come from the page, so the fitting holds for a loaded font too.
    const row = coverFontRow('google:400:Export Test');
    if (!row) throw new Error('no row');
    const fit = fitText('A Rather Long Song Title', row, 318, 190, 86);
    for (const line of fit.lines) expect(textWidth(line, row, fit.size)).toBeLessThanOrEqual(318.01);
  });

  it('lets no family name out of its address or its CSS string', () => {
    const nasty = `A&text=x'"};</style>(b)`;
    expect(new URL(googleCssAddress({ family: nasty, weight: 400 })).searchParams.get('family')).toBe(`${nasty}:wght@400`);
    expect(googleAlias(nasty)).toMatch(/^[\w-]+$/);
    expect(googleAlias('A B')).not.toBe(googleAlias('AB'));
    expect(() => parseGoogleCss("@font-face { src: url(https://example.com/x.woff2) format('woff2'); }")).toThrow('no font file');
  });

  it('reads ranges and picks the weight nearest to bold', () => {
    expect(facesForText([{ url: 'a', range: 'U+4??' }, { url: 'b', range: 'U+20AC' }], '\u0416').map((f) => f.url)).toEqual(['a']);
    expect(titleWeight([100, 400, 900])).toBe(900);
    expect(titleWeight([400])).toBe(400);
  });
});
