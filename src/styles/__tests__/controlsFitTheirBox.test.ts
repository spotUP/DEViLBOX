import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
/** The body of the first rule whose selector is exactly `selector`. */
const rule = (css: string, selector: string): string => {
  const start = css.indexOf(`${selector} {`);
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start));
};

/*
 * Owner 2026-12-25, a pixel look: "a switch that dont look great the square touches the right edge and isnt tall
 * enough". Toggle.tsx sized and moved the thumb with inline pixels worked out from its own 14 / 16 px slot; a look
 * that gives the slot another height or border (pixelGrid: 24 px high, 2 px bevel) left a 10 px thumb pushed
 * against the end. The thumb now takes its size and place from the slot, in CSS.
 */
describe('switch: the thumb follows the slot', () => {
  const css = read('src/index.css');
  const toggle = read('src/components/controls/Toggle.tsx');

  it('has no inline thumb size, travel or slot padding in the component', () => {
    expect(toggle).not.toContain('translateX');
    expect(toggle).not.toMatch(/padding:\s*1/);
    expect(toggle).not.toMatch(/height - 4/);
  });

  it('sizes the thumb from the slot height with one gap on every side', () => {
    const thumb = rule(css, '  .toggle-thumb');
    expect(thumb).toContain('margin: var(--toggle-gap)');
    expect(thumb).toContain('aspect-ratio: 1');
    expect(rule(css, '  .toggle-switch')).toMatch(/align-items: stretch;[\s\S]*padding: 0;/);
  });

  it('parks the thumb one gap from the outer end when on', () => {
    const on = rule(css, '  .toggle-on .toggle-thumb');
    expect(on).toContain('left: 100%');
    expect(on).toContain('translateX(calc(-100% - 2 * var(--toggle-gap)))');
  });

  it('gives the 24 px slot of the pixel looks room for the thumb to travel', () => {
    const slot = rule(read('src/styles/card-look.css'), '[data-format-treatments~="pixelGrid"] body .toggle-switch');
    expect(slot).toContain('width: 44px !important');
    expect(slot).toContain('--toggle-gap: 2px');
  });

  it('keeps ProTracker 2.3 from padding the slot: the gap is the thumb margin', () => {
    const slot = rule(read('src/styles/pt23-components.css'), '[data-format-treatments~="panelBevel"] .toggle-switch');
    expect(slot).not.toContain('padding');
    expect(slot).toContain('--toggle-gap: 2px');
  });
});

/* Same shot: "label overlap". A bitmap face is about 10 px per character; a squeezed knob box let its one-line label run onto the next knob. */
describe('knob label in a bitmap face', () => {
  const look = read('src/styles/card-look.css');
  const FACES = ':is([data-format-treatments~="pixelFont"], [data-format-treatments~="panelBevel"], [data-format-device])';

  it('never lets the knob box get narrower than the longest word of its label', () => {
    expect(rule(look, `${FACES} .knob-container`)).toContain('min-width: min-content !important');
  });

  it('breaks the label between words instead of running onto the neighbour', () => {
    const label = rule(look, `${FACES} .knob-label`);
    expect(label).toContain('white-space: normal');
    expect(label).toContain('text-align: center');
  });
});

