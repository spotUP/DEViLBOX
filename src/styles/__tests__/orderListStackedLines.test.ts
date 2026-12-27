/**
 * SEQ-PLUS-HEADER-BORDER-TOO-THICK, second round (owner 2026-12-27: "the seq and + header/button i reported having
 * thick border still has thick borders"). Measured in the page, bevel look: the header, the row well and the add
 * button of the order list each carry a full 2 px frame and stand flush against each other and against the 4 px
 * grooves of the button rail (left) and the editor bar (above). Every shared edge was drawn twice or three times.
 * The test adds up the lines of both boxes at each shared edge, from the rules that reach them.
 */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const look = readFileSync('src/styles/card-look.css', 'utf8');
const tokens = readFileSync('src/styles/treatment-tokens.css', 'utf8');

type Side = 'top' | 'right' | 'bottom' | 'left';
const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];
const px = (value: string): number => (/^0(px)?$/.test(value) ? 0 : /^(var\(--ft-border\)|2px)$/.test(value) ? 2 : NaN);

/** Body of the rule with exactly this selector; empty when the rule does not exist (the old source). */
const block = (css: string, selector: string): string => {
  const at = css.indexOf(`\n${selector} {`);
  return at < 0 ? '' : css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
};

/** Border width of one side after the given rules, later rule wins (listed in cascade order). */
const border = (side: Side, bodies: string[]): number => {
  let width = 0;
  for (const body of bodies) {
    for (const declaration of body.split(';')) {
      const [property, value] = declaration.split(':').map((piece) => piece.trim());
      if (!value) continue;
      if (property === 'border') width = px(value.split(' ')[0]);
      else if (property === `border-${side}-width`) width = px(value);
      else if (property === 'border-width') {
        const parts = value.split(/\s+/);
        const index = { top: 0, right: 1, bottom: 2, left: 3 }[side];
        width = px(parts[index] ?? parts[index - 2] ?? parts[0]);
      }
    }
  }
  return width;
};

const BEVEL = '[data-format-treatments~="bevel"]';
const FLUSH = `${BEVEL}:not([data-format-treatments~="panelGap"], [data-format-device])`;
const hairline = (side: Side): string => block(look, `[data-format-treatments] body .border-${side[0]}`);

// The boxes, each with the rules that reach it, in cascade order.
const list = [hairline('right'), block(look, `${BEVEL} body [data-order-list][class~="border-r"]`)];
const framedPart = block(look, `${BEVEL} [data-order-list] > :is(div:first-child, button)`);
const header = [hairline('bottom'), framedPart, block(look, `${FLUSH} [data-order-host] [data-order-list] > div:first-child`)];
const addButton = [framedPart];
const well = [block(look, `${BEVEL} [data-order-list] > [data-order-rows]`), block(look, `${BEVEL} [data-order-list] > [data-order-rows][data-order-rows]`)];
const rail = [hairline('right'), block(look, `${FLUSH} [data-order-host] [data-dock-buttons="pattern-order"][class~="border-r"]`)];

/** The half a one-sided divider adds as an inset shadow beside its border (treatment-tokens.css). */
const etchShadow = (side: 'right' | 'bottom'): number => {
  const selector = side === 'right' ? ':is([class~="border-r"], [class~="border-x"])' : ':is([class~="border-b"], [class~="border-y"])';
  const body = block(tokens, `:is([data-format-treatments~="panelBevel"], [data-format-treatments~="bevel"]) ${selector}`);
  return /inset (0 -2px 0|-2px 0 0)/.test(body) ? 2 : 0;
};

it('the rules the sums are read from exist', () => {
  expect(framedPart).toContain('border: var(--ft-border) solid');
  expect(hairline('right')).toContain('border-right-width: var(--ft-border)');
  expect(etchShadow('right')).toBe(2);
  expect(etchShadow('bottom')).toBe(2);
});

it('no shared edge around the SEQ header and the + button is drawn by both boxes', () => {
  const frame = 2; // one button edge of the look
  const groove = 4; // one divider of the look: dark half and light half

  expect(border('right', header) + border('right', list), 'SEQ right: header + list divider').toBe(frame);
  expect(border('right', addButton) + border('right', list), '+ right: button + list divider').toBe(frame);
  expect(border('bottom', header) + border('top', well), 'SEQ bottom: header + well').toBe(frame);
  expect(border('bottom', well) + border('top', addButton), '+ top: well + button').toBe(frame);
  expect(border('right', rail) + etchShadow('right') + border('left', header), 'SEQ left: rail groove + header').toBe(groove);
  expect(border('right', rail) + etchShadow('right') + border('left', addButton), '+ left: rail groove + button').toBe(groove);
  // The bar above the editor row keeps its whole groove (border and inset half); the header adds nothing to it.
  expect(border('bottom', [hairline('bottom')]) + etchShadow('bottom') + border('top', header), 'SEQ top: bar groove + header').toBe(groove);
});

