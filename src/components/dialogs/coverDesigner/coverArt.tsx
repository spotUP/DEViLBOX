/**
 * Cover designer: the cover art itself, drawn in a 600 by 600 SVG box, with the list of its styles and the
 * fonts it is set in. This file and coverMockups.tsx are the swappable art: the window reads COVER_STYLES and
 * coverFontsFor from here and passes only `design` and `song`.
 *
 * Third design round: every cover is a two-ink print on a paper stock. One large form per cover, cut by the
 * edge of the sheet; the second ink lies over the first and the key line sits a little off its plate. The
 * forms are the song's own data (its most played note, its sample, its instrument names, its file bytes), and
 * every offset and tilt comes from a number seeded by that data, so one song always gives one cover.
 * The saved picture carries the fonts inside it (coverExport.ts), so it looks the same on every computer.
 */
import React from 'react';
import {
  COVER_SIZE, EMPTY_SONG_DATA, hexByte, hexRows, metaLine, paletteOf,
  type CoverDesign, type CoverPalette, type CoverSongData,
} from './coverDesign';
import { coverFontRow, facesForText, fitText, textWidth, type CoverFontFace, type CoverFontRow } from './coverFonts';

export const COVER_STYLES = [
  { value: 'pattern-page', label: 'Pattern Page' },
  { value: 'disk-label', label: 'Disk Label' },
  { value: 'scope', label: 'Scope Trace' },
  { value: 'sample-list', label: 'Sample List' },
  { value: 'hex-dump', label: 'Hex Dump' },
] as const;
export type CoverStyleId = (typeof COVER_STYLES)[number]['value'];

export interface CoverFont { family: string; weight: number; /** File names in public/fonts. */ files: string[]; /** Files on another server. */ faces?: CoverFontFace[] }

const tableFont = (value: string): CoverFontRow => {
  const row = coverFontRow(value);
  if (!row) throw new Error(`Cover font ${value} is not in the font table`);
  return row;
};
/** The font of every style until another one is chosen, and the font of the large data forms. */
const DISPLAY_ROW = tableFont('archivo');
const MONO_ROW = tableFont('jetbrains-mono');

/** The font faces every cover and mockup uses, whatever font is chosen. */
// eslint-disable-next-line react-refresh/only-export-components -- the font list belongs to the art
export const COVER_FONTS: CoverFont[] = [
  { family: DISPLAY_ROW.family, weight: DISPLAY_ROW.weight, files: DISPLAY_ROW.files },
  { family: MONO_ROW.family, weight: 400, files: ['JetBrainsMono-400-latin-ext.woff2', 'JetBrainsMono-400-latin.woff2'] },
  { family: MONO_ROW.family, weight: MONO_ROW.weight, files: MONO_ROW.files },
];

/** The font of title and artist: the chosen one, or the style's own. */
// eslint-disable-next-line react-refresh/only-export-components -- shared with the mockups
export const titleFontOf = (design: CoverDesign): CoverFontRow => coverFontRow(design.font) ?? DISPLAY_ROW;

/** Every font face the drawn design asks for; the picture export embeds exactly these. */
// eslint-disable-next-line react-refresh/only-export-components -- the font list belongs to the art
export function coverFontsFor(design: CoverDesign): CoverFont[] {
  const { family, weight, files, faces } = titleFontOf(design);
  if (faces) return [...COVER_FONTS, { family, weight, files, faces: facesForText(faces, `${design.artist} ${design.title}`) }];
  return COVER_FONTS.some((f) => f.family === family && f.weight === weight) ? COVER_FONTS : [...COVER_FONTS, { family, weight, files }];
}

// eslint-disable-next-line react-refresh/only-export-components -- shared with the mockups
export const fontProps = (row: CoverFontRow): { fontFamily: string; fontWeight: number } => ({ fontFamily: `'${row.family}', sans-serif`, fontWeight: row.weight });
export const MONO = `'${MONO_ROW.family}', monospace`;
/** The size that keeps small print inside `width`, never above `max`. */
// eslint-disable-next-line react-refresh/only-export-components -- shared with the mockups
export const monoSize = (text: string, width: number, max: number): number => Math.min(max, width / Math.max(textWidth(text, MONO_ROW, 1), 0.01));
const DISPLAY = fontProps(DISPLAY_ROW);
const S = COVER_SIZE;
const f1 = (n: number): string => n.toFixed(1);

