/**
 * realParts.tsx - shared realistic drawing parts for SVG hardware panels (owner 2026-12-26: "make hw ui's look realistic").
 * Original drawings, no maker artwork and no photo. The colours are panel art, so they are literal, not tokens.
 *
 * One light for every part: from the top left (thoughts/shared/design/hardware-light/2026-12-20-light-rig.md), so
 * highlights sit top left, shade and cast shadows bottom right. Static paint only: gradients and one noise image,
 * no filter element, no blend mode, no animation. A knob turn moves the pointer alone.
 *
 * Use: put <RealDefs /> first inside the panel's <svg> (once), then the parts. All parts are drawings without
 * behaviour; the panel wraps them in its own role="button" / EurorackKnob (pass `realKnob(...)` as its `look`).
 * A pressable part darkens while its nearest ancestor with class `group` is :active.
 */
import React from 'react';

/** The same fractal noise the Fairlight panel uses (cmi/CMIPanel.css), drawn once by the browser as an image. */
const GRAIN = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.1' numOctaves='2' seed='7'/%3E%3CfeColorMatrix values='0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.55 0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E";

type Stop = [offset: number, color: string, opacity?: number];
const stops = (list: Stop[]) => list.map(([offset, color, opacity]) => <stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />);
/** A gradient along the light: from the top left to the bottom right, or straight down with `down`. */
const fade = (id: string, list: Stop[], down = false) => <linearGradient id={id} x1={0} y1={0} x2={down ? 0 : 1} y2={1}>{stops(list)}</linearGradient>;
const glow = (id: string, list: Stop[], cx = 0.5, cy = 0.5, r = 0.5) => <radialGradient id={id} cx={cx} cy={cy} r={r}>{stops(list)}</radialGradient>;

/** Paint servers of all parts. Once per <svg>. */
export const RealDefs: React.FC = () => (
  <defs>
    <pattern id="rp-grain" width={160} height={160} patternUnits="userSpaceOnUse"><image href={GRAIN} width={160} height={160} /></pattern>
    {/* brushed metal: fine horizontal lines */}
    <pattern id="rp-brushed" width={64} height={6} patternUnits="userSpaceOnUse">
      <rect y={0.5} width={64} height={0.6} fill="#fff" opacity={0.2} /><rect y={2.4} width={64} height={0.5} fill="#000" opacity={0.12} />
      <rect y={4.2} width={64} height={0.5} fill="#fff" opacity={0.1} />
    </pattern>
    {/* wood: long uneven grain lines */}
    <pattern id="rp-wood" width={240} height={22} patternUnits="userSpaceOnUse">
      <path d="M0 3 C60 0 120 7 240 3 M0 9 C80 13 150 6 240 9 M0 15 C50 12 170 19 240 15 M0 20 C90 22 160 18 240 20" fill="none" stroke="#000" strokeOpacity={0.22} strokeWidth={1} />
      <path d="M0 6 C70 8 140 3 240 6 M0 12 C40 10 190 15 240 12" fill="none" stroke="#fff" strokeOpacity={0.1} strokeWidth={0.8} />
    </pattern>
    {/* light falling over any surface: lit top left, shaded bottom right */}
    {fade('rp-sheen', [[0, '#fff', 0.34], [0.45, '#fff', 0], [0.55, '#000', 0], [1, '#000', 0.2]])}
    {fade('rp-sheen-soft', [[0, '#fff', 0.14], [0.5, '#fff', 0], [1, '#000', 0.12]])}
    {/* a wall going down into a recess: dark at the top */}
    {fade('rp-recess', [[0, '#000', 0.55], [0.35, '#000', 0.12], [1, '#fff', 0.1]], true)}
    {glow('rp-shadow', [[0, '#000', 0.5], [0.55, '#000', 0.28], [1, '#000', 0]])}
    {fade('rp-knob-side', [[0, '#5b5d62'], [0.45, '#232427'], [1, '#050506']])}
    {glow('rp-knob-top', [[0, '#5a5c61'], [0.6, '#2a2b2f'], [1, '#17181a']], 0.34, 0.3, 0.8)}
    {fade('rp-metal', [[0, '#fbfbf9'], [0.3, '#c9cacc'], [0.5, '#8e9093'], [0.7, '#d5d6d8'], [1, '#77797c']])}
    {glow('rp-screw', [[0, '#f4f4f1'], [0.6, '#a3a49f'], [1, '#5f605c']], 0.35, 0.3, 0.75)}
    {glow('rp-lens', [[0, '#fff', 0.95], [0.35, '#fff', 0.35], [1, '#fff', 0]], 0.42, 0.38, 0.6)}
    {fade('rp-glass', [[0, '#fff', 0.16], [0.3, '#fff', 0.03], [0.31, '#fff', 0], [1, '#000', 0.25]])}
  </defs>
);

