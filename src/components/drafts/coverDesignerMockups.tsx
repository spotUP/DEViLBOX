/**
 * Cover designer draft: the four mockups, each one SVG so it can be saved as a picture.
 * The objects (record, cases, cassette) are pictures of real things and keep their own colours;
 * the surface they lie on is transparent, so the theme of the page shows through.
 */
import React, { useId } from 'react';
import { CoverArt } from './coverDesignerArt';
import { fitSize, metaLine, paletteOf, type CoverDesign, type CoverMockupId } from './coverDesignerDraftState';

const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";

export interface MockupProps {
  design: CoverDesign;
  ref?: React.Ref<SVGSVGElement>;
}

/** useId holds colons; an SVG id reference is safer without them. */
const useSvgId = (): string => `cover${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

const Frame: React.FC<{ ref?: React.Ref<SVGSVGElement>; width: number; label: string; kind: CoverMockupId; children: React.ReactNode }> = ({ ref, width, label, kind, children }) => (
  <svg ref={ref} viewBox={`0 0 ${width} 680`} role="img" aria-label={label} data-testid={`mockup-${kind}`} className="w-full h-auto block">
    {children}
  </svg>
);

/** A soft shadow under an object. */
const Shadow: React.FC<{ id: string }> = ({ id }) => (
  <filter id={`${id}-shadow`} x="-10%" y="-10%" width="120%" height="125%">
    <feGaussianBlur stdDeviation={9} />
  </filter>
);

/** Light falling across clear plastic. */
const Gloss: React.FC<{ x: number; y: number; w: number; h: number; r?: number }> = ({ x, y, w, h, r = 6 }) => (
  <g>
    <path d={`M${x + w * 0.08} ${y}H${x + w * 0.42}L${x + w * 0.12} ${y + h}H${x}V${y + h * 0.2}Z`} fill="#ffffff" opacity={0.07} />
    <rect x={x + 0.75} y={y + 0.75} width={w - 1.5} height={h - 1.5} rx={r} fill="none" stroke="#ffffff" strokeWidth={1.5} opacity={0.35} />
  </g>
);

export const FlatMockup: React.FC<MockupProps> = ({ design, ref }) => {
  const id = useSvgId();
  return (
    <Frame ref={ref} width={680} label="Flat cover" kind="flat">
      <defs><Shadow id={id} /></defs>
      <rect x={46} y={52} width={600} height={600} fill="#000000" opacity={0.4} filter={`url(#${id}-shadow)`} />
      <CoverArt design={design} id={id} x={40} y={40} />
    </Frame>
  );
};

export const VinylMockup: React.FC<MockupProps> = ({ design, ref }) => {
  const id = useSvgId();
  const p = paletteOf(design);
  return (
    <Frame ref={ref} width={1040} label="Vinyl with sleeve" kind="vinyl">
      <defs>
        <Shadow id={id} />
      </defs>
      <circle cx={734} cy={350} r={290} fill="#000000" opacity={0.35} filter={`url(#${id}-shadow)`} />
      <circle cx={730} cy={340} r={290} fill="#101012" />
      {Array.from({ length: 22 }, (_, i) => (
        <circle key={i} cx={730} cy={340} r={112 + i * 8} fill="none" stroke={i % 6 === 5 ? '#050506' : '#2c2c31'} strokeWidth={i % 6 === 5 ? 3 : 1} />
      ))}
      <path d="M730 340L985 215A290 290 0 0 1 1016 300Z" fill="#ffffff" opacity={0.08} />
      <path d="M730 340L475 465A290 290 0 0 1 444 380Z" fill="#ffffff" opacity={0.08} />
      <circle cx={730} cy={340} r={98} fill={p.accent} />
      <circle cx={730} cy={340} r={88} fill="none" stroke={p.bg} strokeWidth={1.5} opacity={0.6} />
      <text x={730} y={302} textAnchor="middle" fontFamily={SANS} fontSize={fitSize(design.title, 150, 17, 0.56)} fontWeight={700} fill={p.bg}>{design.title}</text>
      <text x={730} y={388} textAnchor="middle" fontFamily={SANS} fontSize={fitSize(design.artist, 120, 14, 0.56)} fill={p.bg}>{design.artist}</text>
      <text x={730} y={408} textAnchor="middle" fontFamily={SANS} fontSize={10} fill={p.bg}>{design.catalogue} / Side A / 33 RPM</text>
      <circle cx={730} cy={340} r={7} fill="#6f7278" />
      <rect x={46} y={52} width={600} height={600} fill="#000000" opacity={0.45} filter={`url(#${id}-shadow)`} />
      <CoverArt design={design} id={id} x={40} y={40} />
      <rect x={634} y={40} width={6} height={600} fill="#000000" opacity={0.28} />
      <rect x={40.75} y={40.75} width={598.5} height={598.5} fill="none" stroke="#ffffff" strokeWidth={1.5} opacity={0.18} />
    </Frame>
  );
};

