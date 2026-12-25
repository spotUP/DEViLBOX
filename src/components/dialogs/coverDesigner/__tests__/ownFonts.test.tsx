/**
 * An own font in the cover designer: checked before it is taken, used like a loaded font, saved in the song with the
 * cover, written into the picture, and a visible note when a song has no file for it. The font set of the page and
 * the canvas are stand-ins; the font files are the ones the app ships.
 */
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SongCoverFont } from '@typedefs/project';
import { useProjectStore } from '@stores/useProjectStore';
import { SongMetadataModal } from '../../SongMetadataModal';
import { COVER_STYLES, coverFontsFor } from '../coverArt';
import { DEFAULT_COVER_LOOK } from '../coverDesign';
import { standaloneSvg } from '../coverExport';
import { OWN_FONT_MAX_BYTES, loadOwnFont, ownFontValue, readOwnFont } from '../ownFonts';

const PRESS_START = new Uint8Array(readFileSync('public/fonts/pressstart2p.ttf'));
const file = (bytes: Uint8Array | string, name: string): File => new File([bytes as BlobPart], name);
const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const SONG_FONT: SongCoverFont = { name: 'Zz Own', format: 'ttf', base64: base64(PRESS_START) };

/** A WOFF file with only a packed name table: the family name in Windows text. */
function woffNamed(family: string): Uint8Array {
  const text = Buffer.from(family, 'utf16le').swap16();
  const table = Buffer.alloc(18 + text.length + 200);
  [0, 1, 18, 3, 1, 0x409, 1, text.length, 0].forEach((v, i) => table.writeUInt16BE(v, i * 2));
  text.copy(table, 18);
  const packed = deflateSync(table);
  const head = Buffer.alloc(64);
  head.write('wOFF', 0, 'latin1');
  head.writeUInt16BE(1, 12);
  head.write('name', 44, 'latin1');
  [64, packed.length, table.length].forEach((v, i) => head.writeUInt32BE(v, 48 + i * 4));
  return new Uint8Array(Buffer.concat([head, packed]));
}

let damaged = false;
const pageFonts = new Set<{ family: string }>();
beforeEach(() => {
  damaged = false;
  pageFonts.clear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))));
  vi.stubGlobal('FontFace', class {
    family: string;
    constructor(family: string) { this.family = family; }
    async load() { if (damaged) throw new Error('bad'); return this; }
  });
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { add: (f: { family: string }) => pageFonts.add(f), delete: (f: { family: string }) => pageFonts.delete(f), load: vi.fn(async () => []) },
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (t: string) => ({ width: t.length * 900 }) } as never);
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'fonts');
});

const openDesigner = (coverFont?: SongCoverFont) => {
  useProjectStore.getState().setMetadata({ name: 'Zz Song', author: 'Zz Artist', info: coverFont && { coverFont } });
  const view = render(<SongMetadataModal isOpen onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Design Cover' }));
  return view;
};
const titleFamily = () => Array.from(screen.getByTestId('mockup-flat').querySelectorAll('text')).find((t) => t.textContent?.includes('Zz'))?.getAttribute('font-family');
const pick = (f: File) => fireEvent.change(screen.getByLabelText('Font file'), { target: { files: [f] } });
const saveSong = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Back to Song Metadata' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  return useProjectStore.getState().metadata.info?.coverFont;
};

describe('own fonts in the cover designer', () => {
  it('names a font by its family, or by its file when the file holds no readable name', async () => {
    expect(await readOwnFont(file(PRESS_START, 'x.ttf'))).toEqual({ name: 'Press Start 2P', format: 'ttf', base64: base64(PRESS_START) });
    expect(await readOwnFont(file(woffNamed('Zz Packed'), 'x.woff'))).toMatchObject({ name: 'Zz Packed', format: 'woff' });
    expect(await readOwnFont(file('wOF2 and more bytes', 'My Font.woff2'))).toMatchObject({ name: 'My Font', format: 'woff2' });
    expect(await readOwnFont(file('OTTO', 'Cut.otf'))).toMatchObject({ name: 'Cut', format: 'otf' });
  });

  it('refuses a file that is too large, not a font, a collection, or damaged, and says why', async () => {
    await expect(readOwnFont(file(new Uint8Array(OWN_FONT_MAX_BYTES + 1), 'big.ttf'))).rejects.toThrow('2 MB at most');
    await expect(readOwnFont(file('<html>', 'page.ttf'))).rejects.toThrow('page.ttf is not a font file');
    await expect(readOwnFont(file('ttcf....', 'many.ttf'))).rejects.toThrow('several fonts');
    damaged = true;
    await expect(readOwnFont(file(PRESS_START, 'bad.ttf'))).rejects.toThrow('bad.ttf is damaged');
  });

  it('sets the cover in a loaded file, saves the file in the song, and shows it again on reopening', async () => {
    const first = openDesigner();
    pick(file(PRESS_START, 'x.ttf'));
    await waitFor(() => expect(titleFamily()).toContain('CoverOwnFont'));
    expect(saveSong()).toEqual({ name: 'Press Start 2P', format: 'ttf', base64: base64(PRESS_START) });
    first.unmount();
    expect(pageFonts.size).toBe(0);
    openDesigner(useProjectStore.getState().metadata.info?.coverFont);
    await waitFor(() => expect(titleFamily()).toContain('CoverOwnFont'));
    expect(screen.queryByTestId('cover-own-font')).toBeNull();
  });

  it('shows why a file is refused and keeps the cover as it was', async () => {
    openDesigner();
    const before = titleFamily();
    pick(file('hello', 'notes.ttf'));
    expect((await screen.findByTestId('cover-own-font')).textContent).toContain('notes.ttf is not a font file');
    expect(titleFamily()).toBe(before);
    expect(saveSong()).toBeUndefined();
  });

  it('removes the font from the cover and from the song', async () => {
    openDesigner(SONG_FONT);
    await waitFor(() => expect(titleFamily()).toContain('CoverOwnFont'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Own Font' }));
    await waitFor(() => expect(titleFamily()).not.toContain('CoverOwnFont'));
    expect(screen.queryByTestId('cover-own-font')).toBeNull();
    expect(saveSong()).toBeUndefined();
  });

  it('uses the font of the style with a note when the song does not hold the file', () => {
    localStorage.setItem('devilbox-cover-look-v1', JSON.stringify({ font: 'own:Zz Gone' }));
    openDesigner();
    expect(screen.getByTestId('cover-own-font').textContent).toContain('Zz Gone is not saved in this song');
    expect(titleFamily()).toContain('Archivo');
  });

  it('writes the font into the picture without a request', async () => {
    const remove = await loadOwnFont(SONG_FONT);
    const design = { ...DEFAULT_COVER_LOOK, style: COVER_STYLES[0].value, title: 'Zz', artist: '', label: '', year: '', catalogue: '', note: '', font: ownFontValue(SONG_FONT) };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 10 10');
    const { text } = await standaloneSvg(svg, coverFontsFor(design));
    remove();
    expect(text).toContain(`font-family:'CoverOwnFont';font-weight:400;src:url(data:font/ttf;base64,${SONG_FONT.base64}) format('truetype');`);
    for (const [url] of vi.mocked(fetch).mock.calls) expect(String(url)).not.toMatch(/^data:/);
  });
});
