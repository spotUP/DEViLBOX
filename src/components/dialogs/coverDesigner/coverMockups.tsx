/**
 * Cover designer: the four mockups as believable objects, each one SVG so it can be saved as a picture.
 * Record with grooves and light, sleeve with its edge, jewel case with reflections and a disc with its own
 * print, cassette shell with reels beside its case. Title and artist are set in the font of the design.
 * The objects keep their own colours; the surface they lie on is transparent, so the page theme shows through.
 */
import React, { useId } from 'react';
import { CoverArt, MONO, fontProps, monoSize, titleFontOf } from './coverArt';
import { metaLine, paletteOf, type CoverDesign, type CoverMockupId, type CoverSongData } from './coverDesign';
import { textWidth } from './coverFonts';

const BLACK = '#000000';
const WHITE = '#ffffff';

/** The size that keeps `text` inside `width` in the design's title font, from its measured glyph widths. */
const fit = (design: CoverDesign, text: string, width: number, max: number): number =>
  Math.min(max, width / Math.max(textWidth(text, titleFontOf(design), 1), 0.01));

export interface MockupProps {
  design: CoverDesign;
  ref?: React.Ref<SVGSVGElement>;
  /** What the art draws from the open song; nothing when left out. */
  song?: CoverSongData;
}

/** useId holds colons; an SVG id reference is safer without them. */
const useSvgId = (): string => `cover${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

const Frame: React.FC<{ ref?: React.Ref<SVGSVGElement>; width: number; label: string; kind: CoverMockupId; id: string; children: React.ReactNode }> = ({ ref, width, label, kind, id, children }) => (
  <svg ref={ref} viewBox={`0 0 ${width} 680`} role="img" aria-label={label} data-testid={`mockup-${kind}`} data-drawn-picture="" className="w-full h-auto block">
    <defs>
      <filter id={`${id}-wide`} x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur stdDeviation={20} /></filter>
      <filter id={`${id}-close`} x="-10%" y="-10%" width="120%" height="125%"><feGaussianBlur stdDeviation={5} /></filter>
      <filter id={`${id}-streak`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation={10} /></filter>
      <linearGradient id={`${id}-sheen`} x1={0} y1={0} x2={1} y2={1}>
        <stop offset={0} stopColor={WHITE} stopOpacity={0.16} /><stop offset={0.4} stopColor={WHITE} stopOpacity={0} /><stop offset={1} stopColor={BLACK} stopOpacity={0.18} />
      </linearGradient>
    </defs>
    {children}
  </svg>
);

/** The shadow of a lying object: a wide soft one and a close dark one. */
const Shadow: React.FC<{ id: string; children: (props: { fill: string }) => React.ReactNode }> = ({ id, children }) => (
  <g>
    <g transform="translate(14 24)" opacity={0.45} filter={`url(#${id}-wide)`}>{children({ fill: BLACK })}</g>
    <g transform="translate(3 6)" opacity={0.5} filter={`url(#${id}-close)`}>{children({ fill: BLACK })}</g>
  </g>
);

/** A pie slice, angles in degrees from the x axis. */
const slice = (cx: number, cy: number, r: number, a0: number, a1: number): string => {
  const at = (a: number): string => `${(cx + r * Math.cos((a * Math.PI) / 180)).toFixed(1)} ${(cy + r * Math.sin((a * Math.PI) / 180)).toFixed(1)}`;
  return `M${cx} ${cy}L${at(a0)}A${r} ${r} 0 0 1 ${at(a1)}Z`;
};

/** Light on a round shiny thing: two bright streaks opposite each other and two wide weak ones. */
const DiscLight: React.FC<{ id: string; cx: number; cy: number; r: number; turn: number; strength?: number }> = ({ id, cx, cy, r, turn, strength = 1 }) => (
  <g filter={`url(#${id}-streak)`} fill={WHITE}>
    {[0, 180].map((a) => (
      <g key={a}>
        <path d={slice(cx, cy, r, turn + a - 26, turn + a + 26)} opacity={0.09 * strength} />
        <path d={slice(cx, cy, r, turn + a - 7, turn + a + 7)} opacity={0.3 * strength} />
      </g>
    ))}
  </g>
);