export type CaseMaterial = 'paint' | 'plastic' | 'metal' | 'wood';
const CASE_COLOR: Record<CaseMaterial, string> = { paint: '#e7e6e1', plastic: '#d8d3c2', metal: '#b9bbbe', wood: '#7a4a25' };

/**
 * A surface of the case: painted steel, moulded plastic, brushed metal or wood, lit from the top left, with a bevelled
 * edge. Use it for the whole case and again for cheeks, wells and plates. `raised` false = a plate lying flush (no bevel).
 */
export const RealSurface: React.FC<{
  x?: number; y?: number; width: number; height: number; rx?: number; material?: CaseMaterial; color?: string; raised?: boolean;
}> = ({ x = 0, y = 0, width, height, rx = 4, material = 'paint', color, raised = true }) => (
  <g aria-hidden="true" style={{ pointerEvents: 'none' }}>
    <rect x={x} y={y} width={width} height={height} rx={rx} fill={color ?? CASE_COLOR[material]} />
    {material === 'metal' && <rect x={x} y={y} width={width} height={height} rx={rx} fill="url(#rp-brushed)" />}
    {material === 'wood' && <rect x={x} y={y} width={width} height={height} rx={rx} fill="url(#rp-wood)" />}
    <rect x={x} y={y} width={width} height={height} rx={rx} fill="url(#rp-grain)" opacity={material === 'plastic' ? 0.22 : material === 'paint' ? 0.13 : 0.1} />
    <rect x={x} y={y} width={width} height={height} rx={rx} fill={`url(#${material === 'paint' ? 'rp-sheen-soft' : 'rp-sheen'})`} />
    {raised && (
      <>
        <rect x={x + 0.5} y={y + 0.5} width={width - 1} height={height - 1} rx={rx} fill="none" stroke="#000" strokeOpacity={0.45} />
        <path d={`M${x + 1.5} ${y + height - rx} V${y + rx + 1.5} Q${x + 1.5} ${y + 1.5} ${x + rx + 1.5} ${y + 1.5} H${x + width - rx}`} fill="none" stroke="#fff" strokeOpacity={0.75} />
        <path d={`M${x + width - 1.5} ${y + rx} V${y + height - rx - 1.5} Q${x + width - 1.5} ${y + height - 1.5} ${x + width - rx - 1.5} ${y + height - 1.5} H${x + rx}`} fill="none" stroke="#000" strokeOpacity={0.28} />
      </>
    )}
  </g>
);

/** A seam between two case parts, or an engraved rule: a dark line with the lit edge beside it. */
export const RealSeam: React.FC<{ x1: number; y1: number; x2: number; y2: number }> = ({ x1, y1, x2, y2 }) => {
  const upright = x1 === x2;
  return (
    <g aria-hidden="true">
      <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#000" strokeOpacity={0.4} />
      <line x1={x1 + (upright ? 1 : 0)} y1={y1 + (upright ? 0 : 1)} x2={x2 + (upright ? 1 : 0)} y2={y2 + (upright ? 0 : 1)} stroke="#fff" strokeOpacity={0.6} />
    </g>
  );
};

/** A screw head; `turn` = angle of its slot in degrees, `cross` = cross head. */
export const RealScrew: React.FC<{ cx: number; cy: number; r?: number; turn?: number; cross?: boolean }> = ({ cx, cy, r = 5, turn = 30, cross = false }) => (
  <g transform={`translate(${cx} ${cy})`} aria-hidden="true">
    <circle cx={0.8} cy={1} r={r + 0.6} fill="#000" opacity={0.3} />
    <circle r={r} fill="url(#rp-screw)" stroke="#000" strokeOpacity={0.5} strokeWidth={0.75} />
    <g transform={`rotate(${turn})`}>
      <rect x={-r * 0.72} y={-r * 0.14} width={r * 1.44} height={r * 0.28} fill="#2a2a28" />
      {cross && <rect x={-r * 0.14} y={-r * 0.72} width={r * 0.28} height={r * 1.44} fill="#2a2a28" />}
    </g>
  </g>
);

/** What EurorackKnob draws for a knob of `radius`: the still body and the part that turns (pointing up at rotation 0). */
export type KnobLook = (radius: number) => { body: React.ReactNode; pointer: React.ReactNode };

