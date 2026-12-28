/**
 * Cover designer draft: the cover art itself, drawn in a 600 by 600 SVG box.
 * The art uses its own colours (the palette of the design) and system fonts, so the saved picture
 * matches the screen. Everything else on the draft page stays on theme tokens.
 */
import React from 'react';
import {
  COVER_SIZE, demoPatternRow, demoWave, fitSize, hexByte, hexRows, metaLine, paletteOf,
  type CoverDesign, type CoverPalette,
} from './coverDesignerDraftState';

const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const MONO = "Menlo, Monaco, Consolas, 'Courier New', monospace";
const BLOCK = "Impact, 'Arial Narrow', 'Helvetica Neue', sans-serif";
const S = COVER_SIZE;

interface LayerProps { d: CoverDesign; p: CoverPalette; id: string }

/** Text with an outline in the ground colour, so it stays readable over any background. */
const halo = (p: CoverPalette, width = 6) => ({ stroke: p.bg, strokeWidth: width, paintOrder: 'stroke' as const, strokeLinejoin: 'round' as const });

const wavePoints = (count: number, offset: number, x0: number, x1: number, y: number, amp: number): string =>
  demoWave(count, offset).map((v, i) => `${(x0 + ((x1 - x0) * i) / (count - 1)).toFixed(1)},${(y - v * amp).toFixed(1)}`).join(' ');

/** The chosen background: nothing, pattern rows, stacked waveform traces or the uploaded picture. */
const Background: React.FC<LayerProps> = ({ d, p }) => {
  const strength = d.strength / 100;
  if (d.background === 'pattern') {
    return (
      <g fontFamily={MONO} fontSize={17} fill={p.ink} data-testid="cover-background-pattern">
        {Array.from({ length: 24 }, (_, i) => {
          const row = d.position + i;
          return <text key={i} x={34} y={22 + i * 25} opacity={strength * (row % 4 === 0 ? 0.75 : 0.4)}>{demoPatternRow(row)}</text>;
        })}
      </g>
    );
  }
  if (d.background === 'waveform') {
    return (
      <g fill="none" strokeLinejoin="round" data-testid="cover-background-waveform">
        {Array.from({ length: 7 }, (_, i) => (
          <polyline key={i} points={wavePoints(160, d.position * 6 + i * 23, 0, S, 60 + i * 80, 34)}
            stroke={i % 3 === 0 ? p.accent2 : p.ink} strokeWidth={2} opacity={strength * 0.6} />
        ))}
      </g>
    );
  }
  if (d.background === 'picture' && d.picture) {
    return <image href={d.picture} x={0} y={0} width={S} height={S} preserveAspectRatio="xMidYMid slice" opacity={strength} data-testid="cover-background-picture" />;
  }
  return null;
};

/** The title as the cursor row of a pattern editor, the artist as the row under it. */
const PatternPage: React.FC<LayerProps> = ({ d, p }) => {
  const size = fitSize(d.title, 520, 58 * (d.titleSize / 100), 0.62);
  const band = size + 26;
  const top = 300 - band / 2;
  return (
    <g fontFamily={MONO}>
      <rect x={0} y={0} width={S} height={6} fill={p.accent} />
      <rect x={0} y={top} width={S} height={band} fill={p.accent} />
      <text x={34} y={top + band / 2} dominantBaseline="central" fontSize={size} fontWeight={700} fill={p.bg}>{d.title}</text>
      <rect x={0} y={top + band + 6} width={S} height={40} fill={p.ink} />
      <text x={34} y={top + band + 26} dominantBaseline="central" fontSize={22} fill={p.bg}>{d.artist}</text>
      <text x={34} y={560} fontSize={15} fill={p.ink} {...halo(p)}>{metaLine(d)}</text>
      <text x={34} y={582} fontSize={13} fill={p.accent2} {...halo(p)}>{d.note}</text>
    </g>
  );
};