/** A printed cover lying flat: paper edge, light across it, shadow under it. */
const Sleeve: React.FC<{ design: CoverDesign; song?: CoverSongData; id: string; x: number; y: number; size: number }> = ({ design, song, id, x, y, size }) => (
  <g>
    <Shadow id={id}>{(s) => <rect x={x} y={y} width={size} height={size} {...s} />}</Shadow>
    <CoverArt design={design} id={`${id}-art`} x={x} y={y} size={size} song={song} />
    <rect x={x} y={y} width={size} height={size} fill={`url(#${id}-sheen)`} />
    <path d={`M${x} ${y + size}V${y}H${x + size}`} fill="none" stroke={WHITE} strokeWidth={1.5} opacity={0.3} />
    <path d={`M${x} ${y + size}H${x + size}V${y}`} fill="none" stroke={BLACK} strokeWidth={1.5} opacity={0.45} />
  </g>
);

export const FlatMockup: React.FC<MockupProps> = ({ design, ref, song }) => {
  const id = useSvgId();
  return (
    <Frame ref={ref} width={680} label="Flat cover" kind="flat" id={id}>
      <Sleeve design={design} song={song} id={id} x={60} y={52} size={560} />
    </Frame>
  );
};

export const VinylMockup: React.FC<MockupProps> = ({ design, ref, song }) => {
  const id = useSvgId();
  const p = paletteOf(design);
  const cx = 692, cy = 340, r = 264;
  const gaps = [0, 1, 2, 3, 4].map((k) => 112 + k * 31 + (((song?.fileBytes[k] ?? k * 3) % 7) * 2));
  return (
    <Frame ref={ref} width={1000} label="Vinyl with sleeve" kind="vinyl" id={id}>
      <defs>
        <radialGradient id={`${id}-groove`} gradientUnits="userSpaceOnUse" cx={cx} cy={cy} r={2.6} spreadMethod="repeat">
          <stop offset={0} stopColor="#050506" /><stop offset={0.5} stopColor="#26262b" /><stop offset={1} stopColor="#050506" />
        </radialGradient>
        <radialGradient id={`${id}-dish`} cx={0.5} cy={0.5} r={0.5}><stop offset={0.35} stopColor={BLACK} stopOpacity={0.35} /><stop offset={0.8} stopColor={BLACK} stopOpacity={0} /><stop offset={1} stopColor={BLACK} stopOpacity={0.4} /></radialGradient>
        <radialGradient id={`${id}-label`} cx={0.35} cy={0.3} r={0.8}><stop offset={0} stopColor={WHITE} stopOpacity={0.22} /><stop offset={1} stopColor={BLACK} stopOpacity={0.25} /></radialGradient>
        <linearGradient id={`${id}-mouth`} x1={0} y1={0} x2={1} y2={0}><stop offset={0} stopColor={BLACK} stopOpacity={0.75} /><stop offset={1} stopColor={BLACK} stopOpacity={0} /></linearGradient>
        <clipPath id={`${id}-disc`}><circle cx={cx} cy={cy} r={r} /></clipPath>
      </defs>
      <Shadow id={id}>{(s) => <circle cx={cx} cy={cy} r={r} {...s} />}</Shadow>
      <circle cx={cx} cy={cy} r={r} fill="#060607" />
      <g clipPath={`url(#${id}-disc)`}>
        <circle cx={cx} cy={cy} r={r - 5} fill={`url(#${id}-groove)`} />
        {gaps.map((g, i) => <circle key={i} cx={cx} cy={cy} r={g} fill="none" stroke="#040405" strokeWidth={3.5} />)}
        <circle cx={cx} cy={cy} r={r} fill={`url(#${id}-dish)`} />
        <DiscLight id={id} cx={cx} cy={cy} r={r} turn={-38} />
        <circle cx={cx} cy={cy} r={103} fill="#070708" />
        <circle cx={cx} cy={cy} r={103} fill="none" stroke={WHITE} strokeWidth={1} opacity={0.1} />
      </g>
      <circle cx={cx} cy={cy} r={r - 0.75} fill="none" stroke={WHITE} strokeWidth={1.5} opacity={0.16} />
      <circle cx={cx} cy={cy} r={88} fill={p.accent} />
      <circle cx={cx} cy={cy} r={88} fill={`url(#${id}-label)`} />
      <circle cx={cx} cy={cy} r={81} fill="none" stroke={p.bg} strokeWidth={1} opacity={0.6} />
      <g textAnchor="middle" fill={p.bg}>
        <text x={cx} y={cy - 34} {...fontProps(titleFontOf(design))} fontSize={fit(design, design.title, 128, 19)}>{design.title}</text>
        <text x={cx} y={cy + 38} {...fontProps(titleFontOf(design))} fontSize={fit(design, design.artist, 134, 13)}>{design.artist}</text>
        <text x={cx} y={cy + 56} fontFamily={MONO} fontSize={monoSize(metaLine(design), 110, 8.5)}>{metaLine(design)}</text>
      </g>
      <circle cx={cx} cy={cy} r={6.5} fill="#1b1b1f" />
      <circle cx={cx} cy={cy} r={6.5} fill="none" stroke={BLACK} strokeWidth={1.5} opacity={0.6} />
      <rect x={600} y={64} width={34} height={552} fill={`url(#${id}-mouth)`} />
      <Sleeve design={design} song={song} id={id} x={40} y={60} size={560} />
      {/* The mark the record presses into the card over the years, and the open edge of the sleeve */}
      <circle cx={320} cy={340} r={252} fill="none" stroke={WHITE} strokeWidth={5} opacity={0.045} filter={`url(#${id}-close)`} />
      <rect x={596} y={60} width={4} height={560} fill="#d9d5cc" opacity={0.55} />
      <rect x={40} y={60} width={5} height={560} fill={BLACK} opacity={0.3} />
    </Frame>
  );
};