it('the parts keep their own frame on every edge they do not share', () => {
  expect(border('left', header)).toBe(2);
  expect(border('right', header)).toBe(2);
  expect(border('bottom', header)).toBe(2);
  for (const side of SIDES) expect(border(side, addButton), `+ ${side}`).toBe(2);
  expect(border('right', well)).toBe(2);
});

// SEQ-LIST-FRAME-TOO-THICK (owner 2026-12-27: "the fram around the sq editor is too thick"). Measured in the page: the
// row box had 2 px side borders in the sunken field colours plus the 1 px inset pair of a field, inside a panel that
// already has its edges.
it('the rows of the order list have one edge towards the grid, no field frame and no inset bevel', () => {
  const flushWell = [...well, block(look, `${FLUSH} [data-order-host] [data-order-list] > [data-order-rows]`)];
  expect(border('right', flushWell)).toBe(2);
  expect(border('left', flushWell), 'left: the rail groove is the edge').toBe(0);
  expect(border('left', well), 'with a gap around the panels the rows keep their left edge').toBe(2);
  expect(well.join('')).not.toContain('box-shadow');
  expect(framedPart).toContain('border-color: var(--ft-control-border)');
  // sibling: the instrument list keeps its sunken frame, without the extra inset line
  const instruments = block(look, `${BEVEL} [data-instrument-list]`);
  expect(instruments).toContain('border: var(--ft-border) solid');
  expect(instruments).not.toContain('box-shadow');
});

// SEQ-LIST-FRAME-OWNER-LOOK (owner 2026-12-27: "not thick but no lightsource like the others"). The rows had the raised
// colours on a box whose only own edge is the right one: every line round them was the dark one.
it('the rows of the order list are lit like the instrument list: dark at the top and left, light at the bottom and right', () => {
  /** top, right, bottom, left of a colour token of the plain bevel look, as 'light' / 'dark'. */
  const edges = (token: string): string[] => {
    const value = new RegExp(`${token}: ([^;]+);`).exec(block(tokens, BEVEL))?.[1] ?? '';
    return [...value.matchAll(/--ft-bevel-(light|dark)/g)].map((match) => match[1]);
  };
  const colourOf = (body: string): string => /border-color: var\((--ft-[a-z-]+)\)/.exec(body)?.[1] ?? '';
  const raised = edges(colourOf(framedPart));
  const sunken = edges(colourOf(well[0]));
  expect(raised).toEqual(['light', 'dark', 'dark', 'light']);
  // the four lines round the rows: header bottom, own right, add button top, own left (the rail groove where flush)
  expect([raised[2], sunken[1], raised[0], sunken[3]]).toEqual(['dark', 'light', 'light', 'dark']);
  expect(colourOf(well[0])).toBe(colourOf(block(look, `${BEVEL} [data-instrument-list]`)));
  // no line added for it: the frame is as thick as the owner passed it
  expect(well.join('')).not.toContain('box-shadow');
});

// The "+" / row-label cell right of SEQ (head of the row-number column). Measured in the page, bevel look: border-r
// 2 px plus the divider's inset half = 4 px, beside channel cells with 2 px (they are left out of the divider rule).
it('the head of the row-number column has the same single right edge as the channel cells', () => {
  const at = tokens.indexOf('):not(', tokens.indexOf('Side-border separators'));
  const leftAlone = tokens.slice(at, tokens.indexOf(') {', at));
  expect(leftAlone).toContain('[data-channel-header]');
  expect(leftAlone).toContain('[data-gutter-head]');
  // Both header rows of the pattern editor (format mode and tracker mode) mark the cell that holds the gutter head.
  const editor = readFileSync('src/components/tracker/PatternEditorCanvas.tsx', 'utf8');
  const cells = [...editor.matchAll(/<div[^>]*>\s*\{gutterHead\}/g)].map((match) => match[0]);
  expect(cells).toHaveLength(2);
  for (const cell of cells) expect(cell).toMatch(/data-gutter-head[\s\S]*border-r /);
});