export interface RealKnobStyle {
  /** a wide skirt under the cap (Minimoog, organ); without it the knob is a plain cylinder (TR-909) */
  skirt?: boolean;
  /** 'metal' = a brushed metal disc on the cap; a colour = a painted cap top; leave out for the moulded black top */
  cap?: 'metal' | string;
  /** colour of the pointer line */
  pointer?: string;
}

/** A moulded knob with its cast shadow, side wall, top edge and pointer. Returns a look for EurorackKnob. */
// eslint-disable-next-line react-refresh/only-export-components
export const realKnob = ({ skirt = false, cap, pointer = '#f4f3ee' }: RealKnobStyle = {}): KnobLook => (radius) => {
  const top = radius * (skirt ? 0.64 : 0.78);
  return {
    body: (
      <>
        {/* cast shadow, away from the light; it never takes the pointer */}
        <circle cx={radius * 0.34} cy={radius * 0.46} r={radius * 1.32} fill="url(#rp-shadow)" style={{ pointerEvents: 'none' }} />
        <circle r={radius} fill="url(#rp-knob-side)" stroke="#050506" strokeWidth={0.75} />
        {skirt && <circle r={radius * 0.86} fill="none" stroke="#fff" strokeOpacity={0.16} strokeWidth={0.75} />}
        <circle r={top + 1} fill="#0a0a0b" />
        <circle r={top} fill={cap === 'metal' ? 'url(#rp-metal)' : cap ?? 'url(#rp-knob-top)'} />
        {cap !== undefined && cap !== 'metal' && <circle r={top} fill="url(#rp-sheen)" />}
        {/* the lit top edge */}
        <path d={`M${-top * 0.94} ${-top * 0.34} A${top} ${top} 0 0 1 ${top * 0.34} ${-top * 0.94}`} fill="none" stroke="#fff" strokeOpacity={0.38} strokeWidth={1} strokeLinecap="round" />
      </>
    ),
    pointer: <rect x={-radius * 0.08 - 0.5} y={-radius + 0.5} width={radius * 0.16 + 1} height={radius * 0.96} rx={0.8} fill={pointer} />,
  };
};

/**
 * The face of a key or pad: a cap standing in its well. 'plastic' = a hard cap with a front lip (TR-909 step keys),
 * 'rubber' = a soft matte pad (Speak and Spell, calculators). `lamp`: a lamp window in the cap, lit in that colour
 * when `lit`. Darkens while the surrounding `group` is pressed.
 */
export const RealKey: React.FC<{
  x: number; y: number; width: number; height: number; color?: string; material?: 'plastic' | 'rubber'; well?: string;
  /** 'half': a weaker glow, for the second strength of a step. */
  lamp?: string; lit?: boolean | 'half';
}> = ({ x, y, width, height, color = '#e4dfd0', material = 'plastic', well = '#4f4e4a', lamp, lit = false }) => {
  const rubber = material === 'rubber';
  const rx = rubber ? 5 : 2;
  const lip = rubber ? 0 : Math.round(height * 0.12);
  return (
    <g>
      <rect x={x - 3} y={y - 3} width={width + 6} height={height + 6} rx={rx + 1} fill={well} />
      <rect x={x - 3} y={y - 3} width={width + 6} height={height + 6} rx={rx + 1} fill="url(#rp-recess)" />
      <rect x={x + 1.5} y={y + 2} width={width} height={height} rx={rx} fill="#000" opacity={0.4} />
      <rect x={x} y={y} width={width} height={height} rx={rx} fill={color} />
      <rect x={x} y={y} width={width} height={height} rx={rx} fill="url(#rp-grain)" opacity={rubber ? 0.3 : 0.1} />
      <rect x={x} y={y} width={width} height={height} rx={rx} fill={`url(#${rubber ? 'rp-sheen-soft' : 'rp-sheen'})`} />
      {lip > 0 && <rect x={x} y={y + height - lip} width={width} height={lip} rx={rx} fill="#000" opacity={0.16} />}
      <path d={`M${x + 0.75} ${y + height - lip - rx} V${y + rx} Q${x + 0.75} ${y + 0.75} ${x + rx} ${y + 0.75} H${x + width - rx}`} fill="none" stroke="#fff" strokeOpacity={rubber ? 0.35 : 0.85} strokeWidth={1.2} />
      {lamp && (
        <>
          <rect x={x + width * 0.3} y={y + 6} width={width * 0.4} height={8} rx={1} fill="#1a0706" />
          {lit === true && <rect x={x + width * 0.3 - 4} y={y + 2} width={width * 0.4 + 8} height={16} rx={5} fill={lamp} opacity={0.3} />}
          <rect x={x + width * 0.3 + 1} y={y + 7} width={width * 0.4 - 2} height={6} rx={0.5} fill={lamp} opacity={lit === 'half' ? 0.62 : lit ? 1 : 0.28} />
          {lit === true && <rect x={x + width * 0.3 + 3} y={y + 8.5} width={width * 0.4 - 6} height={2.5} rx={1} fill="#fff" opacity={0.75} />}
        </>
      )}
      <rect x={x} y={y} width={width} height={height} rx={rx} fill="#000" className="opacity-0 group-active:opacity-25" />
    </g>
  );
};