export const CdMockup: React.FC<MockupProps> = ({ design, ref, song }) => {
  const id = useSvgId();
  const p = paletteOf(design);
  const cx = 740, cy = 340, r = 252;
  const x = 40, y = 60, w = 612, h = 560;
  return (
    <Frame ref={ref} width={1020} label="CD case" kind="cd" id={id}>
      <defs>
        <mask id={`${id}-cd`}><circle cx={cx} cy={cy} r={r} fill={WHITE} /><circle cx={cx} cy={cy} r={19} fill={BLACK} /></mask>
        <radialGradient id={`${id}-hub`} cx={0.4} cy={0.35} r={0.7}><stop offset={0} stopColor="#f4f5f7" /><stop offset={1} stopColor="#9a9fa8" /></radialGradient>
        <clipPath id={`${id}-case`}><rect x={x} y={y} width={w} height={h} rx={9} /></clipPath>
        <linearGradient id={`${id}-fold`} x1={0} y1={0} x2={1} y2={0}><stop offset={0} stopColor={BLACK} stopOpacity={0.6} /><stop offset={1} stopColor={BLACK} stopOpacity={0} /></linearGradient>
      </defs>
      <Shadow id={id}>{(s) => <circle cx={cx} cy={cy} r={r} {...s} />}</Shadow>
      <g mask={`url(#${id}-cd)`}>
        {/* The disc has its own two-ink print: the file's first bytes as marks round the hub, the title beside it */}
        <circle cx={cx} cy={cy} r={r} fill={p.accent} />
        <g style={{ mixBlendMode: p.blend }}><circle cx={cx + 84} cy={cy + 118} r={168} fill={p.accent2} /></g>
        {(song?.fileBytes ?? []).slice(0, 80).map((b, i) => (
          <path key={i} d={`M${cx + 72} ${cy}h${(5 + (b / 255) * 34).toFixed(1)}`} stroke={p.bg} strokeWidth={3} transform={`rotate(${i * 4.5 - 90} ${cx} ${cy})`} />
        ))}
        <text x={cx + 122} y={cy - 22} {...fontProps(titleFontOf(design))} fontSize={fit(design, design.title, 122, 24)} fill={p.bg}>{design.title}</text>
        <text x={cx + 122} y={cy - 2} {...fontProps(titleFontOf(design))} fontSize={fit(design, design.artist, 122, 13)} fill={p.bg}>{design.artist}</text>
        <text x={cx + 122} y={cy + 16} fontFamily={MONO} fontSize={monoSize(metaLine(design), 122, 8)} fill={p.bg}>{metaLine(design)}</text>
        <circle cx={cx} cy={cy} r={62} fill={`url(#${id}-hub)`} opacity={0.92} />
        <circle cx={cx} cy={cy} r={62} fill="none" stroke={BLACK} strokeWidth={1} opacity={0.35} />
        <circle cx={cx} cy={cy} r={36} fill="none" stroke="#6d727b" strokeWidth={5} opacity={0.6} />
        <circle cx={cx} cy={cy} r={21} fill="none" stroke={WHITE} strokeWidth={3} opacity={0.7} />
        <DiscLight id={id} cx={cx} cy={cy} r={r} turn={-52} strength={1.1} />
        <circle cx={cx} cy={cy} r={r - 2.5} fill="none" stroke="#dfe2e6" strokeWidth={5} opacity={0.75} />
      </g>
      <Shadow id={id}>{(s) => <rect x={x} y={y} width={w} height={h} rx={9} {...s} />}</Shadow>
      <rect x={x} y={y} width={w} height={h} rx={9} fill="#0f1013" />
      <g clipPath={`url(#${id}-case)`}>
        <CoverArt design={design} id={`${id}-book`} x={x + 62} y={y + 5} size={h - 10} song={song} />
        <rect x={x + 62} y={y + 5} width={22} height={h - 10} fill={`url(#${id}-fold)`} />
        {/* The hinge strip with its ribs */}
        <rect x={x} y={y} width={62} height={h} fill="#191a1f" />
        {Array.from({ length: 26 }, (_, i) => <rect key={i} x={x + 14} y={y + 34 + i * 19} width={34} height={7} rx={2} fill={WHITE} opacity={0.08} />)}
        <rect x={x + 60} y={y} width={2} height={h} fill={WHITE} opacity={0.2} />
        {/* The four clips that hold the booklet */}
        {[150, 420].flatMap((t) => [y + 5, y + h - 5].map((ty) => <ellipse key={`${t}-${ty}`} cx={x + t + 62} cy={ty} rx={30} ry={11} fill="#cfd3d9" opacity={0.3} stroke={WHITE} strokeOpacity={0.5} strokeWidth={1} />))}
        {/* Light on the clear lid */}
        <path d={`M${x + 120} ${y}H${x + 300}L${x + 70} ${y + h}H${x - 40}Z`} fill={WHITE} opacity={0.075} />
        <path d={`M${x + 340} ${y}H${x + 392}L${x + 162} ${y + h}H${x + 110}Z`} fill={WHITE} opacity={0.05} />
        <rect x={x} y={y} width={w} height={h} fill={`url(#${id}-sheen)`} opacity={0.6} />
      </g>
      <rect x={x + 1} y={y + 1} width={w - 2} height={h - 2} rx={8} fill="none" stroke={WHITE} strokeWidth={2} opacity={0.4} />
      <rect x={x + 4} y={y + 4} width={w - 8} height={h - 8} rx={6} fill="none" stroke={BLACK} strokeWidth={1.5} opacity={0.4} />
    </Frame>
  );
};