export const CdMockup: React.FC<MockupProps> = ({ design, ref }) => {
  const id = useSvgId();
  const p = paletteOf(design);
  return (
    <Frame ref={ref} width={980} label="CD case" kind="cd">
      <defs>
        <Shadow id={id} />
        <linearGradient id={`${id}-silver`} x1={0} y1={0} x2={1} y2={1}>
          <stop offset="0" stopColor="#f4f6f8" /><stop offset="0.45" stopColor="#aeb5be" /><stop offset="0.6" stopColor="#e6e9ed" /><stop offset="1" stopColor="#9fa6b0" />
        </linearGradient>
      </defs>
      <circle cx={684} cy={350} r={262} fill="#000000" opacity={0.35} filter={`url(#${id}-shadow)`} />
      <circle cx={680} cy={340} r={262} fill={`url(#${id}-silver)`} />
      <circle cx={680} cy={340} r={254} fill={p.bg} />
      <circle cx={680} cy={340} r={170} fill="none" stroke={p.accent} strokeWidth={26} />
      <circle cx={680} cy={340} r={236} fill="none" stroke={p.dim} strokeWidth={2} />
      <text x={806} y={236} textAnchor="middle" fontFamily={SANS} fontSize={fitSize(design.title, 150, 22, 0.56)} fontWeight={700} fill={p.ink}>{design.title}</text>
      <text x={806} y={446} textAnchor="middle" fontFamily={SANS} fontSize={fitSize(design.artist, 120, 16, 0.56)} fill={p.ink}>{design.artist}</text>
      <text x={806} y={466} textAnchor="middle" fontFamily={SANS} fontSize={10} fill={p.ink} opacity={0.8}>{design.catalogue}</text>
      <circle cx={680} cy={340} r={74} fill={`url(#${id}-silver)`} />
      <circle cx={680} cy={340} r={36} fill="#d9dde2" stroke="#8d949e" strokeWidth={1} />
      <circle cx={680} cy={340} r={17} fill="#5f636a" />
      <rect x={46} y={62} width={644} height={580} rx={6} fill="#000000" opacity={0.45} filter={`url(#${id}-shadow)`} />
      <rect x={40} y={50} width={644} height={580} rx={6} fill="#17181c" />
      {Array.from({ length: 34 }, (_, i) => <rect key={i} x={54} y={66 + i * 16.4} width={36} height={6} rx={2} fill="#ffffff" opacity={0.12} />)}
      <CoverArt design={design} id={id} x={104} y={50} size={580} />
      <rect x={300} y={50} width={90} height={10} fill="#ffffff" opacity={0.22} />
      <rect x={300} y={620} width={90} height={10} fill="#ffffff" opacity={0.22} />
      <rect x={674} y={250} width={10} height={180} fill="#ffffff" opacity={0.16} />
      <Gloss x={40} y={50} w={644} h={580} />
    </Frame>
  );
};

/** One tape reel behind the window. */
const Reel: React.FC<{ cx: number; cy: number; tape: number }> = ({ cx, cy, tape }) => (
  <g>
    <circle cx={cx} cy={cy} r={tape} fill="#3a2a20" />
    <circle cx={cx} cy={cy} r={24} fill="#eceef1" />
    <circle cx={cx} cy={cy} r={13} fill="#17181c" />
    {[0, 60, 120, 180, 240, 300].map((a) => <rect key={a} x={cx - 2} y={cy - 13} width={4} height={6} fill="#eceef1" transform={`rotate(${a} ${cx} ${cy})`} />)}
  </g>
);

