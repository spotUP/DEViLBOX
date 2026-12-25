/**
 * Cover designer: the design record, the background, colour and mockup lists, and the song data the art draws.
 * The style list lives in the art module (coverArt.tsx), so a new set of art brings its own styles.
 * No demo data here: everything a cover shows comes from Song Metadata or from the open song.
 */
import { isSupportedFormat } from '@/lib/import/formatFilenameMatcher';
import type { SongInfo } from '@typedefs/project';

export const COVER_SIZE = 600;

export const COVER_BACKGROUNDS = [
  { value: 'plain', label: 'Plain' },
  { value: 'pattern', label: 'Pattern data' },
  { value: 'waveform', label: 'Waveform' },
  { value: 'picture', label: 'Uploaded picture' },
] as const;
export type CoverBackgroundId = (typeof COVER_BACKGROUNDS)[number]['value'];

export interface CoverPalette {
  value: string;
  label: string;
  /** Paper stock, text ink, quiet detail and the two printing inks of the cover art. Art colours, not theme tokens. */
  bg: string; ink: string; dim: string; accent: string; accent2: string;
  /** How one ink lies over another: inks darken on a light stock, light inks add up on a dark one. */
  blend: 'multiply' | 'screen';
}

/** Two inks on a paper stock each, as a small label would print them. An unknown stored value opens as the first one. */
export const COVER_PALETTES: CoverPalette[] = [
  { value: 'grey-board', label: 'Grey Board, Red and Blue', bg: '#d8d9d4', ink: '#1d2130', dim: '#a4a6a2', accent: '#ff4a2b', accent2: '#2b46d6', blend: 'multiply' },
  { value: 'pink-stock', label: 'Pink Stock, Green and Red', bg: '#efb9c2', ink: '#16241d', dim: '#c98f9a', accent: '#0f6a4c', accent2: '#e2311d', blend: 'multiply' },
  { value: 'mint-stock', label: 'Mint Stock, Rust and Violet', bg: '#cfe4d8', ink: '#1c2322', dim: '#9fbcad', accent: '#c2471c', accent2: '#5a3fc0', blend: 'multiply' },
  { value: 'photocopy', label: 'Photocopy, Black and Grey', bg: '#f3f3f1', ink: '#0c0c0c', dim: '#c4c4c1', accent: '#0c0c0c', accent2: '#9b9b97', blend: 'multiply' },
  { value: 'blue-stock', label: 'Blue Stock, Yellow and Coral', bg: '#17284a', ink: '#f2eee4', dim: '#3d5486', accent: '#f1bd2c', accent2: '#f0705c', blend: 'screen' },
  { value: 'green-stock', label: 'Green Stock, Pink and Lime', bg: '#24493a', ink: '#f4ecdc', dim: '#47705d', accent: '#f6a2b4', accent2: '#cfe05a', blend: 'screen' },
];

export const COVER_MOCKUPS = [
  { value: 'flat', label: 'Flat cover' },
  { value: 'vinyl', label: 'Vinyl with sleeve' },
  { value: 'cd', label: 'CD case' },
  { value: 'cassette', label: 'Cassette with inlay' },
] as const;
export type CoverMockupId = (typeof COVER_MOCKUPS)[number]['value'];

/** The text of a cover. Every field but `catalogue` is a Song Metadata field (see COVER_TEXT_FIELDS). */
export interface CoverText {
  title: string;
  artist: string;
  label: string;
  year: string;
  catalogue: string;
  note: string;
}
export type CoverTextKey = keyof CoverText;

/**
 * Where each cover text lives in Song Metadata: `meta` is a top-level field, `info` a SongInfo field.
 * `catalogue` has no home there, so it lasts only while the designer is open.
 */
export const COVER_TEXT_FIELDS: { key: CoverTextKey; label: string; wide?: boolean; home: { meta: 'name' | 'author' } | { info: Exclude<keyof SongInfo, 'cover' | 'coverFont'> } | null }[] = [
  { key: 'title', label: 'Title', wide: true, home: { meta: 'name' } },
  { key: 'artist', label: 'Artist', wide: true, home: { meta: 'author' } },
  { key: 'label', label: 'Label', home: { info: 'label' } },
  { key: 'year', label: 'Release Date', home: { info: 'releaseDate' } },
  { key: 'catalogue', label: 'Catalogue number', wide: true, home: null },
  { key: 'note', label: 'Greetings', wide: true, home: { info: 'greetings' } },
];

/** What the art draws from the open song. Empty lists mean the song has none: the art then draws nothing there. */
export interface CoverSongData {
  /** The shown pattern as text, one string per row. */
  patternRows: string[];
  /** One sample of the song, -1..1. */
  wave: number[];
  /** Instrument names in instrument order, empty names kept. */
  sampleNames: string[];
  /** The first bytes of the loaded module file. */
  fileBytes: number[];
}
export const EMPTY_SONG_DATA: CoverSongData = { patternRows: [], wave: [], sampleNames: [], fileBytes: [] };

export interface CoverDesign extends CoverText {
  /** A style value of the art module; an unknown one draws the art module's first style. */
  style: string;
  background: CoverBackgroundId;
  palette: string;
  /** Uploaded picture as a data URL; null until one is picked. */
  picture: string | null;
  /** Percent of the style's own title size. */
  titleSize: number;
  /** Percent: how strongly the background shows. */
  strength: number;
  /** First pattern row, or the waveform offset, shown in the background. */
  position: number;
  frame: boolean;
  /** A value of COVER_FONT_TABLE or `google:<weight>:<family>` for title and artist, or the style's own font; an unknown or unloaded one is the style's own. */
  font: string;
}

/** The look of a new cover (no text: that comes from Song Metadata). */
export const DEFAULT_COVER_LOOK: Omit<CoverDesign, CoverTextKey | 'style'> = {
  background: 'plain',
  palette: 'grey-board',
  picture: null,
  titleSize: 100,
  strength: 60,
  position: 0,
  frame: false,
  font: 'style',
};

export const paletteOf = (design: CoverDesign): CoverPalette =>
  COVER_PALETTES.find((p) => p.value === design.palette) ?? COVER_PALETTES[0];

/** Label, year and catalogue number on one line, empty ones left out. */
export const metaLine = (d: CoverDesign): string => [d.label, d.year, d.catalogue].filter((t) => t.trim()).join(' / ');

const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
export const hexByte = hex2;

export interface HexRow { offset: string; bytes: number[]; ascii: string }

/** `bytes` as dump rows; a file shorter than the dump leaves short or missing rows, nothing is padded in. */
export function hexRows(bytes: number[], rows: number, perRow = 8): HexRow[] {
  const out: HexRow[] = [];
  for (let r = 0; r < rows && r * perRow < bytes.length; r++) {
    const slice = bytes.slice(r * perRow, (r + 1) * perRow);
    out.push({
      offset: (r * perRow).toString(16).toUpperCase().padStart(4, '0'),
      bytes: slice,
      ascii: slice.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join(''),
    });
  }
  return out;
}

/** The song title without the module file's extension: a song that names itself nowhere is titled after its file. */
export const coverTitle = (title: string): string => {
  const ext = /^.*\S\.([a-z0-9]{1,12})$/i.exec(title.trim())?.[1];
  return ext && (/^dbx$/i.test(ext) || isSupportedFormat(`song.${ext}`)) ? title.trim().slice(0, -ext.length - 1) : title;
};

/** A file name from the title: letters and digits kept, the rest to dashes. */
export const pictureFileName = (title: string, mockup: CoverMockupId): string =>
  `${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cover'}-${mockup}.png`;