/** Repeatable number source. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One number per song, from its data alone: the same song draws the same cover, whatever its text says. */
// eslint-disable-next-line react-refresh/only-export-components -- shared with the mockups
export function coverSeed(song: CoverSongData): number {
  let h = 0x811c9dc5;
  const eat = (text: string) => { for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0; };
  eat(song.fileBytes.join(','));
  eat(song.sampleNames.join('|'));
  eat(song.patternRows.slice(0, 64).join('|'));
  return h;
}

interface LayerProps { d: CoverDesign; p: CoverPalette; id: string; song: CoverSongData; seed: number; face: CoverFontRow }

/** The song's sample at `t` (0..1), 0 when there is none. */
const waveAt = (wave: number[], t: number): number => (wave.length ? wave[Math.min(wave.length - 1, Math.max(0, Math.floor(t * wave.length)))] : 0);

/** `count` points of the song's sample starting `offset` points in (it wraps); no sample, no points. */
const wavePoints = (wave: number[], count: number, offset: number, x0: number, x1: number, y: number, amp: number): string =>
  (wave.length ? Array.from({ length: count }, (_, i) => wave[(i + offset) % wave.length]) : []).map((v, i) => `${f1(x0 + ((x1 - x0) * i) / (count - 1))},${f1(y - v * amp)}`).join(' ');

/** A line through `points` as an unsteady hand draws it. */
const handLine = (points: [number, number][], rand: () => number, shake: number): string =>
  points.map(([x, y], i) => `${i ? 'L' : 'M'}${f1(x + (rand() - 0.5) * shake)} ${f1(y + (rand() - 0.5) * shake)}`).join('');

/** A ring drawn by hand around a point: a little more than one turn, so its ends cross. */
const handRing = (cx: number, cy: number, r: number, rand: () => number): string => {
  const start = rand() * Math.PI * 2;
  return handLine(Array.from({ length: 30 }, (_, i): [number, number] => {
    const a = start + (i / 26) * Math.PI * 2;
    const rr = r * (1 + i * 0.006);
    return [cx + Math.cos(a) * rr * 1.12, cy + Math.sin(a) * rr * 0.9];
  }), rand, r * 0.09);
};

/** The print filters: ink with an uneven edge and small dry spots, and the tooth of the paper. */
const PrintDefs: React.FC<{ id: string; seed: number }> = ({ id, seed }) => (
  <defs>
    <filter id={`${id}-ink`} x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency={0.03} numOctaves={2} seed={seed % 97} result="wobble" />
      <feDisplacementMap in="SourceGraphic" in2="wobble" scale={4} xChannelSelector="R" yChannelSelector="G" result="cut" />
      <feTurbulence type="fractalNoise" baseFrequency={0.85} numOctaves={2} seed={(seed >> 3) % 89} result="dust" />
      <feColorMatrix in="dust" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 9 -5.6" result="holes" />
      <feComposite in="cut" in2="holes" operator="out" />
    </filter>
    <filter id={`${id}-tooth`} x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency={0.7} numOctaves={3} seed={(seed >> 5) % 83} />
      <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1.6 -0.72" />
    </filter>
  </defs>
);

/** The chosen background: nothing, pattern rows, stacked waveform traces or the uploaded picture, as a quiet first print. */
const Background: React.FC<LayerProps> = ({ d, p, song }) => {
  const strength = d.strength / 100;
  if (d.background === 'pattern') {
    return (
      <g fontFamily={MONO} fontSize={13} fill={p.dim} opacity={strength} data-testid="cover-background-pattern">
        {Array.from({ length: 32 }, (_, i) => {
          const text = song.patternRows[d.position + i];
          return text === undefined ? null : <text key={i} x={22} y={26 + i * 18.5}>{text}</text>;
        })}
      </g>
    );
  }
  if (d.background === 'waveform') {
    return (
      <g fill="none" strokeLinejoin="round" stroke={p.dim} strokeWidth={1.5} opacity={strength} data-testid="cover-background-waveform">
        {Array.from({ length: 5 }, (_, i) => <polyline key={i} points={wavePoints(song.wave, 200, d.position * 6 + i * 37, -4, S + 4, 70 + i * 118, 44)} />)}
      </g>
    );
  }
  if (d.background === 'picture' && d.picture) {
    return <image href={d.picture} x={0} y={0} width={S} height={S} preserveAspectRatio="xMidYMid slice" opacity={strength} data-testid="cover-background-picture" />;
  }
  return null;
};