export const CassetteMockup: React.FC<MockupProps> = ({ design, ref }) => {
  const id = useSvgId();
  const p = paletteOf(design);
  const meta = metaLine(design);
  return (
    <Frame ref={ref} width={980} label="Cassette with inlay" kind="cassette">
      <defs>
        <Shadow id={id} />
        <clipPath id={`${id}-window`}><rect x={598} y={292} width={244} height={76} rx={10} /></clipPath>
      </defs>
      {/* Case with the inlay card: spine on the left, the cover on the front panel, the text strip under it. */}
      <rect x={32} y={52} width={420} height={600} rx={6} fill="#000000" opacity={0.45} filter={`url(#${id}-shadow)`} />
      <rect x={26} y={40} width={420} height={600} rx={6} fill="#17181c" />
      <rect x={32} y={46} width={34} height={588} fill={p.accent} />
      <text transform="translate(49 340) rotate(-90)" textAnchor="middle" dominantBaseline="central" fontFamily={SANS} fontSize={fitSize(`${design.artist} ${design.title}`, 540, 18, 0.56)} fontWeight={700} fill={p.bg}>
        {design.artist} - {design.title}
      </text>
      <rect x={66} y={46} width={374} height={588} fill={p.bg} />
      <CoverArt design={design} id={id} x={66} y={46} size={374} />
      <rect x={66} y={420} width={374} height={5} fill={p.accent} />
      <text x={82} y={470} fontFamily={SANS} fontSize={fitSize(design.title, 340, 30, 0.56)} fontWeight={700} fill={p.ink}>{design.title}</text>
      <text x={82} y={502} fontFamily={SANS} fontSize={fitSize(design.artist, 340, 20, 0.54)} fill={p.ink}>{design.artist}</text>
      <text x={82} y={560} fontFamily={SANS} fontSize={fitSize(meta, 340, 14, 0.54)} fill={p.ink} opacity={0.85}>{meta}</text>
      <text x={82} y={582} fontFamily={SANS} fontSize={fitSize(design.note, 340, 12, 0.5)} fill={p.ink} opacity={0.7}>{design.note}</text>
      <text x={82} y={616} fontFamily={SANS} fontSize={11} fill={p.accent}>Side A / Side B</text>
      <Gloss x={26} y={40} w={420} h={600} />

      {/* The cassette. */}
      <rect x={506} y={212} width={440} height={280} rx={14} fill="#000000" opacity={0.45} filter={`url(#${id}-shadow)`} />
      <rect x={500} y={200} width={440} height={280} rx={14} fill="#2a2c31" />
      <rect x={500.75} y={200.75} width={438.5} height={278.5} rx={14} fill="none" stroke="#ffffff" strokeWidth={1.5} opacity={0.14} />
      <rect x={522} y={218} width={396} height={176} rx={6} fill={p.bg} />
      <rect x={522} y={218} width={396} height={30} rx={6} fill={p.accent} />
      <rect x={522} y={236} width={396} height={12} fill={p.accent} />
      <text x={536} y={234} dominantBaseline="central" fontFamily={SANS} fontSize={16} fontWeight={700} fill={p.bg}>A</text>
      <text x={562} y={234} dominantBaseline="central" fontFamily={SANS} fontSize={fitSize(design.title, 330, 16, 0.56)} fontWeight={700} fill={p.bg}>{design.title}</text>
      <text x={536} y={274} fontFamily={SANS} fontSize={fitSize(design.artist, 360, 14, 0.54)} fill={p.ink}>{design.artist}</text>
      <text x={904} y={274} textAnchor="end" fontFamily={SANS} fontSize={11} fill={p.ink} opacity={0.8}>{design.catalogue}</text>
      <rect x={598} y={292} width={244} height={76} rx={10} fill="#0c0d10" />
      <g clipPath={`url(#${id}-window)`}>
        <Reel cx={650} cy={330} tape={58} />
        <Reel cx={790} cy={330} tape={34} />
      </g>
      <rect x={598.75} y={292.75} width={242.5} height={74.5} rx={10} fill="none" stroke="#ffffff" strokeWidth={1.5} opacity={0.2} />
      <text x={720} y={386} textAnchor="middle" fontFamily={SANS} fontSize={10} fill={p.ink} opacity={0.75}>{design.label}</text>
      <path d="M580 480L600 412H840L860 480Z" fill="#1d1f23" />
      {[628, 676, 720, 764, 812].map((x, i) => <circle key={x} cx={x} cy={452} r={i === 2 ? 5 : 8} fill="#0c0d10" />)}
      {[[516, 216], [924, 216], [516, 464], [924, 464]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={5} fill="#16171a" stroke="#4a4d54" strokeWidth={1} />)}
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