/** A 3.5 inch disk seen from the front: shutter on top, the cover text on the ruled label. */
const DiskLabel: React.FC<LayerProps> = ({ d, p }) => {
  const lines = [d.artist, metaLine(d), d.note];
  const size = fitSize(d.title, 400, 50 * (d.titleSize / 100), 0.56);
  return (
    <g fontFamily={SANS}>
      <path d={`M0 0H${S}V${S}H0Z M70 236H530V${S}H70Z`} fillRule="evenodd" fill={p.dim} />
      <rect x={150} y={0} width={300} height={186} fill="#c8ccd2" />
      <rect x={346} y={28} width={72} height={130} rx={4} fill="#1a1c20" />
      <rect x={150} y={186} width={300} height={4} fill="#000000" opacity={0.3} />
      <path d="M40 60l18 -30l18 30z" fill={p.ink} opacity={0.7} />
      <rect x={24} y={556} width={24} height={24} rx={3} fill="#000000" opacity={0.45} />
      <rect x={552} y={556} width={24} height={24} rx={3} fill="#000000" opacity={0.45} />
      <rect x={70} y={236} width={460} height={52} fill={p.accent} />
      <text x={90} y={262} dominantBaseline="central" fontSize={22} fontWeight={700} fill={p.bg}>{d.label}</text>
      <text x={510} y={262} dominantBaseline="central" textAnchor="end" fontFamily={MONO} fontSize={16} fill={p.bg}>880K DD</text>
      <text x={96} y={364} fontSize={size} fontWeight={700} fill={p.ink} {...halo(p)}>{d.title}</text>
      {[0, 1, 2, 3].map((i) => <line key={i} x1={90} x2={510} y1={380 + i * 54} y2={380 + i * 54} stroke={p.ink} strokeWidth={1.5} opacity={0.45} />)}
      {lines.map((t, i) => (
        <text key={i} x={96} y={424 + i * 54} fontSize={fitSize(t, 400, 26, 0.52)} fill={p.ink} {...halo(p)}>{t}</text>
      ))}
    </g>
  );
};

/** One bold oscilloscope trace on a graticule, the title set large under it. */
const ScopeTrace: React.FC<LayerProps> = ({ d, p }) => {
  const size = fitSize(d.title, 520, 76 * (d.titleSize / 100), 0.56);
  return (
    <g fontFamily={SANS}>
      {[1, 2, 3].map((i) => <line key={`h${i}`} x1={40} x2={560} y1={100 + i * 80} y2={100 + i * 80} stroke={p.dim} strokeWidth={1} />)}
      {[1, 2, 3, 4, 5].map((i) => <line key={`v${i}`} x1={40 + i * 86.7} x2={40 + i * 86.7} y1={100} y2={420} stroke={p.dim} strokeWidth={1} />)}
      <rect x={40} y={100} width={520} height={320} fill="none" stroke={p.ink} strokeWidth={2} />
      <polyline points={wavePoints(200, d.position * 6, 44, 556, 260, 120)} fill="none" stroke={p.accent} strokeWidth={5} strokeLinejoin="round" />
      <text x={40} y={76} fontSize={24} fill={p.ink} {...halo(p)}>{d.artist}</text>
      <text x={560} y={76} textAnchor="end" fontFamily={MONO} fontSize={15} fill={p.accent2} {...halo(p)}>{metaLine(d)}</text>
      <text x={40} y={470 + size * 0.72} fontSize={size} fontWeight={700} fill={p.ink} {...halo(p)}>{d.title}</text>
      <text x={40} y={574} fontFamily={MONO} fontSize={13} fill={p.ink} opacity={0.8} {...halo(p)}>{d.note}</text>
    </g>
  );
};

/** Raster bars as a demo draws them, the title in block letters across them, the note as the scroller line. */
const RasterBars: React.FC<LayerProps> = ({ d, p, id }) => {
  const size = fitSize(d.title, 540, 120 * (d.titleSize / 100), 0.46);
  const bars = [p.accent, p.accent2, p.accent, p.ink, p.accent2, p.accent];
  return (
    <g>
      <defs>
        {bars.map((c, i) => (
          <linearGradient key={i} id={`${id}-bar${i}`} x1={0} y1={0} x2={0} y2={1}>
            <stop offset="0" stopColor={c} stopOpacity={0} />
            <stop offset="0.5" stopColor={c} />
            <stop offset="1" stopColor={c} stopOpacity={0} />
          </linearGradient>
        ))}
      </defs>
      {bars.map((_, i) => <rect key={i} x={0} y={150 + i * 50 + ((d.position * 3 + i * 17) % 22)} width={S} height={44} fill={`url(#${id}-bar${i})`} />)}
      <text x={S / 2 + 5} y={305} textAnchor="middle" dominantBaseline="central" fontFamily={BLOCK} fontSize={size} fill={p.bg}>{d.title}</text>
      <text x={S / 2} y={300} textAnchor="middle" dominantBaseline="central" fontFamily={BLOCK} fontSize={size} fill={p.ink} {...halo(p, 3)}>{d.title}</text>
      <text x={S / 2} y={90} textAnchor="middle" fontFamily={SANS} fontSize={30} fontWeight={700} fill={p.ink} {...halo(p)}>{d.artist}</text>
      <text x={S / 2} y={500} textAnchor="middle" fontFamily={MONO} fontSize={16} fill={p.ink} {...halo(p)}>{metaLine(d)}</text>
      <rect x={0} y={540} width={S} height={36} fill={p.ink} />
      <text x={24} y={558} dominantBaseline="central" fontFamily={MONO} fontSize={17} fill={p.bg}>{d.note}</text>
    </g>
  );
};

