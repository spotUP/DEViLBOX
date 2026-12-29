/**
 * upRoughTingKeys.tsx - the keys, pads and fader cap of Up Rough Ting, one drawing for the hardware front and the
 * desktop view.
 *
 * On the real box (maker's shop photo of the front and the front drawing in the guide; measured in
 * thoughts/shared/research/up-rough-ting-front-against-box-2026-12-27.md) every key and pad is a cap standing in a black
 * opening of the case. The opening is barely wider than the cap (about 3 % of the cap on each side, a little more at
 * the foot), the cap has clearly rounded corners (about 8 % of its width) and a softly domed face: lit along the top,
 * shaded at the foot. Own drawing, nothing traced.
 */
import React from 'react';
import { TING_EDGE, TING_KEY_COLOR } from './tingMaterials';

const OPENING = '#131311';

/** A cap in its opening. x, y, width, height are the OPENING: the place the part takes on the case. */
export const TingKey: React.FC<{ x: number; y: number; width: number; height: number; color?: string }> = ({ x, y, width, height, color = TING_KEY_COLOR }) => {
  const cx = x + 1.5, cy = y + 1.5, w = width - 3, h = height - 4;
  const rx = Math.min(4, h / 3);
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={1} fill={OPENING} />
      <rect x={cx} y={cy} width={w} height={h} rx={rx} fill={color} />
      <rect x={cx} y={cy} width={w} height={h} rx={rx} fill="url(#rp-sheen)" />
      {/* shaded foot and right side, lit top and left side: the dome of the cap */}
      <path d={`M${cx + rx} ${cy + h - 0.7} H${cx + w - rx} Q${cx + w - 0.7} ${cy + h - 0.7} ${cx + w - 0.7} ${cy + h - rx} V${cy + rx}`} fill="none" stroke="#000" strokeOpacity={0.22} strokeWidth={1.4} />
      <path d={`M${cx + 0.7} ${cy + h - rx} V${cy + rx} Q${cx + 0.7} ${cy + 0.7} ${cx + rx} ${cy + 0.7} H${cx + w - rx}`} fill="none" stroke={TING_EDGE} strokeOpacity={0.7} strokeWidth={1.1} />
      <rect x={cx} y={cy} width={w} height={h} rx={rx} fill="#000" className="opacity-0 group-active:opacity-25" />
    </g>
  );
};

/** Radius of the fader cap against the width of the box (photo: 0.022). */
export const TING_FADER_CAP = 12;

/** The fader cap: a round stem of the case colour standing out of the slot, seen from above. */
export const TingFaderCap: React.FC<{ cx: number; cy: number; r?: number; color?: string }> = ({ cx, cy, r = TING_FADER_CAP, color = TING_KEY_COLOR }) => (
  <g style={{ pointerEvents: 'none' }}>
    {/* it stands high: a long shadow away from the light */}
    <circle cx={cx + r * 0.3} cy={cy + r * 0.42} r={r * 1.3} fill="url(#rp-shadow)" />
    <circle cx={cx} cy={cy} r={r + 0.6} fill="#000" fillOpacity={0.35} />
    <circle cx={cx} cy={cy} r={r} fill={color} />
    <circle cx={cx} cy={cy} r={r} fill="url(#rp-sheen)" />
    <circle cx={cx} cy={cy} r={r - 0.7} fill="none" stroke="#fff" strokeOpacity={0.45} strokeWidth={0.8} />
  </g>
);
