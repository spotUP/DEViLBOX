/**
 * upRoughTingKnobs.tsx - the knobs of Up Rough Ting, one drawing for the hardware front and the desktop view.
 *
 * The real knob is a top hat: a wide, thin, flat brim lying on the case and a tall narrow crown standing in its middle,
 * half as wide as the brim, flat on top, the whole knob one colour. From straight above that is two circles; what makes
 * it read as a hat is the shadow the tall crown throws across the brim and the dark line at the crown's foot.
 * Own drawing after the maker's product photos and the line drawing in the guide; nothing traced.
 */
import type { KnobLook } from '../realParts';
import { TING_ACCENT, TING_ACCENT_CROWN, TING_DARK, TING_DARK_CROWN, TING_KNOB, TING_KNOB_CROWN, TING_PALE } from './tingMaterials';

/** Crown width against the brim, as in the guide's drawing of the front. */
const CROWN = 0.5;

const hatKnob = (brim: string, crown: string, mark: string): KnobLook => (radius) => {
  const top = radius * CROWN;
  return {
    body: (
      <>
        {/* the knob stands high, so its shadow on the case is long */}
        <circle cx={radius * 0.36} cy={radius * 0.5} r={radius * 1.36} fill="url(#rp-shadow)" style={{ pointerEvents: 'none' }} />
        {/* brim: flat, with a lit edge */}
        <circle r={radius} fill={brim} stroke="#000" strokeOpacity={0.3} strokeWidth={0.75} />
        <circle r={radius - 1} fill="none" stroke="#fff" strokeOpacity={0.3} strokeWidth={0.75} />
        {/* the crown's shadow across the brim, away from the light, cut off at the brim's edge */}
        <clipPath id={`urt-brim-${radius}`}><circle r={radius - 0.4} /></clipPath>
        <g clipPath={`url(#urt-brim-${radius})`} style={{ pointerEvents: 'none' }}>
          <circle cx={radius * 0.3} cy={radius * 0.4} r={top * 1.05} fill="#000" fillOpacity={0.22} />
          <circle cx={radius * 0.14} cy={radius * 0.19} r={top * 1.08} fill="#000" fillOpacity={0.2} />
        </g>
        {/* the foot of the crown, then its flat top with a lit rim */}
        <circle r={top + 0.75} fill="#000" fillOpacity={0.4} />
        <circle r={top} fill={crown} />
        <circle r={top} fill="url(#rp-sheen)" />
        <circle r={top - 0.6} fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={0.75} />
      </>
    ),
    // the mark lies on the brim, where the crown never hides it, with a dot on the crown above it
    pointer: (
      <>
        <rect x={-Math.max(1, radius * 0.08)} y={-radius + 1.5} width={Math.max(2, radius * 0.16)} height={radius - top - 3} rx={1} fill={mark} />
        <circle cy={-top * 0.55} r={Math.max(0.9, radius * 0.07)} fill={mark} />
      </>
    ),
  };
};

/** Volume, and every plain knob of the desktop view. */
export const KNOB_WHITE = hatKnob(TING_KNOB, TING_KNOB_CROWN, TING_DARK);
/** Knob X. */
export const KNOB_ACCENT = hatKnob(TING_ACCENT, TING_ACCENT_CROWN, TING_PALE);
/** Knob Y. */
export const KNOB_DARK = hatKnob(TING_DARK, TING_DARK_CROWN, TING_PALE);