/** The cover text as sample names: the old way to leave a message in a module. */
const SampleList: React.FC<LayerProps> = ({ d, p }) => {
  const names = [d.title, `by ${d.artist}`, '', d.label, d.year, d.catalogue, '', ...(d.note.match(/.{1,22}(\s|$)/g) ?? []).map((t) => t.trim())];
  const longest = Math.max(...names.map((n) => n.length), 22);
  const size = fitSize('x'.repeat(longest + 3), 520, 30 * (d.titleSize / 100), 0.602);
  const step = Math.min(40, 500 / 13);
  return (
    <g fontFamily={MONO} fontSize={size}>
      {Array.from({ length: 13 }, (_, i) => {
        const name = names[i] ?? '';
        const y = 62 + i * step;
        return (
          <g key={i}>
            {i === 0 && <rect x={0} y={y - step / 2} width={S} height={step} fill={p.accent} />}
            <text x={40} y={y} dominantBaseline="central" fill={i === 0 ? p.bg : p.accent2} {...(i === 0 ? {} : halo(p))}>{hexByte(i + 1)}</text>
            <text x={40 + size * 0.602 * 3} y={y} dominantBaseline="central" fontWeight={i === 0 ? 700 : 400} fill={i === 0 ? p.bg : p.ink} {...(i === 0 ? {} : halo(p))}>
              {name || '.'.repeat(22)}
            </text>
          </g>
        );
      })}
    </g>
  );
};

/** The cover text as the first bytes of a module file, title bytes lit; the title in large type above. */
const HexDump: React.FC<LayerProps> = ({ d, p }) => {
  const size = fitSize(d.title, 520, 72 * (d.titleSize / 100), 0.56);
  const titleBytes = new TextEncoder().encode(d.title).length;
  const rows = hexRows([d.title, d.artist, d.label, d.year, d.catalogue, d.note], 10);
  return (
    <g>
      <text x={40} y={60 + size * 0.72} fontFamily={SANS} fontSize={size} fontWeight={700} fill={p.ink} {...halo(p)}>{d.title}</text>
      <text x={40} y={196} fontFamily={SANS} fontSize={26} fill={p.accent} {...halo(p)}>{d.artist}</text>
      <rect x={40} y={218} width={520} height={3} fill={p.ink} />
      <g fontFamily={MONO} fontSize={19}>
        {rows.map((row, r) => (
          <text key={r} x={40} y={258 + r * 31} fill={p.ink} {...halo(p, 5)}>
            <tspan fill={p.accent2}>{row.offset}</tspan>
            {row.bytes.map((b, i) => (
              <tspan key={i} x={112 + i * 35} fill={r * 8 + i < titleBytes ? p.accent : p.ink} opacity={b === 0 ? 0.45 : 1}>{hexByte(b)}</tspan>
            ))}
            <tspan x={412}>{row.ascii}</tspan>
          </text>
        ))}
      </g>
      <text x={40} y={578} fontFamily={MONO} fontSize={14} fill={p.ink} opacity={0.85} {...halo(p)}>{metaLine(d)}</text>
    </g>
  );
};

const STYLE_LAYERS: Record<CoverDesign['style'], React.FC<LayerProps>> = {
  'pattern-page': PatternPage,
  'disk-label': DiskLabel,
  'scope': ScopeTrace,
  'raster-bars': RasterBars,
  'sample-list': SampleList,
  'hex-dump': HexDump,
};

export interface CoverArtProps {
  design: CoverDesign;
  /** Prefix for gradient ids; unique per drawn copy. */
  id: string;
  x?: number;
  y?: number;
  /** Drawn edge length; the art is always laid out at 600. */
  size?: number;
}

/** The cover as a nested SVG box (it clips itself), to place inside a mockup. */
export const CoverArt: React.FC<CoverArtProps> = ({ design, id, x = 0, y = 0, size = S }) => {
  const p = paletteOf(design);
  const Style = STYLE_LAYERS[design.style];
  return (
    <svg x={x} y={y} width={size} height={size} viewBox={`0 0 ${S} ${S}`} data-testid="cover-art" data-style={design.style}>
      <rect width={S} height={S} fill={p.bg} />
      <Background d={design} p={p} id={id} />
      <Style d={design} p={p} id={id} />
      {design.frame && <rect x={12} y={12} width={S - 24} height={S - 24} fill="none" stroke={p.ink} strokeWidth={3} />}
    </svg>
  );
};
