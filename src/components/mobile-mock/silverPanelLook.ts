/**
 * The moulded panel edges of the silver 303 look, for the whole app: every plain 1px line that a panel or a
 * separator draws becomes a piece of the hardware case from the draft (Db303SilverLook.tsx for the day values,
 * hardwareLight.tsx for the night ones).
 *
 *   case    the outer panel: a dialog, a deck, a card            rounded corners, bevel, thick lower edge, cast shadow
 *   raised  a bordered box inside a panel                        the keyboard sub-panel of the draft
 *   step    a band that ends in one line (toolbar, footer, rail) the moulded ledge between two sections of the case
 *   groove  a thin separator, a heading rule, a dashed slot      a line cut into the panel
 *
 * The edge rules change only box-shadow, border colour and radius. The ledges are inset: the next band in the
 * page paints its own background over an outer shadow.
 *
 * `silverCaseLayoutCss` then sets the main areas of the app apart as separate cases on the desk, as the draft does:
 * a small gap, the desk colour in the gap, and the thick case edge (lower side, ring, cast shadow) on each area.
 * It is the only part that moves layout (margin, padding), and every rule of it hangs on a data attribute.
 */

const ROOT = 'html[data-silver-look]';
// Controls, tabs and the LCD windows (with everything inside them) keep the look they have.
const KEEP = 'button,input,textarea,select,canvas,[data-ui],[role=tab],[role=switch],[data-pattern-editor],[data-track-scopes],[data-piano-roll],.viz-frame,:is(button,[role=tab],[data-pattern-editor],[data-track-scopes],[data-piano-roll],.viz-frame,.knob-container) *';
// A panel line is a border in one of the border tokens; a border with its own colour is a marker, not a panel edge.
const LINE = ':is([class*="border-dark-border"],[class*="border-ft2-border"])';

/** Night edge light, as a share of the drawn values below (owner 2026-12-21: edge glow on panels, dialogs and buttons down by about 50%). */
const NIGHT_EDGE = 0.5;
export const edgeAlpha = (alpha: number): number => +(alpha * NIGHT_EDGE).toFixed(3);
/** The lamp's light on an edge at night. */
export const nightEdge = (alpha: number): string => `rgb(var(--hwl-wash-rgb)/${edgeAlpha(alpha)})`;
const wash = nightEdge;
const fill = (alpha: number): string => `rgb(var(--hwl-fill-rgb)/${edgeAlpha(alpha)})`;

/** The three homes of a synth's controls: the shared editor, a format synth's own controls, the docked knob panel. */
export const EDITORS = ':is(.synth-editor-container,.synth-controls-flow,.tb303-knob-panel)';

type Side = 'b' | 't' | 'r' | 'l';
const SIDE_NAME: Record<Side, string> = { b: 'bottom', t: 'top', r: 'right', l: 'left' };
/** An offset along the side's axis: `at('b', 2)` is 2px up from the lower edge, as a box-shadow offset pair. */
const at = (side: Side, px: number): string => (side === 'b' ? `0 ${-px}px` : side === 't' ? `0 ${px}px` : side === 'r' ? `${-px}px 0` : `${px}px 0`);

/** The ledge between two sections (`.db303-mid`): the dark line, two shaded treads, the lit lip of the next section. */
function step(side: Side, night: boolean): string {
  const ends = side === 'b' || side === 'r';
  if (night) {
    // The lamp is above: a band that ends here shades into the black gap, and the wash catches the lip of the next band.
    return ends
      ? `border-${SIDE_NAME[side]}-color:${wash(0.3)};box-shadow:inset ${at(side, 2)} 0 #000,inset ${at(side, 7)} 5px -3px rgba(0,0,0,.7)`
      : `border-${SIDE_NAME[side]}-color:#000;box-shadow:inset ${at(side, 1)} 0 #000,inset ${at(side, 2)} 0 ${wash(0.3)},inset ${at(side, 7)} 5px -3px rgba(0,0,0,.7)`;
  }
  const treads = ends
    ? `inset ${at(side, 2)} 0 #a39fac,inset ${at(side, 4)} 0 #938b94,${at(side, -1.5)} 0 #d9d8e0`
    : `inset ${at(side, 1)} 0 #938b94,inset ${at(side, 3)} 0 #a39fac,inset ${at(side, 4)} 0 #a9a3ae,inset ${at(side, 5.5)} 0 #d9d8e0`;
  return `border-${SIDE_NAME[side]}-color:${ends ? '#a9a3ae' : '#938b94'};box-shadow:${treads}`;
}