interface TitleBox { x: number; top: number; width: number; height: number; max: number; lines?: number; fill: string }

/**
 * Title set tight and large, artist small under it, both in the chosen font and measured to fit.
 * Returns the drawing and the y where it ends.
 */
function setTitle({ d, face }: LayerProps, box: TitleBox): { el: React.ReactNode; bottom: number; right: number } {
  const fit = fitText(d.title, face, box.width, box.height, box.max * (d.titleSize / 100), box.lines ?? 3);
  const step = fit.size * 0.95;
  const titleBottom = box.top + fit.lines.length * step;
  const artistSize = d.artist.trim() ? Math.min(Math.max(fit.size * 0.3, 15), 24, box.width / Math.max(textWidth(d.artist, face, 1), 0.01)) : 0;
  const bottom = titleBottom + (artistSize ? artistSize * 1.5 : 0);
  const right = box.x + Math.max(0, ...fit.lines.map((l) => textWidth(l, face, fit.size)), textWidth(d.artist, face, artistSize));
  return {
    bottom,
    right,
    el: (
      <g fill={box.fill}>
        {fit.lines.map((line, i) => <text key={i} x={box.x} y={f1(box.top + fit.size * 0.8 + i * step)} {...fontProps(face)} fontSize={f1(fit.size)}>{line}</text>)}
        {artistSize > 0 && <text x={box.x} y={f1(titleBottom + artistSize * 1.1)} {...fontProps(face)} fontSize={f1(artistSize)}>{d.artist}</text>}
      </g>
    ),
  };
}

/** The catalogue number as a rubber stamp: pressed on by hand, so tilted and not quite even. */
const Stamp: React.FC<{ text: string; x: number; y: number; turn: number; color: string; id: string }> = ({ text, x, y, turn, color, id }) => {
  if (!text.trim()) return null;
  const width = textWidth(text, MONO_ROW, 17) + 22;
  return (
    <g transform={`translate(${x} ${y}) rotate(${f1(turn)})`} filter={`url(#${id}-ink)`} opacity={0.9}>
      <rect width={f1(width)} height={32} rx={3} fill="none" stroke={color} strokeWidth={2.6} />
      <text x={11} y={22.5} fontFamily={MONO} fontWeight={700} fontSize={17} fill={color}>{text}</text>
    </g>
  );
};

/** The printer's marks at one corner of the sheet, half cut away: a register cross and a patch of each ink. */
const SheetMarks: React.FC<{ p: CoverPalette; x: number; y: number }> = ({ p, x, y }) => (
  <g>
    <path d={`M${x - 9} ${y}h18M${x} ${y - 9}v18`} stroke={p.ink} strokeWidth={0.8} />
    <circle cx={x} cy={y} r={5} fill="none" stroke={p.ink} strokeWidth={0.8} />
    <rect x={x + 16} y={y - 4} width={9} height={9} fill={p.accent} />
    <rect x={x + 25} y={y - 4} width={9} height={9} fill={p.accent2} />
  </g>
);

