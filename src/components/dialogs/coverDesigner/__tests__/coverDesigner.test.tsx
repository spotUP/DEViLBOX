/**
 * The cover designer behind the cover box of Song Metadata: its text is Song Metadata's text (read and written),
 * the drawn cover is stored through the uploaded-cover path, the saved picture carries its fonts, and a song
 * without data gets no invented pattern rows, waveform, sample names or file bytes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Pattern, TrackerCell } from '@typedefs/tracker';

const { coverFromFile } = vi.hoisted(() => ({
  coverFromFile: vi.fn(async (file: File) => { void file; return { mime: 'image/png', base64: 'QUJD' }; }),
}));
vi.mock('@/lib/song/songInfo', async (original) => ({ ...(await original<typeof import('@/lib/song/songInfo')>()), coverFromFile }));

import { SongMetadataModal } from '../../SongMetadataModal';
import { useProjectStore } from '@stores/useProjectStore';
import { existsSync } from 'node:fs';
import { COVER_FONTS, COVER_STYLES, CoverArt, coverFontsFor, styleOf } from '../coverArt';
import { COVER_FONT_OPTIONS, COVER_FONT_TABLE, fitText, textWidth } from '../coverFonts';
import { FlatMockup } from '../coverMockups';
import { COVER_BACKGROUNDS, COVER_PALETTES, DEFAULT_COVER_LOOK, EMPTY_SONG_DATA, coverTitle, hexRows, type CoverDesign, type CoverSongData } from '../coverDesign';
import { standaloneSvg } from '../coverExport';
import { patternRowsText } from '../coverSongData';

const NO_TEXT = { title: '', artist: '', label: '', year: '', catalogue: '', note: '' };
const design = (over: Partial<CoverDesign> = {}): CoverDesign => ({ ...DEFAULT_COVER_LOOK, ...NO_TEXT, style: COVER_STYLES[0].value, ...over });

// Font files are read once per page, so the list of fetched addresses runs over the whole file.
const fetched: string[] = [];
beforeEach(() => {
  coverFromFile.mockClear();
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    fetched.push(String(url));
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
  }));
});
afterEach(() => { cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('cover designer', () => {
  it('reads its text from Song Metadata and writes it back there', () => {
    useProjectStore.getState().setMetadata({ name: 'Zz Song', author: 'Zz Artist', info: { label: 'Zz Label', releaseDate: '1994', greetings: 'hello\nall' } });
    render(<SongMetadataModal isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Design Cover' }));

    const flat = screen.getByTestId('mockup-flat');
    // A title is set on several lines, so the words are compared without the spaces between them.
    for (const shown of ['Zz Song', 'Zz Artist', 'Zz Label', '1994', 'hello all']) expect(flat.textContent?.replace(/\s/g, '')).toContain(shown.replace(/\s/g, ''));
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Zz Song');

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New Title' } });
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'New Label' } });
    fireEvent.change(screen.getByLabelText('Greetings'), { target: { value: 'line one\nline two' } });
    expect(screen.getByTestId('mockup-flat').textContent?.replace(/\s/g, '')).toContain('NewTitle');

    fireEvent.click(screen.getByRole('button', { name: 'Back to Song Metadata' }));
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('New Title');
    // Nothing reaches the song before Save of Song Metadata.
    expect(useProjectStore.getState().metadata.name).toBe('Zz Song');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const saved = useProjectStore.getState().metadata;
    expect(saved.name).toBe('New Title');
    expect(saved.info?.label).toBe('New Label');
    expect(saved.info?.greetings).toBe('line one\nline two');
    expect(saved.info?.releaseDate).toBe('1994');
  });

  it('leaves a module file extension off the cover, and nothing else', () => {
    for (const [title, shown] of [['shades2.sun', 'shades2'], ['Awake.hyb', 'Awake'], ['kq1 dance.sci', 'kq1 dance'], ['a.b.mod', 'a.b'], ['Song.dbx', 'Song'],
      ['Vol. 2', 'Vol. 2'], ['Version 1.5', 'Version 1.5'], ['Mr. Mod', 'Mr. Mod'], ['.mod', '.mod'], ['Plain', 'Plain'], ['The End.', 'The End.']]) expect(coverTitle(title)).toBe(shown);
  });

  it('stores the drawn cover through the uploaded-cover path, on Save of Song Metadata', async () => {
    // jsdom draws nothing: the image, the canvas and the object address are stand-ins.
    vi.stubGlobal('Image', class { src = ''; decode = async () => {}; });
    URL.createObjectURL = vi.fn(() => 'blob:cover');
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => {} } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, done: BlobCallback) {
      done(new Blob([`${this.width}x${this.height}`], { type: 'image/png' }));
    });

    useProjectStore.getState().setMetadata({ name: 'Zz Song', author: 'Zz Artist', info: undefined });
    render(<SongMetadataModal isOpen onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Design Cover' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use as song cover' }));

    // Back in Song Metadata with the cover shown; the song has it only after Save.
    const shown = await waitFor(() => screen.getByAltText('Cover'));
    expect(shown.getAttribute('src')).toBe('data:image/png;base64,QUJD');
    expect(coverFromFile).toHaveBeenCalledTimes(1);
    const file = coverFromFile.mock.calls[0][0];
    expect(file.type).toBe('image/png');
    expect(file.size).toBe('600x600'.length); // the art alone at 600 pixels, not the mockup
    expect(useProjectStore.getState().metadata.info?.cover).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(useProjectStore.getState().metadata.info?.cover).toEqual({ mime: 'image/png', base64: 'QUJD' });
  });

  it('writes every font of the art into the picture as data', async () => {
    const { container } = render(<FlatMockup design={design({ title: 'Zz Song' })} />);
    const svg = container.querySelector<SVGSVGElement>('[data-testid="mockup-flat"]');
    if (!svg) throw new Error('no mockup');
    const { text, width, height } = await standaloneSvg(svg, COVER_FONTS, 2);
    expect([width, height]).toEqual([1360, 1360]);
    const files = COVER_FONTS.flatMap((f) => f.files);
    expect([...new Set(fetched.map((u) => u.split('/').pop()))].sort()).toEqual([...files].sort());
    expect(text.match(/@font-face/g)?.length).toBe(files.length);
    for (const font of COVER_FONTS) expect(text).toContain(`font-family:'${font.family}';font-weight:${font.weight};src:url(data:font/woff2;base64,AQID)`);
    expect(text).not.toMatch(/url\((?!data:|#)/); // nothing left to load from outside the picture
    // Every family the art asks for is one of the embedded ones (or the generic fallback).
    const asked = new Set(Array.from(text.matchAll(/font-family="([^"]+)"/g), (m) => m[1].split(',')[0].replace(/'/g, '').trim()));
    for (const family of asked) expect(COVER_FONTS.map((f) => f.family)).toContain(family);
  });

  it('a font that does not load fails the picture instead of saving other lettering', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) })));
    const { container } = render(<FlatMockup design={design()} />);
    const svg = container.querySelector<SVGSVGElement>('svg');
    if (!svg) throw new Error('no mockup');
    await expect(standaloneSvg(svg, [{ family: 'Zz', weight: 400, files: ['zz-missing.woff2'] }])).rejects.toThrow('zz-missing.woff2');
  });

  it('sets title and artist in the chosen font and writes that font into the picture', async () => {
    const chosen = design({ title: 'Zz Song', artist: 'Zz Artist', font: 'press-start' });
    const { container } = render(<FlatMockup design={chosen} />);
    const title = Array.from(container.querySelectorAll('text')).find((t) => t.textContent?.includes('Zz'));
    expect(title?.getAttribute('font-family')).toContain('PressStart2P');
    expect(coverFontsFor(chosen).map((f) => f.files).flat()).toContain('pressstart2p.ttf');
    expect(coverFontsFor(design())).toEqual(COVER_FONTS); // style default: nothing extra to load
    const svg = container.querySelector<SVGSVGElement>('[data-testid="mockup-flat"]');
    if (!svg) throw new Error('no mockup');
    const { text } = await standaloneSvg(svg, coverFontsFor(chosen));
    expect(text).toContain("font-family:'PressStart2P';font-weight:400;src:url(data:font/ttf;base64,AQID) format('truetype')");
    expect(fetched.some((u) => u.endsWith('/pressstart2p.ttf'))).toBe(true);
  });

  it('keeps every font of the table inside its box, from measured glyph widths of files that exist', () => {
    expect(COVER_FONT_OPTIONS[0]).toEqual({ value: 'style', label: 'Style default' });
    expect(COVER_FONT_OPTIONS.length).toBe(COVER_FONT_TABLE.length + 1);
    for (const row of COVER_FONT_TABLE) {
      for (const file of row.files) expect(existsSync(`public/fonts/${file}`), file).toBe(true);
      expect(row.licence).not.toBe('');
      if (typeof row.widths === 'string') expect(row.widths.split(' ').length, row.name).toBe(95);
      const fit = fitText('A Rather Long Song Title Indeed', row, 318, 190, 86);
      expect(fit.lines.join(' '), row.name).toBe('A Rather Long Song Title Indeed');
      for (const line of fit.lines) expect(textWidth(line, row, fit.size), row.name).toBeLessThanOrEqual(318.01);
      expect(fit.lines.length * fit.size * 0.95, row.name).toBeLessThanOrEqual(190.01);
    }
  });

  it('opens a stored design that names a removed style, scheme or font with ones that exist', () => {
    const markup = (d: CoverDesign): string => {
      const { container, unmount } = render(<svg><CoverArt id="t" design={d} /></svg>);
      const out = container.innerHTML;
      unmount();
      return out;
    };
    const stored = design({ title: 'Zz', style: 'raster-bars', palette: 'night', font: 'gone-font' });
    expect(styleOf(stored)).toBe(COVER_STYLES[0].value);
    expect(COVER_STYLES.map((s) => s.value)).not.toContain('raster-bars');
    expect(markup(stored)).toBe(markup(design({ title: 'Zz', style: COVER_STYLES[0].value, palette: COVER_PALETTES[0].value, font: 'style' })));
  });

  it('draws no song data for an empty song, in any style on any background', () => {
    for (const { value: style } of COVER_STYLES) {
      for (const { value: background } of COVER_BACKGROUNDS) {
        const { container, unmount } = render(<svg><CoverArt id="t" design={design({ style, background })} song={EMPTY_SONG_DATA} /></svg>);
        expect(container.querySelectorAll('[data-testid="cover-background-pattern"] text').length).toBe(0);
        for (const line of Array.from(container.querySelectorAll('polyline'))) expect(line.getAttribute('points')).toBe('');
        expect(container.textContent).not.toMatch(/[A-G][-#]\d/); // no note anywhere
        if (style === 'hex-dump') expect(container.textContent).toBe('');
        unmount();
      }
    }
    expect(hexRows([], 10)).toEqual([]);
    expect(patternRowsText(undefined)).toEqual([]);
  });

  it('draws the song data it is given', () => {
    const cell = (note: number, instrument: number): TrackerCell => ({ note, instrument, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 } as TrackerCell);
    const pattern = { id: 'p', name: 'p', length: 2, channels: [{ rows: [cell(49, 1), cell(0, 0)] }] } as unknown as Pattern;
    const rows = patternRowsText(pattern);
    expect(rows).toEqual(['00 C-4 01 ...', '01 ... .. ...']);
    const song: CoverSongData = { patternRows: rows, wave: [0, 0.5, -0.5, 0], sampleNames: ['zz kick'], fileBytes: [0x4d, 0x2e, 0x4b, 0x2e] };
    const drawn = (style: string, background: CoverDesign['background']) => {
      const { container, unmount } = render(<svg><CoverArt id="t" design={design({ style, background })} song={song} /></svg>);
      const out = { text: container.textContent ?? '', points: container.querySelector('polyline')?.getAttribute('points') ?? '' };
      unmount();
      return out;
    };
    expect(drawn('pattern-page', 'pattern').text).toContain('00 C-4 01 ...');
    expect(drawn('scope', 'plain').points).not.toBe('');
    expect(drawn('sample-list', 'plain').text).toContain('zz kick');
    expect(drawn('hex-dump', 'plain').text).toContain('M.K.');
    expect(hexRows(song.fileBytes, 10)).toEqual([{ offset: '0000', bytes: [0x4d, 0x2e, 0x4b, 0x2e], ascii: 'M.K.' }]);
  });
});