/**
 * The case of the draft (`.db303-case`): its lit lip, the lower side seen from above (the draft's 14px gradient, here
 * as stacked hard shadows so that no layout is needed), the dark ring and the shadow it casts on the desk. At night
 * the lamp lights the rim and spills in from the sides.
 */
function thickCase(night: boolean): string {
  return night
    ? `border-color:#000;border-radius:5px 5px 4px 4px;box-shadow:inset 1px 1px 0 ${wash(0.8)},inset 0 2px 4px -1px ${wash(0.5)},inset 22px 0 20px -14px ${wash(0.42)},inset -22px 0 20px -14px ${fill(0.4)},inset 0 -1px 0 #000,0 1px 0 ${wash(0.65)},0 4px 0 #1d1d25,0 7px 0 #101016,0 8px 0 #060608,0 9px 0 ${fill(0.35)},0 0 0 1px #000,0 9px 0 1px #000,0 0 10px 1px ${wash(0.36)},7px 14px 18px rgba(0,0,0,.8)`
    : 'border-color:#85787d;border-radius:5px 5px 4px 4px;box-shadow:inset 1px 1px 0 #f7f6fa,inset -1px 0 0 #8f8c98,inset 0 -1px 0 #938b94,0 1px 0 #e3e6eb,0 2px 0 #c5c3ce,0 4px 0 #b9b6c2,0 6px 0 #a7a3af,0 7px 0 #aca9b6,0 8px 0 #cbccd6,0 9px 0 #877b7e,0 0 0 1px #0b0a0d,0 9px 0 1px #0b0a0d,1px 12px 3px 1px rgba(0,0,0,.6),7px 21px 18px rgba(0,0,0,.55)';
}

/** The desk the cases stand on (`.db303s` by day, the dark room at night). */
const desk = (night: boolean): string =>
  night ? '#030304' : '#35343a radial-gradient(140% 100% at 20% 0%,#5d5b64 0%,#3b3a41 50%,#232227 100%) fixed';

/**
 * The main areas of the app as separate cases with the desk between them. Gaps are small so the pattern keeps its
 * rows. Stacked bars of one area share a case (the header with its tab row; the toolbar with the scopes and the
 * mixer bar; the pattern with its channel headers, footer and dub deck).
 */