/** A printed note sign: head and stem, for the step guides of the drum machines. */
export const RealNote: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <g data-note-sign aria-hidden="true">
    <ellipse cx={x} cy={y + 9} rx={2.6} ry={1.9} fill="#f3f1ec" />
    <line x1={x + 2.3} y1={y + 9} x2={x + 2.3} y2={y + 2} stroke="#f3f1ec" />
  </g>
);

/** A round panel lamp in its bezel. Lit: a white core, the colour around it and a halo on the panel. */
export const RealLamp: React.FC<{ cx: number; cy: number; r?: number; color?: string; lit: boolean }> = ({ cx, cy, r = 4.5, color = '#ff3b2f', lit }) => (
  <g transform={`translate(${cx} ${cy})`} aria-hidden="true" style={{ pointerEvents: 'none' }}>
    {lit && <><circle r={r * 2.6} fill={color} opacity={0.1} /><circle r={r * 1.9} fill={color} opacity={0.14} /></>}
    <circle r={r + 1.5} fill="#1b1b1d" />
    <circle r={r} fill={color} opacity={lit ? 1 : 0.3} />
    <circle r={r} fill="url(#rp-lens)" opacity={lit ? 1 : 0.35} />
  </g>
);

/** A rocker switch seen from the front: the pressed half lies in shade, the raised half catches the light. */
export const RealRocker: React.FC<{ x: number; y: number; width: number; height: number; on: boolean; color?: string }> = ({ x, y, width, height, on, color = '#232427' }) => {
  const half = height / 2;
  const raised = on ? y : y + half;
  return (
    <g>
      <rect x={x - 2} y={y - 2} width={width + 4} height={height + 4} rx={3} fill="#0b0b0c" />
      <rect x={x} y={y} width={width} height={height} rx={2} fill={color} />
      <rect x={x} y={raised} width={width} height={half} rx={2} fill="url(#rp-sheen)" />
      <line x1={x + 1} y1={raised + 0.75} x2={x + width - 1} y2={raised + 0.75} stroke="#fff" strokeOpacity={0.45} />
      <rect x={x} y={on ? y + half : y} width={width} height={half} rx={2} fill="#000" opacity={0.38} />
      <line x1={x} y1={y + half} x2={x + width} y2={y + half} stroke="#000" strokeOpacity={0.6} />
    </g>
  );
};

/** A slide switch: a slot with depth and a ridged cap at `position` 0..1 along the longer side. */
export const RealSlide: React.FC<{ x: number; y: number; width: number; height: number; position: number; color?: string }> = ({ x, y, width, height, position, color = '#2c2d30' }) => {
  const along = width >= height;
  const cap = (along ? width : height) * 0.42;
  const at = position * ((along ? width : height) - cap);
  const cx = along ? x + at : x, cy = along ? y : y + at, cw = along ? cap : width, ch = along ? height : cap;
  return (
    <g>
      <rect x={x - 2} y={y - 2} width={width + 4} height={height + 4} rx={2} fill="#070708" />
      <rect x={x - 2} y={y - 2} width={width + 4} height={height + 4} rx={2} fill="url(#rp-recess)" />
      <rect x={cx + 1} y={cy + 1.5} width={cw} height={ch} rx={1.5} fill="#000" opacity={0.5} />
      <rect x={cx} y={cy} width={cw} height={ch} rx={1.5} fill={color} />
      <rect x={cx} y={cy} width={cw} height={ch} rx={1.5} fill="url(#rp-sheen)" />
      {[0.3, 0.5, 0.7].map((f) => (along
        ? <line key={f} x1={cx + cw * f} y1={cy + 1.5} x2={cx + cw * f} y2={cy + ch - 1.5} stroke="#000" strokeOpacity={0.55} />
        : <line key={f} x1={cx + 1.5} y1={cy + ch * f} x2={cx + cw - 1.5} y2={cy + ch * f} stroke="#000" strokeOpacity={0.55} />))}
    </g>
  );
};

