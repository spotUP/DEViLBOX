/**
 * Static parts of the Atari ST player screen (platform `st` of thoughts/shared/design/player-ui/player-screens.html:
 * 320x200 low res, 16 colours, 40x25 cells, 3 YM2149 bars). Built here like the C64 screen (c64Prg.ts c64Screen);
 * the runner (sndhPrgStub.s) animates only the time, the bars and the scroller. Layout of the returned block, which
 * the runner's PAL / DIG / TOP / BOT / STRIP offsets mirror:
 *   palette (16 words) | digits 0-9 (8 row bytes each) | rows 0-3 planar | rows 21-23 planar | scroll strip (8 x stripLen).
 */
import { designGlyph } from '../playerScreenFont';

/** Design roles (TOK, then the Game Gear 4-bit step every platform starts from), in runner colour order. */
const ROLES = ['#1a1a1a', '#f0f0f0', '#a0a0a0', '#f59e0b', '#b45309', '#22d3ee', '#ef4444', '#383838'];
const BG = 0, TEXT = 1, DIM = 2, BAR = 3, TIME = 5, LOGO = 6, RULE = 7;
const W = 320, COLS = 40, LINE = 160;

/** Design q(): channel to `bits` and back to 8 bits. */
const q = (c: number, bits: number) => { const L = (1 << bits) - 1; return Math.round(Math.round(c / 255 * L) * 255 / L); };

/** ST palette word $0RGB, 3 bits a channel (design qpal(3) over the 4-bit roles). Also right on an STE: its 4th bit is the LSB. */
export function stPalette(): number[] {
  const out = new Array(16).fill(0);
  ROLES.forEach((hex, i) => {
    const [r, g, b] = [1, 3, 5].map((k) => Math.round(q(q(parseInt(hex.slice(k, k + 2), 16), 4), 3) / 255 * 7));
    out[i] = (r << 8) | (g << 4) | b;
  });
  return out;
}

export interface StScreenMeta { title: string; author: string; song: number; songs: number; message: string }

/** Rows `row0`..`row0 + rows - 1` of an indexed 320-wide image as ST planar bytes (4 interleaved planes, 160 bytes a line). */
function planar(px: Uint8Array, row0: number, rows: number): Uint8Array {
  const out = new Uint8Array(rows * 8 * LINE);
  for (let y = 0; y < rows * 8; y++) for (let g = 0; g < 20; g++) for (let p = 0; p < 4; p++) {
    let w = 0;
    for (let i = 0; i < 16; i++) w |= ((px[(row0 * 8 + y) * W + g * 16 + i] >> p) & 1) << (15 - i);
    const o = y * LINE + g * 8 + p * 2;
    out[o] = w >> 8; out[o + 1] = w & 0xff;
  }
  return out;
}

/** The screen data block for the runner, and the scroll strip geometry it needs. */
export function buildStScreen(meta: StScreenMeta): { data: Uint8Array; stripLen: number; wrapPx: number } {
  const px = new Uint8Array(W * 200).fill(BG);
  const text = (col: number, row: number, s: string, c: number) => {
    for (let i = 0; i < s.length; i++) designGlyph(s[i]).forEach((bits, y) => {
      for (let x = 0; x < 8; x++) if (bits & (0x80 >> x)) px[(row * 8 + y) * W + (col + i) * 8 + x] = c;
    });
  };
  const rule = (row: number) => px.fill(RULE, (row * 8 + 3) * W + 8, (row * 8 + 3) * W + W - 8);
  // Design layout(), m 0, mx 1, n 3: bw 4, bx 14.
  text(1, 0, 'DEVILBOX', LOGO);
  text(10, 0, meta.title.slice(0, 29), TEXT);
  text(1, 1, ('BY ' + meta.author).slice(0, COLS - 2), DIM);
  text(1, 2, 'YM2149', BAR);
  text(COLS - 1 - 8, 2, 'ATARI ST', DIM);
  rule(3);
  for (let i = 0; i < 3; i++) text(14 + i * 4 + 1, 21, String(i + 1), DIM);
  text(1, 22, '{ 00:00', TIME);
  const sng = `SONG ${meta.song}/${meta.songs}`;
  text(COLS - 1 - sng.length, 22, sng, TEXT);
  rule(23);

  // Scroll strip, 1 bit a pixel: byte 0 = the last message character (under the left margin), then the message,
  // then its start again so a 320-pixel window read at any offset below the wrap stays inside the strip.
  const msg = meta.message || ' ';
  const n = msg.length;
  let full = msg;
  while (full.length < n + 41) full += msg;
  const chars = msg[n - 1] + full.slice(0, n + 41);
  const stripLen = chars.length;
  const strip = new Uint8Array(8 * stripLen);
  for (let i = 0; i < stripLen; i++) designGlyph(chars[i]).forEach((bits, y) => { strip[y * stripLen + i] = bits; });

  const pal = stPalette();
  const data = new Uint8Array(32 + 80 + 5120 + 3840 + strip.length);
  pal.forEach((w, i) => { data[2 * i] = w >> 8; data[2 * i + 1] = w & 0xff; });
  for (let d = 0; d < 10; d++) data.set(designGlyph(String(d)), 32 + d * 8);
  data.set(planar(px, 0, 4), 112);
  data.set(planar(px, 21, 3), 112 + 5120);
  data.set(strip, 112 + 5120 + 3840);
  return { data, stripLen, wrapPx: n * 8 };
}