export function silverCaseLayoutCss(night: boolean): string {
  const edge = thickCase(night).replace(/box-shadow:([^;]+)/, 'box-shadow:$1!important');
  const shadow = /box-shadow:[^;]+/.exec(edge)?.[0] ?? '';
  const DESK = `${ROOT} :is(#root .h-screen.w-screen,[data-tracker-case],[data-dj-view],[data-dock-frame=drumpad])`;
  const ring = night ? '#000' : '#0b0a0d';
  // A docked panel sits in two `display:contents` wrappers; a closed one (`data-open=false`) has no width.
  const HOME = `${ROOT} [data-order-host] [data-dock-panel]>:not([data-open=false],[data-dock-buttons])`;
  return `/* Separate cases on the desk (silverCaseLayoutCss). */
/* !important: the whole-app look paints the metal on these same elements, later in the sheet. */
${DESK}{background:${desk(night)}!important}
${ROOT} [data-navbar]{margin:6px 6px 13px;${edge}}
${ROOT} [data-navbar]>:last-child{border-bottom-left-radius:4px;border-bottom-right-radius:4px}
${ROOT} [data-navbar]>:first-child{border-top-left-radius:5px;border-top-right-radius:5px}
${ROOT} [data-tracker-case]{padding:0 6px}
${ROOT} [data-tracker-case]>div:first-child{border-radius:5px 5px 0 0;box-shadow:0 0 0 1px ${ring}}
${ROOT} [data-tracker-case]>div:first-child>.ft2-toolbar{border-radius:5px 5px 0 0}
${ROOT} [data-tracker-case]>div:has(+[data-dock-frame]){margin-bottom:13px;border-bottom-left-radius:4px;border-bottom-right-radius:4px;${shadow}}
/* The row of docked panels clips: it reaches into the padding of the case so the cast shadows stay whole. */
${ROOT} [data-order-host]{margin:0 -6px;padding:1px 7px 15px}
${HOME},${ROOT} [data-tracker-editor]{margin-right:6px;${edge}}
/* Square children must not paint over the round corners. The instrument list keeps its own clipping child. */
${HOME}:not([data-open]){overflow:hidden}
${HOME}[data-open]>*{border-radius:5px 5px 4px 4px}
${ROOT} [data-order-host]>[data-dock-home]:last-child>[data-dock-panel]>*{margin-right:0}
${ROOT} [data-order-host]>[role=separator]:not(:hover,:active){background-color:transparent}
${ROOT} [data-status-bar]{margin:0 6px 12px;${edge}}
/* The DJ view has its gaps already: the top bar becomes a case and the regions stop clipping the cast shadow. */
${ROOT} [data-dj-view]>:first-child{margin:6px 8px 7px;${edge}}
${ROOT} [data-dj-region]{overflow:visible}
${ROOT} [data-dj-grid]{padding-bottom:13px}`;
}