/** A display window: bezel, dark tinted glass, what shows behind it (`children`), and the reflection on top. */
export const RealGlass: React.FC<{ x: number; y: number; width: number; height: number; tint?: string; children?: React.ReactNode }> = ({ x, y, width, height, tint = '#1a0504', children }) => (
  <g>
    <rect x={x - 3} y={y - 3} width={width + 6} height={height + 6} rx={3} fill="#111113" />
    <rect x={x - 3} y={y - 3} width={width + 6} height={height + 6} rx={3} fill="url(#rp-recess)" />
    <rect x={x} y={y} width={width} height={height} rx={1.5} fill={tint} />
    {children}
    <rect x={x} y={y} width={width} height={height} rx={1.5} fill="url(#rp-glass)" style={{ pointerEvents: 'none' }} />
  </g>
);

/**
 * The display of a rack unit: a glass window that fills one well of its case (name the well's top edge in
 * RealRackCase `wells`), with the plots (HTML, in their `screen` form) behind the glass.
 */
export const RealDisplayWell: React.FC<{ width: number; y: number; height: number; children: React.ReactNode }> = ({ width, y, height, children }) => (
  <RealGlass x={36} y={y + 10} width={width - 72} height={height - 20} tint="#0c0d0f">
    <foreignObject x={42} y={y + 14} width={width - 84} height={height - 28}>{children}</foreignObject>
  </RealGlass>
);

/** A printed block: a bar of ink with the legend left in another colour, as on drum machine section heads. */
export const RealPrintBar: React.FC<{ x: number; y: number; width: number; height: number; color: string; ink: string; text: string; size: number }> = ({ x, y, width, height, color, ink, text, size }) => (
  <g style={{ pointerEvents: 'none' }}>
    <rect x={x} y={y} width={width} height={height} rx={1} fill={color} />
    <text x={x + width / 2} y={y + height / 2 + size * 0.36} fontSize={size} fontWeight={500} textAnchor="middle" fill={ink}>{text}</text>
  </g>
);

/**
 * A legend printed on a rack unit that copies no real device: light ink, one line. `head` is a section head.
 * Not ModulePanel's PanelLabel: that one carries a theme-ink class, and nothing inside a drawn unit may name a theme colour.
 */
export const RealLabel: React.FC<{ x: number; y: number; text: string; head?: boolean }> = ({ x, y, text, head = false }) => (
  <text x={x} y={y} fontSize={head ? 13 : 11} fontWeight={head ? 500 : undefined} textAnchor="middle" fill="#f3f1ec" style={{ pointerEvents: 'none' }}>{text}</text>
);

/** The knob of a rack unit that copies no real device: black body, brushed metal cap. */
// eslint-disable-next-line react-refresh/only-export-components
export const RACK_KNOB = realKnob({ cap: 'metal' });

/**
 * The case of a rack unit that copies no real device (a chip that never had a panel of its own): dark painted steel,
 * four rack screws, its name, and a sunken well for each row of controls (`wells` = their top edges). Put it first in a
 * `bare` ModulePanel. The whole unit is drawn hardware, as the other panels are: a plate in theme colours under drawn
 * knobs and buttons mixed two looks (owner 2026-12-25: "ugly as it mixes light/dark theme").
 */
export const RealRackCase: React.FC<{ width: number; height: number; title: string; subtitle?: string; wells: number[]; wellHeight: number }> = ({
  width, height, title, subtitle, wells, wellHeight,
}) => (
  <>
    <RealDefs />
    <RealSurface width={width} height={height} rx={6} color="#34363b" />
    {[[14, 12], [width - 14, 12], [14, height - 12], [width - 14, height - 12]].map(([x, y], i) => <RealScrew key={`${x}-${y}`} cx={x} cy={y} turn={20 + i * 35} />)}
    <text x={30} y={40} fontSize={24} fill="#f3f1ec">{title}</text>
    {subtitle && <text x={31} y={56} fontSize={11} fill="#f3f1ec" opacity={0.75}>{subtitle}</text>}
    {wells.map((y) => (
      <g key={y} aria-hidden="true" style={{ pointerEvents: 'none' }}>
        <RealSurface x={24} y={y} width={width - 48} height={wellHeight} color="#222327" raised={false} />
        <rect x={24} y={y} width={width - 48} height={10} rx={4} fill="url(#rp-recess)" opacity={0.6} />
        <rect x={24.5} y={y + 0.5} width={width - 49} height={wellHeight - 1} rx={4} fill="none" stroke="#000" strokeOpacity={0.5} />
      </g>
    ))}
  </>
);