/* Owner 2026-12-25: "the c64 theme uses knobs that are not pixeled". The painted knob was gated on the bevel treatments only. */
describe('painted pixel knob', () => {
  const look = read('src/styles/card-look.css');
  const GATE = ':is([data-format-treatments~="bevel"], [data-format-treatments~="panelBevel"], [data-format-treatments~="pixelGrid"]:not([data-format-treatments~="vector"]), [data-format-treatments~="dotMatrix"])';

  it('replaces the smooth knob in every pixel look, bevelled or not', () => {
    expect(rule(look, `${GATE} .knob-body svg`)).toContain('visibility: hidden');
    expect(rule(look, `${GATE} .knob-pixel`)).toContain('display: block');
    // No rule of the painted knob is left on the old, narrower gate.
    expect(look).not.toContain('[data-format-treatments~="panelBevel"]) .knob-');
  });

  it('is at least two screen pixels per painted pixel at every knob size', () => {
    const sizes = [...read('src/components/controls/Knob.tsx').matchAll(/(?:xs|sm|md|lg|xl): \{ knob: (\d+)/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThanOrEqual(4);
    for (const size of sizes) expect(Math.floor(size / 15)).toBeGreaterThanOrEqual(2);
  });
});

describe('a compact button is never narrower than its text', () => {
  const indexCss = read('src/index.css');
  const cardLook = read('src/styles/card-look.css');
  it('does not shrink in a squeezed row: its explicit min-width would let the text run over the next button', () => {
    const body = rule(indexCss, '  .btn-compact');
    expect(body).toMatch(/min-width: 18px/);
    expect(body).toMatch(/flex-shrink: 0/);
  });
  it('the pixel grid switch box holds its wider slot', () => {
    expect(rule(cardLook, '[data-format-treatments~="pixelGrid"] body .toggle-container')).toMatch(/min-width: min-content !important/);
  });
});

/* Round 2, 2026-12-25, measured in every pixel look by tools/theme-fit-check.ts. */
describe('round 2: controls stay inside their box when a look changes font or edge', () => {
  it('a small button does not shrink below its text (Settings tab "Playback Engines" was 3 px too narrow)', () => {
    const css = read('src/index.css');
    expect(rule(css, '  .btn-sm')).toMatch(/min-width: 20px/);
    expect(rule(css, '  .btn-sm:where(:not(.min-w-0, .truncate))')).toMatch(/flex-shrink: 0/);
  });

  it('the dock button strip adds its edge to the button room (2 px edge of the pixel looks pushed Hide over it)', () => {
    const header = read('src/components/layout/dock/PanelHeader.tsx');
    const shapes = header.slice(header.indexOf('const HOME_SHAPE'), header.indexOf('};', header.indexOf('const HOME_SHAPE')));
    expect(shapes.match(/box-content/g)).toHaveLength(3);
    // No size that has the 1 px edge counted in, and no fixed row height under the 24 px buttons of the pixel looks.
    expect(shapes).not.toMatch(/\[(?:61|21)px\]/);
    expect(shapes).toContain('min-h-5');
  });

  it('a select label longer than its box ends in an ellipsis inside it (cover designer "Colours" ran 30 px over)', () => {
    const select = read('src/components/common/CustomSelect.tsx');
    expect(select).toMatch(/inline-flex max-w-full[^"]*whitespace-nowrap/);
    expect(select).toContain('<span className="truncate">{selectedLabel}</span>');
    expect(select).toMatch(/ChevronDown[^>]*shrink-0/);
  });

  it('the column switches and the zoom control wrap in a narrow pattern area instead of being cut', () => {
    const bar = read('src/components/tracker/PatternBottomBar.tsx');
    const at = bar.indexOf('COLUMN_TOGGLES.filter');
    const group = bar.slice(bar.lastIndexOf('<div className="', at), at);
    expect(group.split('\n')[0]).toContain('flex-wrap');
    expect(read('src/components/tracker/PatternZoomControl.tsx')).toMatch(/'flex flex-wrap justify-end/);
  });

  it('the cover designer knob row wraps in a wide face (the Frame switch ran 2 px over its row)', () => {
    const modal = read('src/components/dialogs/coverDesigner/CoverDesignerModal.tsx');
    expect(modal).toContain('<div className="flex flex-wrap items-end justify-between gap-2 pt-1">');
  });
});

/*
 * Owner 2026-12-25, OctaMED look: the cover designer was "broken and wider than the dialog". His tab held a stylesheet
 * from before the column got its new width class. The left column was `w-full shrink-0` in a flex row, so without that
 * one class it took the whole dialog and the covers were pushed out. Without its class a grid falls back to one column.
 */
describe('a dialog column never takes the whole dialog', () => {
  const modal = read('src/components/dialogs/coverDesigner/CoverDesignerModal.tsx');
  const classes = [...modal.matchAll(/className="([^"]*)"/g)].map((m) => m[1].split(/\s+/));

  it('the cover designer has no full-width part that may not shrink', () => {
    expect(classes.filter((c) => c.includes('w-full') && (c.includes('shrink-0') || c.includes('flex-shrink-0')))).toEqual([]);
  });

  it('the cover designer body is one shrinking column unless the two-column rule applies', () => {
    const body = classes.find((c) => c.includes('overflow-y-auto') && c.includes('max-h-[70vh]')) ?? [];
    expect(body).toEqual(expect.arrayContaining(['grid', 'grid-cols-1', 'lg:grid-cols-[22rem_minmax(0,1fr)]']));
  });
});

/* Same round, Commodore 64 look: the dialog title touched its subtitle, and the covers were drawn in capitals the saved picture does not have. */
describe('dialog text and covers in an 8 px face', () => {
  const look = read('src/styles/card-look.css');
  it('leaves room between stacked lines of dialog text', () => {
    expect(rule(look, '[data-format-treatments~="pixelFont"] body [data-ui="modal"] :is(h2, h3, p)')).toContain('line-height: max(var(--ft-font-row, 12px), 12px) !important');
  });
  it('keeps the typed letter case on a drawn cover', () => {
    expect(rule(look, '[data-format-treatments~="pixelFont"] body [data-drawn-picture]')).toContain('text-transform: none');
  });
});