export const CassetteMockup: React.FC<MockupProps> = ({ design, ref, song }) => {
  const id = useSvgId();
  const p = paletteOf(design);
  const paper = '#eceef0';
  const inkOnPaper = '#14151a';
  const spine = `${design.artist}  ${design.title}`;
  const issue = [design.label, design.year].filter((t) => t.trim()).join(' / ');
  const reel = (cx: number, pack: number): React.ReactNode => (
    <g>
      <circle cx={cx} cy={130} r={pack} fill="#2e211c" />
      <circle cx={cx} cy={130} r={pack} fill="none" stroke={WHITE} strokeWidth={1} opacity={0.12} />
      <circle cx={cx} cy={130} r={pack * 0.72} fill="none" stroke={BLACK} strokeWidth={1} opacity={0.3} />
      <circle cx={cx} cy={130} r={15} fill="#f3f4f6" />
      <circle cx={cx} cy={130} r={8} fill="#0c0d10" />
      {[0, 60, 120, 180, 240, 300].map((a) => <rect key={a} x={cx - 1.6} y={130 - 13} width={3.2} height={6} fill="#0c0d10" transform={`rotate(${a + 15} ${cx} 130)`} />)}
    </g>
  );
  const screw = (sx: number, sy: number): React.ReactNode => (
    <g key={`${sx}-${sy}`}>
      <circle cx={sx} cy={sy} r={5.5} fill="#08080a" /><circle cx={sx} cy={sy} r={3.6} fill="#55585f" />
      <path d={`M${sx - 2.6} ${sy}h5.2M${sx} ${sy - 2.6}v5.2`} stroke="#15161a" strokeWidth={1.2} />
    </g>
  );
  return (
    <Frame ref={ref} width={980} label="Cassette with inlay" kind="cassette" id={id}>
      <defs>
        <linearGradient id={`${id}-shell`} x1={0} y1={0} x2={0.4} y2={1}><stop offset={0} stopColor="#3a3c43" /><stop offset={0.5} stopColor="#24262b" /><stop offset={1} stopColor="#131417" /></linearGradient>
        <linearGradient id={`${id}-glass`} x1={0} y1={0} x2={0} y2={1}><stop offset={0} stopColor={WHITE} stopOpacity={0.22} /><stop offset={0.45} stopColor={WHITE} stopOpacity={0} /></linearGradient>
        <clipPath id={`${id}-box`}><rect x={50} y={36} width={404} height={608} rx={7} /></clipPath>
        <clipPath id={`${id}-win`}><rect x={126} y={96} width={218} height={68} rx={9} /></clipPath>
      </defs>
      {/* The case with the inlay card: spine, cover, title panel */}
      <Shadow id={id}>{(s) => <rect x={50} y={36} width={404} height={608} rx={7} {...s} />}</Shadow>
      <rect x={50} y={36} width={404} height={608} rx={7} fill="#0f1013" />
      <g clipPath={`url(#${id}-box)`}>
        <rect x={50} y={36} width={30} height={608} fill={p.accent} />
        <text transform="translate(71 620) rotate(-90)" {...fontProps(titleFontOf(design))} fontSize={fit(design, spine, 560, 15)} fill={p.bg}>{spine}</text>
        <CoverArt design={design} id={`${id}-card`} x={80} y={36} size={374} song={song} />
        <rect x={80} y={410} width={374} height={234} fill={p.bg} />
        <rect x={80} y={410} width={374} height={5} fill={p.accent} />
        <text x={100} y={462} {...fontProps(titleFontOf(design))} fontSize={fit(design, design.title, 296, 34)} fill={p.ink}>{design.title}</text>
        <text x={100} y={492} {...fontProps(titleFontOf(design))} fontSize={fit(design, design.artist, 296, 18)} fill={p.accent}>{design.artist}</text>
        <text x={100} y={600} fontFamily={MONO} fontSize={monoSize(metaLine(design), 320, 11.5)} fill={p.ink} opacity={0.85}>{metaLine(design)}</text>
        <text x={100} y={620} fontFamily={MONO} fontSize={monoSize(design.note, 334, 10.5)} fill={p.ink} opacity={0.6}>{design.note}</text>
        <rect x={80} y={36} width={14} height={608} fill={BLACK} opacity={0.28} />
        <path d="M150 36H300L120 644H50V300Z" fill={WHITE} opacity={0.07} />
        <rect x={50} y={36} width={404} height={608} fill={`url(#${id}-sheen)`} opacity={0.7} />
      </g>
      <rect x={51} y={37} width={402} height={606} rx={6} fill="none" stroke={WHITE} strokeWidth={2} opacity={0.38} />
      {/* The cassette itself, lying half on the case */}
      <g transform="translate(410 290) rotate(-7 235 150)">
        <Shadow id={id}>{(s) => <rect width={470} height={300} rx={15} {...s} />}</Shadow>
        <rect width={470} height={300} rx={15} fill={`url(#${id}-shell)`} />
        <rect x={1.5} y={1.5} width={467} height={297} rx={14} fill="none" stroke={WHITE} strokeWidth={1.5} opacity={0.22} />
        <rect x={4} y={4} width={462} height={292} rx={12} fill="none" stroke={BLACK} strokeWidth={2} opacity={0.4} />
        <rect x={24} y={24} width={422} height={188} rx={9} fill={BLACK} opacity={0.5} />
        <rect x={26} y={22} width={418} height={188} rx={9} fill={paper} />
        <path d="M35 22H435a9 9 0 0 1 9 9V58H26V31a9 9 0 0 1 9-9Z" fill={p.accent} />
        <text x={42} y={47} fontFamily={MONO} fontWeight={700} fontSize={18} fill={p.bg}>A</text>
        <text x={66} y={46} {...fontProps(titleFontOf(design))} fontSize={fit(design, design.title, 250, 17)} fill={p.bg}>{design.title}</text>
        <text x={428} y={45} textAnchor="end" fontFamily={MONO} fontSize={monoSize(design.catalogue, 104, 10.5)} fill={p.bg}>{design.catalogue}</text>
        <text x={42} y={82} {...fontProps(titleFontOf(design))} fontSize={fit(design, design.artist, 200, 13)} fill={inkOnPaper}>{design.artist}</text>
        <text x={428} y={82} textAnchor="end" fontFamily={MONO} fontSize={monoSize(issue, 176, 10)} fill={inkOnPaper} opacity={0.75}>{issue}</text>
        <path d="M42 180H428M42 196H428" stroke={inkOnPaper} strokeWidth={0.7} opacity={0.35} />
        <rect x={122} y={92} width={226} height={76} rx={12} fill="#0a0b0d" />
        <g clipPath={`url(#${id}-win)`}>
          <rect x={126} y={96} width={218} height={68} fill="#17181c" />
          {reel(178, 44)}
          {reel(292, 24)}
          <rect x={126} y={96} width={218} height={68} fill={`url(#${id}-glass)`} />
        </g>
        <path d="M92 300L112 228H358L378 300Z" fill="#17181c" stroke={BLACK} strokeOpacity={0.5} strokeWidth={1.5} />
        <path d="M112 228H358" stroke={WHITE} strokeWidth={1} opacity={0.14} />
        {[150, 320].map((hx) => <circle key={hx} cx={hx} cy={268} r={9} fill="#060607" stroke={WHITE} strokeOpacity={0.12} />)}
        {[200, 270].map((hx) => <rect key={hx} x={hx - 5} y={272} width={10} height={10} rx={2} fill="#060607" />)}
        <circle cx={235} cy={258} r={4} fill="#060607" />
        {[[16, 16], [454, 16], [16, 284], [454, 284], [235, 240]].map(([sx, sy]) => screw(sx, sy))}
        <rect width={470} height={300} rx={15} fill={`url(#${id}-sheen)`} opacity={0.55} />
      </g>
    </Frame>
  );
};

// eslint-disable-next-line react-refresh/only-export-components -- the lookup table of the four mockups above
export const MOCKUP_VIEWS: Record<CoverMockupId, React.FC<MockupProps>> = {
  flat: FlatMockup,
  vinyl: VinylMockup,
  cd: CdMockup,
  cassette: CassetteMockup,
};
