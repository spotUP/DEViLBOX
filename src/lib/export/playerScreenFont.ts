/**
 * The player-screen font of thoughts/shared/design/player-ui/player-screens.html (FONT_HEX): 5x7 glyphs for
 * ASCII $20-$5F as 5 column bytes, bit 0 = top. Shared by the ROM screen builders (tools/hwplayer/assets.ts,
 * the Atari ST runner) so every native player draws the same letters as the design.
 */
export const DESIGN_FONT_HEX = [
  '0000000000','00005F0000','0007000700','147F147F14','242A7F2A12','2313086462','3649552250','0005030000',
  '001C224100','0041221C00','14083E0814','08083E0808','0050300000','0808080808','0060600000','2010080402',
  '3E5149453E','00427F4000','4261514946','2141454B31','1814127F10','2745454539','3C4A494930','0171090503',
  '3649494936','064949291E','0036360000','0056360000','0814224100','1414141414','0041221408','0201510906',
  '324979413E','7E1111117E','7F49494936','3E41414122','7F4141221C','7F49494941','7F09090901','3E4149497A',
  '7F0808087F','00417F4100','2040413F01','7F08142241','7F40404040','7F020C027F','7F0408107F','3E4141413E',
  '7F09090906','3E4151215E','7F09192946','4649494931','01017F0101','3F4040403F','1F2040201F','3F4038403F',
  '6314081463','0708700807','6151494543','007F414100','0204081020','0041417F00','0402010204','4040404040',
];

/** Design glyphs past ASCII: '{' play, '|' pause, '}' block. */
export const DESIGN_FONT_EXTRA = { play: [0x7f, 0x3e, 0x1c, 0x08, 0x00], pause: [0x7f, 0x7f, 0x00, 0x7f, 0x7f], block: [0x7f, 0x7f, 0x7f, 0x7f, 0x7f] };

/** 5 column bytes -> 8 row bytes of an 8x8 cell (bit 7 = left pixel), glyph at x offset 1 as the design draws it. */
export const glyph5 = (cols: number[]): number[] =>
  Array.from({ length: 8 }, (_, y) => cols.reduce((m, c, x) => m | (((c >> y) & 1) << (6 - x)), 0));

/** Row bytes of one design character (lowercase folds to uppercase; '{' '|' '}' = play, pause, block; others = '?'). */
export function designGlyph(ch: string): number[] {
  let c = ch.charCodeAt(0);
  if (c >= 97 && c <= 122) c -= 32;
  if (c === 123) return glyph5(DESIGN_FONT_EXTRA.play);
  if (c === 124) return glyph5(DESIGN_FONT_EXTRA.pause);
  if (c === 125) return glyph5(DESIGN_FONT_EXTRA.block);
  const h = DESIGN_FONT_HEX[c < 32 || c > 95 ? 31 : c - 32];
  return glyph5(Array.from({ length: 5 }, (_, i) => parseInt(h.slice(2 * i, 2 * i + 2), 16)));
}
