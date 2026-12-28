/**
 * Cover designer draft: the design record, the style, background and colour lists, the demo song data
 * behind the "pattern data" and "waveform" backgrounds, and the picture export.
 * Draft code: the drafts page has no song loaded, so pattern rows and waveform here are demo data.
 */

export const COVER_SIZE = 600;

export const COVER_STYLES = [
  { value: 'pattern-page', label: 'Pattern Page' },
  { value: 'disk-label', label: 'Disk Label' },
  { value: 'scope', label: 'Scope Trace' },
  { value: 'raster-bars', label: 'Raster Bars' },
  { value: 'sample-list', label: 'Sample List' },
  { value: 'hex-dump', label: 'Hex Dump' },
] as const;
export type CoverStyleId = (typeof COVER_STYLES)[number]['value'];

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
  /** Ground, text, quiet detail and the two accents of the cover art. Art colours, not theme tokens. */
  bg: string; ink: string; dim: string; accent: string; accent2: string;
}

export const COVER_PALETTES: CoverPalette[] = [
  { value: 'night', label: 'Night', bg: '#0b0d12', ink: '#e8eaf0', dim: '#3a4152', accent: '#ff5a36', accent2: '#36c5ff' },
  { value: 'workbench', label: 'Workbench', bg: '#0055aa', ink: '#ffffff', dim: '#3a7cc4', accent: '#ff8800', accent2: '#000022' },
  { value: 'phosphor', label: 'Phosphor', bg: '#06140b', ink: '#b6ffcf', dim: '#1f5a37', accent: '#39ff88', accent2: '#d7ff5a' },
  { value: 'print', label: 'Print', bg: '#f1efe9', ink: '#15151a', dim: '#b9b4a6', accent: '#d4311f', accent2: '#1f4fd4' },
  { value: 'copper', label: 'Copper', bg: '#1a0b2e', ink: '#ffe9f6', dim: '#5b2a7a', accent: '#ff3fa4', accent2: '#ffd23f' },
];

export const COVER_MOCKUPS = [
  { value: 'flat', label: 'Flat cover' },
  { value: 'vinyl', label: 'Vinyl with sleeve' },
  { value: 'cd', label: 'CD case' },
  { value: 'cassette', label: 'Cassette with inlay' },
] as const;
export type CoverMockupId = (typeof COVER_MOCKUPS)[number]['value'];

export interface CoverDesign {
  title: string;
  artist: string;
  label: string;
  year: string;
  catalogue: string;
  note: string;
  style: CoverStyleId;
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
}

export const DEFAULT_COVER_DESIGN: CoverDesign = {
  title: 'Midnight Raster',
  artist: 'spot',
  label: 'Up Rough',
  year: '2026',
  catalogue: 'UR-064',
  note: 'Greetings to everyone who still counts in hex',
  style: 'pattern-page',
  background: 'pattern',
  palette: 'night',
  picture: null,
  titleSize: 100,
  strength: 60,
  position: 0,
  frame: false,
};

export const paletteOf = (design: CoverDesign): CoverPalette =>
  COVER_PALETTES.find((p) => p.value === design.palette) ?? COVER_PALETTES[0];

/** Label, year and catalogue number on one line, empty ones left out. */
export const metaLine = (d: CoverDesign): string => [d.label, d.year, d.catalogue].filter((t) => t.trim()).join(' / ');

/** A font size that keeps `text` inside `width`; `factor` is the font's average glyph width per size unit. */
export const fitSize = (text: string, width: number, max: number, factor: number): number =>
  Math.min(max, width / (Math.max(text.length, 1) * factor));

// --- Demo song data (shown as demo in the draft; the product reads the loaded song) ---

export const DEMO_PATTERN_ROWS = 64;
const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
const EMPTY_CELL = '--- .. ...';
const BASS = ['C-2', 'C-2', 'D#2', 'C-2', 'G-2', 'C-2', 'A#1', 'G-1'];
const LEAD = ['C-4', 'D#4', 'G-4', 'A#4', 'G-4', 'D#4', 'F-4', 'D-4'];

/** One demo pattern row as text: row number, then four channels of note, instrument and effect. */
export function demoPatternRow(row: number): string {
  const r = ((row % DEMO_PATTERN_ROWS) + DEMO_PATTERN_ROWS) % DEMO_PATTERN_ROWS;
  const kick = r % 4 === 0 ? 'C-2 01 C40' : r % 16 === 10 ? 'C-2 01 C20' : EMPTY_CELL;
  const bass = r % 2 === 0 ? `${BASS[(r >> 1) % BASS.length]} 02 ${r % 8 === 6 ? '103' : 'A04'}` : EMPTY_CELL;
  const lead = (r * 5) % 3 !== 1 ? `${LEAD[(r * 3 + (r >> 3)) % LEAD.length]} 03 ${r % 16 === 12 ? '4A6' : '...'}` : EMPTY_CELL;
  const hats = r % 4 === 2 ? 'F#3 04 C30' : r % 8 === 7 ? 'F#3 04 E93' : EMPTY_CELL;
  return `${hex2(r)} ${kick} ${bass} ${lead} ${hats}`;
}

/** Demo waveform, -1..1, `count` points starting `offset` points in: a decaying two-partial tone that repeats. */
export function demoWave(count: number, offset: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const t = (i + offset) / 96;
    const env = 0.25 + 0.75 * Math.exp(-3 * (t % 1));
    return env * (0.7 * Math.sin(t * Math.PI * 14) + 0.3 * Math.sin(t * Math.PI * 46 + 1));
  });
}

export interface HexRow { offset: string; bytes: number[]; ascii: string }

/** The cover text as the bytes a module header would hold: UTF-8, fields split by a zero byte, zero padded. */
export function hexRows(fields: string[], rows: number, perRow = 8): HexRow[] {
  const bytes = Array.from(new TextEncoder().encode(fields.join('\0'))).slice(0, rows * perRow);
  while (bytes.length < rows * perRow) bytes.push(0);
  return Array.from({ length: rows }, (_, r) => {
    const slice = bytes.slice(r * perRow, (r + 1) * perRow);
    return {
      offset: (r * perRow).toString(16).toUpperCase().padStart(4, '0'),
      bytes: slice,
      ascii: slice.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join(''),
    };
  });
}

export const hexByte = hex2;

// --- Picture export ---

/** A file name from the title: letters and digits kept, the rest to dashes. */
export const pictureFileName = (title: string, mockup: CoverMockupId): string =>
  `${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cover'}-${mockup}.png`;

/** The drawn SVG as a PNG, `scale` times its viewBox size. */
export async function svgToPng(svg: SVGSVGElement, scale = 2): Promise<Blob> {
  const { width, height } = svg.viewBox.baseVal;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', String(width * scale));
  copy.setAttribute('height', String(height * scale));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No drawing surface for the picture');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Could not encode the picture');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