/** The CSS of the panel edges under the silver look, for the day light or the night light. */
export function silverPanelCss(night: boolean): string {
  const band = (side: Side): string => `${ROOT} :is(.border-${side},.border-${side}-2)${LINE}:not(${KEEP},h1,h2,h3,h4,h5,h6)`;
  // The case (`.db303-case` with the editor's edge): the outer panel.
  const caseEdge = thickCase(night);
  // The raised section (`.db303-kb`): a box inside a panel.
  const raised = night
    ? `border-color:#000;box-shadow:0 0 0 1px #08080a,-1px -1px 2px 1px #000,1px 2px 3px ${fill(0.22)},inset 0 3px 3px -2px ${wash(0.55)},inset 3px 0 3px -2px ${wash(0.45)},inset -2px -2px 3px -1px ${fill(0.25)}`
    : 'border-color:#85787d;box-shadow:0 0 0 1px #a19da9,0 -1px 0 1px #8e8995,0 1px 0 1px #dfdee6,inset 1px 1px 0 rgba(255,255,255,.8),inset -1px -1px 0 rgba(60,52,96,.22),1px 2px 3px rgba(20,18,26,.3)';
  // The groove (`.db303-groove`): a slot cut into the panel.
  const slot = night
    ? `border-color:#000;box-shadow:inset 2px 2px 3px rgba(0,0,0,.6),inset -2px -2px 3px -1px ${fill(0.22)},-1px -1px 2px #000,1px 1px 2px ${wash(0.26)}`
    : 'border-color:#5d5257;box-shadow:inset 2px 2px 0 rgba(60,52,96,.2),inset -2px -2px 0 rgba(255,255,255,.5),0 0 0 1px #a39fac,0 -1px 0 1px #8e8995,0 1px 0 1px #e6e5ec';
  // A cut line: the dark cut, the shaded wall above it, the lit wall below it.
  const line = night ? '#000' : '#5d5257';
  const lit = night ? `2px ${wash(0.26)}` : '0 rgba(255,255,255,.6)';
  const shaded = night ? '2px #000' : '0 rgba(60,52,96,.2)';
  const cutAcross = `0 -1px ${shaded},0 1px ${lit}`;
  const cutDown = `-1px 0 ${shaded},1px 0 ${lit}`;
  const BOX = `${ROOT} :is(.border,.border-2)${LINE}:not(${KEEP})`;
  // A section inside a synth editor. Its line colour is an inline style (or an accent class), so LINE cannot see it and
  // only !important beats it. A round one is a jack or a lamp.
  const SECTION = `${ROOT} ${EDITORS} :is(.rounded,.rounded-md,.rounded-lg):is(.border,.backdrop-blur-sm):not(${LINE},.db303-editor *,${KEEP})`;
  // The same section drawn with a token border (GTUltra, the format synths): without this it only gets the thin
  // edge of BOX and looks flat next to the shared editor. A plate inside a plate keeps the thin edge.
  const PLATE_CORE = `:is(.rounded,.rounded-md,.rounded-lg).border${LINE}`;
  const PLATE = `${ROOT} ${EDITORS} ${PLATE_CORE}:not(${PLATE_CORE} *,.db303-editor *,${KEEP})`;
  // The raised section with a lower side of its own, so it stands on the case of the editor.
  // At night it is lit like the draft's case: a lit lip, the lamp spilling in from both sides and a glow on the dark
  // panel around it, so the plate does not vanish into the black.
  const section = night
    ? `border-color:#000;border-radius:4px;box-shadow:inset 1px 1px 0 ${wash(0.75)},inset 0 2px 4px -1px ${wash(0.5)},inset 16px 0 16px -12px ${wash(0.34)},inset -16px 0 16px -12px ${fill(0.32)},inset 0 -1px 0 #000,0 1px 0 ${wash(0.6)},0 3px 0 #1d1d25,0 4px 0 #0c0c10,0 0 0 1px #000,0 4px 0 1px #000,0 0 8px 1px ${wash(0.3)},2px 7px 8px rgba(0,0,0,.75)`
    : 'border-color:#85787d;border-radius:4px;box-shadow:inset 1px 1px 0 #f7f6fa,inset -1px -1px 0 #938b94,0 1px 0 #dcdce4,0 2px 0 #b9b6c2,0 3px 0 #a7a3af,0 4px 0 #877b7e,0 0 0 1px #5d5257,0 4px 0 1px #5d5257,2px 7px 6px rgba(20,18,26,.45)';
  const force = (rules: string): string => rules.replace(/;|$/g, '!important;');
  // A dialog: the shared Modal, or a bordered box that floats directly in a fixed layer.
  const DIALOG = `${ROOT} :is([data-ui=modal],[role=dialog],.fixed>:is(.border,.border-2)${LINE}:not(${KEEP.replace('[data-ui],', '')}))`;
  return `/* Panel edges: step, raised section, case, groove (silverPanelLook.ts). */
${band('b')},${ROOT} :is(.ft2-toolbar,.synth-editor-header,.synth-editor-viz-header,.synth-editor-tabs),${ROOT} ${EDITORS} .flex.border-b:not(${LINE},${KEEP}){${step('b', night)}}
${band('t')}{${step('t', night)}}
${band('r')}{${step('r', night)}}
${band('l')}{${step('l', night)}}
${ROOT} :is(h1,h2,h3,h4,h5,h6):is(.border-b,.border-b-2)${LINE}{border-bottom-color:${line};box-shadow:0 1px ${lit}}
${BOX}{${raised}}
/* No sharp corners: a box with no radius of its own gets the 2px of the draft's raised section. */
${BOX}:not([class*="rounded"]){border-radius:2px}
${BOX}:is(.rounded-lg,.rounded-xl,.rounded-2xl,.shadow-xl,.shadow-2xl,.panel,.card),${ROOT} .panel:not(${KEEP}),${DIALOG}{${caseEdge}}
/* The header and footer bands of a dialog follow the rounded corners of its case. */
${DIALOG}>:first-child{border-top-left-radius:4px;border-top-right-radius:4px}
${DIALOG}>:last-child{border-bottom-left-radius:3px;border-bottom-right-radius:3px}
${BOX}.border-dashed{${slot}}
${SECTION}{${force(section)}}
${PLATE}{${section}}
/* A bordered strip that clips its content is a window, not a section. */
${SECTION}.overflow-hidden{${force(slot)}}
/* A DJ deck keeps its own border colour (it names the deck): only the case edge is added. */
${ROOT} [data-dj-deck-drop]{${caseEdge.replace(/^border-color:[^;]+;/, '')}}
${ROOT} .h-px:is([class*="bg-dark-border"],[class*="bg-text-muted"],[class*="bg-ft2-border"],[class*="bg-accent-"]):not(${KEEP}){background-color:${line};box-shadow:${cutAcross}}
${ROOT} .w-px:is([class*="bg-dark-border"],[class*="bg-text-muted"],[class*="bg-ft2-border"]):not(${KEEP}){background-color:${line};box-shadow:${cutDown}}
${silverCaseLayoutCss(night)}`;
}