const NOTE = /[A-G][-#]\d/g;

/** The note the song plays most, printed as large as the sheet and cut by its edge; the pattern runs down a strip of the second ink. */
const PatternPage: React.FC<LayerProps> = (props) => {
  const { d, p, id, song, seed } = props;
  const rand = rng(seed);
  const counts = new Map<string, number>();
  for (const row of song.patternRows) for (const note of row.match(NOTE) ?? []) counts.set(note, (counts.get(note) ?? 0) + 1);
  const big = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const rows = song.patternRows.slice(d.position, d.position + 43);
  const lean = (rand() - 0.5) * 2.6;
  const slipX = 4 + rand() * 5, slipY = -(3 + rand() * 4);
  const bigTurn = -3 - rand() * 4;
  const title = setTitle(props, { x: 32, top: 34, width: 318, height: 190, max: 86, fill: p.ink });
  const bigText = { x: -22, y: 596, fontSize: 410, letterSpacing: -16, ...DISPLAY };
  return (
    <g>
      <g transform={`rotate(${f1(lean)} 470 300)`}>
        <rect x={376} y={-20} width={186} height={640} fill={p.accent2} filter={`url(#${id}-ink)`} />
      </g>
      <g style={{ mixBlendMode: p.blend }} transform={`rotate(${f1(bigTurn)} 0 600)`}>
        <text {...bigText} fill={p.accent} filter={`url(#${id}-ink)`}>{big}</text>
      </g>
      <g transform={`rotate(${f1(bigTurn)} 0 600) translate(${f1(slipX)} ${f1(slipY)})`}>
        <text {...bigText} fill="none" stroke={p.ink} strokeWidth={1.3}>{big}</text>
      </g>
      <g transform={`rotate(${f1(lean)} 470 300)`}>
        <g fontFamily={MONO} fontSize={10} fill={p.bg}>
          {rows.map((row, i) => <text key={i} x={387} y={f1(30 + i * 13.5)}>{row.slice(0, 27)}</text>)}
        </g>
        {/* Ticked by hand: every row that plays the large note */}
        {big && rows.map((row, i) => (row.includes(big)
          ? <path key={i} d={handLine([[352, 28 + i * 13.5], [361, 31 + i * 13.5], [371, 22 + i * 13.5]], rand, 2.4)} fill="none" stroke={p.ink} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
          : null))}
      </g>
      {title.el}
      <text x={32} y={f1(title.bottom + 20)} fontFamily={MONO} fontSize={monoSize(metaLine(d), 318, 10.5)} fill={p.ink}>{metaLine(d)}</text>
      <text transform="translate(581 26) rotate(90)" fontFamily={MONO} fontSize={monoSize(d.note, 556, 9.5)} fill={p.ink}>{d.note}</text>
      <SheetMarks p={p} x={22} y={300 + Math.floor(rand() * 40)} />
    </g>
  );
};

/** A disk cut from one ink, too large for the sheet, its shutter in the second ink; the text sits on its paper label. */
const DiskLabel: React.FC<LayerProps> = (props) => {
  const { d, p, id, song, seed } = props;
  const rand = rng(seed);
  const tilt = -11 + rand() * 5;
  const slipX = -(4 + rand() * 5), slipY = 3 + rand() * 4;
  const body = 'M0 0H566L600 34V660H0Z';
  const title = setTitle(props, { x: 62, top: 216, width: 404, height: 132, max: 74, lines: 2, fill: p.ink });
  const serial = song.fileBytes.slice(0, 8).map(hexByte).join(' ');
  return (
    <g>
      <Stamp text={d.catalogue} x={40} y={66} turn={-7 + rand() * 4} color={p.accent2} id={id} />
      <g transform={`translate(82 150) rotate(${f1(tilt)})`}>
        <path d={body} fill={p.accent} filter={`url(#${id}-ink)`} />
        <g style={{ mixBlendMode: p.blend }}>
          <rect x={168} y={-6} width={272} height={150} fill={p.accent2} filter={`url(#${id}-ink)`} />
        </g>
        <rect x={338} y={20} width={60} height={102} fill={p.bg} />
        <path d="M40 192H512V680H40Z" fill={p.bg} />
        <g transform={`translate(${f1(slipX)} ${f1(slipY)})`} fill="none" stroke={p.ink} strokeWidth={1.3}>
          <path d={body} />
          <path d="M168 0V144H440V0M338 20H398V122H338Z" />
        </g>
        {title.el}
        <polyline points={wavePoints(song.wave, 220, d.position * 6, 62, 470, title.bottom + 24, 15)} fill="none" stroke={p.ink} strokeWidth={1.2} strokeLinejoin="round" />
        <text x={62} y={f1(title.bottom + 58)} fontFamily={MONO} fontSize={monoSize(metaLine(d), 380, 10.5)} fill={p.ink}>{metaLine(d)}</text>
        <text x={62} y={f1(title.bottom + 73)} fontFamily={MONO} fontSize={monoSize(d.note, 380, 9.5)} fill={p.ink}>{d.note}</text>
        <text transform="translate(26 182) rotate(-90)" fontFamily={MONO} fontSize={10} fill={p.bg}>{serial}</text>
      </g>
      <SheetMarks p={p} x={300 + Math.floor(rand() * 60)} y={22} />
    </g>
  );
};

/** The song's sample wound once round a circle and cut out of one ink, larger than the sheet; its loudest point ringed by hand. */
const ScopeTrace: React.FC<LayerProps> = (props) => {
  const { d, p, id, song, seed } = props;
  const rand = rng(seed);
  const cx = 392 + rand() * 44, cy = 176 + rand() * 40;
  const turn = rand() * Math.PI * 2;
  const slipX = -(4 + rand() * 5), slipY = 3 + rand() * 4;
  const N = 420;
  const ring = (radius: number, amp: number, phase: number, shift: number): string => {
    if (!song.wave.length) return '';
    return Array.from({ length: N + 1 }, (_, k) => {
      const t = (k % N) / N;
      // The ends of the sample are eased to the circle, so the ring closes without a step.
      const ease = Math.min(1, 10 * Math.min(t, 1 - t));
      const r = radius + amp * ease * waveAt(song.wave, (t + shift) % 1);
      return `${f1(cx + r * Math.cos(turn + phase + t * Math.PI * 2))},${f1(cy + r * Math.sin(turn + phase + t * Math.PI * 2))}`;
    }).join(' ');
  };
  let peak = 0;
  for (let k = 0; k < N; k++) {
    const t = k / N, peakT = peak / N;
    if (Math.min(1, 10 * Math.min(t, 1 - t)) * Math.abs(waveAt(song.wave, t)) > Math.min(1, 10 * Math.min(peakT, 1 - peakT)) * Math.abs(waveAt(song.wave, peakT))) peak = k;
  }
  const peakR = 214 + 84 * waveAt(song.wave, peak / N);
  const peakA = turn + (peak / N) * Math.PI * 2;
  const outer = ring(214, 84, 0, 0);
  const title = setTitle(props, { x: 32, top: 430, width: 440, height: 96, max: 70, lines: 2, fill: p.ink });
  return (
    <g>
      <polyline points={outer} fill={p.accent} filter={`url(#${id}-ink)`} />
      <g style={{ mixBlendMode: p.blend }}>
        <polyline points={ring(112, 60, 2.1, d.position / 64)} fill={p.accent2} filter={`url(#${id}-ink)`} transform={`translate(${f1(-30 - rand() * 30)} ${f1(26 + rand() * 30)})`} />
      </g>
      <polyline points={outer} fill="none" stroke={p.ink} strokeWidth={1.3} strokeLinejoin="round" transform={`translate(${f1(slipX)} ${f1(slipY)})`} />
      {song.wave.length > 0 && <path d={handRing(cx + peakR * Math.cos(peakA), cy + peakR * Math.sin(peakA), 21, rand)} fill="none" stroke={p.ink} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />}
      <polyline points={wavePoints(song.wave, 300, d.position * 6, -6, S + 6, 404, 20)} fill="none" stroke={p.ink} strokeWidth={1.2} strokeLinejoin="round" />
      {title.el}
      <text x={32} y={f1(Math.min(title.bottom + 20, 574))} fontFamily={MONO} fontSize={monoSize(metaLine(d), 536, 10.5)} fill={p.ink}>{metaLine(d)}</text>
      <text x={32} y={f1(Math.min(title.bottom + 34, 588))} fontFamily={MONO} fontSize={monoSize(d.note, 536, 9.5)} fill={p.ink}>{d.note}</text>
      <SheetMarks p={p} x={22} y={40 + Math.floor(rand() * 60)} />
    </g>
  );
};

/** The instrument names as the track list of the sleeve, beside two sheets of cut paper; one cut follows the song's sample. */
const SampleList: React.FC<LayerProps> = (props) => {
  const { d, p, id, song, seed } = props;
  const rand = rng(seed);
  const edge = 414 + rand() * 40;
  const cut = Array.from({ length: 64 }, (_, i) => `L${f1(edge + 46 * waveAt(song.wave, (i / 64 + d.position / 64) % 1))} ${f1(-12 + i * 10)}`).join('');
  const lean = 3 + rand() * 5;
  const title = setTitle(props, { x: 32, top: 34, width: 356, height: 170, max: 70, fill: p.ink });
  const names = song.sampleNames.map((name, i) => ({ name: name.trim(), slot: hexByte(i + 1) })).filter((n) => n.name);
  const columns = names.length > 14 ? 2 : 1;
  const perColumn = columns === 2 ? 14 : Math.max(names.length, 1);
  const shown = names.slice(0, perColumn * columns);
  const top = Math.max(title.bottom + 54, 250);
  const colWidth = columns === 2 ? 150 : 316;
  const widest = Math.max(0.01, ...shown.map((n) => textWidth(n.name, DISPLAY_ROW, 1)));
  const size = Math.min(34, (colWidth - 22) / widest, (566 - top) / (perColumn * 1.16));
  const step = Math.min(size * 1.3, (566 - top) / perColumn);
  return (
    <g>
      <path d={`M${S + 40} -12${cut}V${S + 20}H${S + 40}Z`} fill={p.accent} filter={`url(#${id}-ink)`} />
      <g style={{ mixBlendMode: p.blend }}>
        <rect x={350} y={372} width={196} height={280} fill={p.accent2} filter={`url(#${id}-ink)`} transform={`rotate(${f1(-lean)} 448 500)`} />
      </g>
      {title.el}
      {d.artist.trim() !== '' && <path d={handLine([[32, title.bottom + 3], [70, title.bottom + 6], [112, title.bottom + 2], [150, title.bottom + 7]], rand, 3)} fill="none" stroke={p.accent2} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />}
      {shown.map((n, i) => {
        const x = 32 + Math.floor(i / perColumn) * 166;
        const y = top + (i % perColumn) * step + size * 0.8;
        return (
          <g key={i}>
            <text x={x} y={f1(y - size * 0.34)} fontFamily={MONO} fontSize={8} fill={p.ink}>{n.slot}</text>
            <text x={x + 20} y={f1(y)} {...DISPLAY} fontSize={f1(size)} fill={p.ink}>{n.name}</text>
          </g>
        );
      })}
      <text transform={`translate(${S - 16} 26) rotate(90)`} fontFamily={MONO} fontSize={monoSize(metaLine(d), 548, 11)} fill={p.bg}>{metaLine(d)}</text>
      <text x={32} y={588} fontFamily={MONO} fontSize={monoSize(d.note, 536, 9.5)} fill={p.ink}>{d.note}</text>
      <SheetMarks p={p} x={300 + Math.floor(rand() * 40)} y={22} />
    </g>
  );
};

/** The first bytes of the file as a halftone: one dot per byte, sized by its value, the sheet too small for all of it; the text on a pasted strip. */
const HexDump: React.FC<LayerProps> = (props) => {
  const { d, p, id, song, seed } = props;
  const rand = rng(seed);
  const cell = 72, x0 = 96 + rand() * 14, y0 = -30 + rand() * 10;
  const skew = -(3 + rand() * 5);
  const slipX = 5 + rand() * 4, slipY = 4 + rand() * 4;
  const at = (i: number): [number, number] => [x0 + (i % 8) * cell + cell / 2, y0 + Math.floor(i / 8) * cell + cell / 2];
  const bytes = song.fileBytes.slice(0, 80);
  const loudest = bytes.indexOf(Math.max(...bytes));
  const tilt = -4 + rand() * 2.5;
  const title = setTitle(props, { x: 30, top: 372, width: 400, height: 112, max: 62, lines: 2, fill: p.ink });
  const small = [metaLine(d), d.note].filter((t) => t.trim());
  const hasText = d.title.trim() !== '' || d.artist.trim() !== '' || small.length > 0;
  return (
    <g>
      <g transform={`rotate(${f1(skew)} 300 300)`}>
      <g filter={`url(#${id}-ink)`}>
        {bytes.map((b, i) => {
          const [cx, cy] = at(i);
          return b === 0
            ? <circle key={i} cx={f1(cx)} cy={f1(cy)} r={4.5} fill="none" stroke={p.accent} strokeWidth={1.6} />
            : <circle key={i} cx={f1(cx)} cy={f1(cy)} r={f1(4 + (b / 255) * 60)} fill={p.accent} />;
        })}
      </g>
      <g style={{ mixBlendMode: p.blend }} filter={`url(#${id}-ink)`}>
        {bytes.map((b, i) => {
          const [cx, cy] = at(i);
          return (b & 15) === 0 ? null : <circle key={i} cx={f1(cx + slipX)} cy={f1(cy + slipY)} r={f1(2 + ((b & 15) / 15) * 20)} fill={p.accent2} />;
        })}
      </g>
      <g fontFamily={MONO} fontSize={9} fill={p.ink}>
        {hexRows(bytes, 10).map((row, r) => (
          <g key={r}>
            <text x={26} y={f1(y0 + r * cell + cell / 2 - 2)}>{row.offset}</text>
            <text x={26} y={f1(y0 + r * cell + cell / 2 + 10)} opacity={0.6}>{row.ascii}</text>
          </g>
        ))}
      </g>
      {loudest >= 0 && bytes[loudest] > 0 && <path d={handRing(at(loudest)[0], at(loudest)[1], 12 + (bytes[loudest] / 255) * 62, rand)} fill="none" stroke={p.ink} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />}
      </g>
      {hasText && (
        <g transform={`rotate(${f1(tilt)} 0 460)`}>
          <rect x={-30} y={352} width={f1(Math.max(title.right, 30 + Math.max(0, ...small.map((t) => textWidth(t, MONO_ROW, monoSize(t, 536, 10.5))))) + 62)} height={f1(title.bottom - 352 + 14 + small.length * 15 + 8)} fill={p.bg} />
          {title.el}
          {small.map((t, i) => <text key={i} x={30} y={f1(title.bottom + 18 + i * 15)} fontFamily={MONO} fontSize={monoSize(t, 536, 10.5)} fill={p.ink}>{t}</text>)}
        </g>
      )}
    </g>
  );
};

const STYLE_LAYERS: Record<CoverStyleId, React.FC<LayerProps>> = {
  'pattern-page': PatternPage,
  'disk-label': DiskLabel,
  scope: ScopeTrace,
  'sample-list': SampleList,
  'hex-dump': HexDump,
};

/** The style of a design; a stored value that is no longer a style (Raster Bars, or anything unknown) opens as the first one. */
// eslint-disable-next-line react-refresh/only-export-components -- the style list belongs to the art
export const styleOf = (design: CoverDesign): CoverStyleId =>
  (COVER_STYLES.find((s) => s.value === design.style) ?? COVER_STYLES[0]).value;

export interface CoverArtProps {
  design: CoverDesign;
  /** What the art draws from the open song; nothing when left out. */
  song?: CoverSongData;
  /** Unique within the page: the filters of the art are named after it. */
  id: string;
  x?: number;
  y?: number;
  size?: number;
}

export const CoverArt: React.FC<CoverArtProps> = ({ design, song = EMPTY_SONG_DATA, id, x = 0, y = 0, size = S }) => {
  const p = paletteOf(design);
  const seed = coverSeed(song);
  const layer: LayerProps = { d: design, p, id, song, seed, face: titleFontOf(design) };
  const Style = STYLE_LAYERS[styleOf(design)];
  return (
    <svg x={x} y={y} width={size} height={size} viewBox={`0 0 ${S} ${S}`} data-testid="cover-art">
      <PrintDefs id={id} seed={seed} />
      <rect width={S} height={S} fill={p.bg} />
      <Background {...layer} />
      <Style {...layer} />
      {design.frame && <rect x={13} y={13} width={S - 26} height={S - 26} fill="none" stroke={p.ink} strokeWidth={2} />}
      <rect width={S} height={S} fill={p.ink} filter={`url(#${id}-tooth)`} opacity={0.16} />
    </svg>
  );
};