/**
 * Menus, dropdown lists and free-standing dialogs. Kept out of `silverPanelCss`, which only paints edges: these
 * rules also make a plate opaque and lay a screw layer over a dialog.
 */
export function silverPopupCss(night: boolean): string {
  const caseEdge = thickCase(night);
  // A menu or dropdown list: one solid printed plate. The row under the pointer is pressed in, never a see-through wash.
  const MENU = `${ROOT} :is([data-context-menu],[data-ui=menu])`;
  const ROW = ':is([role=menuitem],button)';
  const OFF = ':is([aria-disabled=true],:disabled)';
  const pressedRow = night
    ? `background-color:#040405!important;box-shadow:inset 0 1px 2px #000,inset 0 -1px 0 ${wash(0.26)}`
    : 'background-color:#b3b0bc!important;box-shadow:inset 0 1px 0 rgba(60,52,96,.4),inset 0 2px 2px -1px rgba(20,18,26,.3),inset 0 -1px 0 rgba(255,255,255,.65)';
  // A dialog that stands free (not a popover on its anchor) is screwed shut: a slotted head in each corner, drawn in
  // one layer over the case that takes no room and no clicks.
  const SCREWED = `${ROOT} :is([data-ui=modal],[role=dialog]:not([data-anchored-popover]),.fixed.inset-0>:is(.border,.border-2)${LINE}:not(${KEEP.replace('[data-ui],', '')}))`;
  const head = night
    ? `radial-gradient(circle closest-side,#7c7c8a 0,#34343d 60%,#000 68%,#000 82%,rgb(var(--hwl-wash-rgb)/0.4) 92%,transparent 100%)`
    : 'radial-gradient(circle closest-side,#f1f0f5 0,#a9a6b2 60%,#4a444b 68%,#141318 82%,rgba(255,255,255,.75) 92%,transparent 100%)';
  const cut = night ? '#000' : '#3a363d';
  const screw = (x: string, y: string, deg: number): string =>
    `linear-gradient(${deg}deg,transparent 38%,${cut} 38% 62%,transparent 62%) ${x} 7px ${y} 7px/5px 5px no-repeat,${head} ${x} 5px ${y} 5px/9px 9px no-repeat`;
  const screws = [screw('left', 'top', 0), screw('right', 'top', 90), screw('left', 'bottom', 90), screw('right', 'bottom', 0)].join(',');
  return `/* Menus are a printed plate, dialogs a screwed case (silverPopupCss). */
${SCREWED}:not(.absolute,.fixed,.sticky,[style*="position"]){position:relative}
${SCREWED}::after{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;border-radius:inherit;background:${screws}}
${MENU}{${caseEdge};opacity:1;-webkit-backdrop-filter:none;backdrop-filter:none}
${MENU} ${ROW}{transition:none}
${MENU} ${ROW}${OFF}{opacity:1!important;color:${night ? '#6c6c78' : '#7d7986'}!important}
${MENU} ${ROW}:not(${OFF}):is(:hover,:focus-visible,.bg-dark-bgHover){${pressedRow}}`;
}
