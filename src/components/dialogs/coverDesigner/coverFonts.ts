/**
 * Cover designer: the one table of fonts a cover can be set in. Every font of the table is a file shipped in
 * public/fonts under an open licence. Fonts picked from Google (googleFonts.ts) join it while the page is open.
 * To add a font: put its files and its licence text in public/fonts, make sure the page has an @font-face rule
 * for the family (public/fonts/fonts.css), add one row here, and fill `widths` from
 * `swift tools/measure-cover-fonts.swift public/fonts/<file>:<weight>`.
 */

/** A font file on another server and the characters it holds, as a CSS unicode-range. */
export interface CoverFontFace { url: string; range: string }

export interface CoverFontRow {
  value: string;
  /** Full name as the Font select shows it. */
  name: string;
  /** The family name of the page's @font-face rule. */
  family: string;
  /** The weight the title is set in. */
  weight: number;
  /** File names in public/fonts. */
  files: string[];
  /** Files on another server; only a font loaded while the page is open has them. */
  faces?: CoverFontFace[];
  licence: string;
  /** Advance widths in 1/1000 em: one number when every glyph is equally wide, else ASCII 32 to 126 in order, or a text measured in the page. */
  widths: number | string | ((text: string) => number);
}

export const COVER_FONT_TABLE: CoverFontRow[] = [
  { value: 'archivo', name: 'Archivo Extra Bold', family: 'Archivo', weight: 800, files: ['Archivo-800-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: '189 314 473 625 579 984 816 263 374 374 407 649 318 333 318 302 625 625 625 625 626 625 625 625 625 625 334 334 649 649 649 612 1005 746 745 752 755 699 641 815 787 329 630 770 623 914 787 810 698 810 750 697 675 783 729 979 736 732 682 366 302 366 649 534 257 616 633 612 633 619 352 632 629 288 286 610 288 937 629 635 633 633 407 579 385 629 574 859 612 574 535 391 265 391 649' },
  { value: 'inter', name: 'Inter Bold', family: 'Inter', weight: 700, files: ['Inter-700-latin-ext.woff2', 'Inter-700-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: '237 338 552 649 655 1015 672 339 377 377 559 679 334 468 334 388 674 431 630 645 676 622 650 581 651 650 334 343 679 679 679 559 1016 747 662 740 722 607 587 751 747 281 584 719 565 932 762 770 648 777 657 655 668 732 747 1038 738 731 664 377 388 377 487 476 365 581 630 588 630 596 398 632 623 271 271 580 271 912 622 613 630 630 407 560 366 623 600 850 580 602 573 469 372 469 679' },
  { value: 'rajdhani', name: 'Rajdhani Bold', family: 'Rajdhani', weight: 700, files: ['Rajdhani-700-latin-ext.woff2', 'Rajdhani-700-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: '220 238 353 669 527 741 618 188 306 306 398 565 204 312 204 409 536 334 493 509 541 506 525 431 542 525 204 204 563 567 567 466 746 557 555 538 553 479 450 545 576 267 521 558 449 726 585 552 530 569 547 539 443 560 521 807 540 517 521 323 409 323 511 372 298 518 526 411 526 494 354 519 523 247 247 472 247 798 523 509 526 518 349 438 353 523 468 696 462 471 449 315 231 315 565' },
  { value: 'chakra-petch', name: 'Chakra Petch Bold', family: 'Chakra Petch', weight: 700, files: ['ChakraPetch-700-latin-ext.woff2', 'ChakraPetch-700-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: '272 274 460 717 637 875 662 256 348 348 349 564 238 432 238 522 652 382 574 603 579 606 622 522 638 627 232 232 614 564 614 562 835 646 670 655 688 606 576 676 698 276 580 651 561 801 697 700 646 700 675 637 584 700 650 879 652 634 592 344 537 344 657 482 240 575 600 558 602 583 400 602 594 272 287 567 262 861 592 592 602 595 409 536 414 591 510 729 528 593 498 377 264 377 586' },
  { value: 'orbitron', name: 'Orbitron Bold', family: 'Orbitron', weight: 700, files: ['Orbitron-700-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: '306 220 389 797 788 966 938 243 289 291 508 448 227 517 227 521 834 391 830 826 730 830 820 660 834 828 237 243 473 638 475 678 820 836 832 822 834 766 723 830 851 214 780 797 779 928 832 828 791 884 825 826 759 828 1003 1179 812 806 821 275 520 276 1179 828 285 694 667 695 667 692 430 683 668 222 239 646 326 978 696 692 664 664 522 686 438 695 790 1059 692 685 698 289 214 289 404' },
  { value: 'jetbrains-mono', name: 'JetBrains Mono Bold', family: 'JetBrains Mono', weight: 700, files: ['JetBrainsMono-700-latin-ext.woff2', 'JetBrainsMono-700-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: 600 },
  { value: 'ibm-plex-mono', name: 'IBM Plex Mono Semi Bold', family: 'IBM Plex Mono', weight: 600, files: ['IBMPlexMono-600-latin-ext.woff2', 'IBMPlexMono-600-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: 600 },
  { value: 'dm-mono', name: 'DM Mono Medium', family: 'DM Mono', weight: 500, files: ['DMMono-500-latin-ext.woff2', 'DMMono-500-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: 600 },
  { value: 'space-mono', name: 'Space Mono Bold', family: 'Space Mono', weight: 700, files: ['SpaceMono-700-latin-ext.woff2', 'SpaceMono-700-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: 612 },
  { value: 'share-tech-mono', name: 'Share Tech Mono', family: 'Share Tech Mono', weight: 400, files: ['ShareTechMono-400-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: 540 },
  { value: 'vt323', name: 'VT323 (terminal pixels)', family: 'VT323', weight: 400, files: ['VT323-400-latin-ext.woff2', 'VT323-400-latin.woff2'], licence: 'SIL Open Font License 1.1',
    widths: 400 },
  { value: 'press-start', name: 'Press Start 2P (arcade pixels)', family: 'PressStart2P', weight: 400, files: ['pressstart2p.ttf'], licence: 'SIL Open Font License 1.1',
    widths: 1000 },
  { value: 'topaz', name: 'Topaz (Amiga pixels)', family: 'TopazUnicode', weight: 400, files: ['topaz-unicode-ks13.ttf'], licence: 'ISC',
    widths: 500 },
  { value: 'protracker', name: 'ProTracker (pixels)', family: 'PT2', weight: 400, files: ['pt2.ttf'], licence: 'BSD 3-Clause',
    widths: 1000 },
  { value: 'protracker-big', name: 'ProTracker Big (pixels)', family: 'PT2Big', weight: 400, files: ['pt2-big.ttf'], licence: 'BSD 3-Clause',
    widths: 1000 },
  { value: 'atari-st', name: 'Atari ST (pixels)', family: 'AtariST', weight: 400, files: ['atarist.ttf'], licence: 'BSD',
    widths: 500 },
  { value: 'msx', name: 'MSX (pixels)', family: 'MSX1', weight: 400, files: ['msx.woff2'], licence: 'SIL Open Font License 1.1',
    widths: 1000 },
  { value: 'zx-spectrum', name: 'ZX Spectrum (pixels)', family: 'ZXSpectrum', weight: 400, files: ['zxspectrum.ttf'], licence: 'MIT',
    widths: 500 },
  { value: 'ibm-vga', name: 'IBM VGA 8x16 (pixels)', family: 'IbmVga8x16', weight: 400, files: ['ibm-vga-8x16.ttf'], licence: 'CC BY-SA 4.0',
    widths: 500 },
  { value: 'nec-apc3', name: 'NEC APC III (pixels)', family: 'NecApc3', weight: 400, files: ['nec-apc3.ttf'], licence: 'CC BY-SA 4.0',
    widths: 1000 },
  { value: 'fm-towns', name: 'FM Towns (pixels)', family: 'FMTowns', weight: 400, files: ['fmtowns.ttf'], licence: 'CC BY-SA 4.0',
    widths: 1000 },
  { value: 'unscii', name: 'Unscii (pixels)', family: 'Unscii8', weight: 400, files: ['unscii-8.ttf'], licence: 'Public domain (CC0)',
    widths: 1000 },
];

/** No choice made: each style sets its text in its own font. */
export const STYLE_DEFAULT_FONT = 'style';

export const COVER_FONT_OPTIONS = [{ value: STYLE_DEFAULT_FONT, label: 'Style default' }, ...COVER_FONT_TABLE.map(({ value, name }) => ({ value, label: name }))];

/** Fonts loaded while the page is open, by their design value. */
const loadedRows = new Map<string, CoverFontRow>();
export const addLoadedCoverFont = (row: CoverFontRow): void => { loadedRows.set(row.value, row); };
export const removeLoadedCoverFont = (value: string): void => { loadedRows.delete(value); };

export const coverFontRow = (value: string): CoverFontRow | undefined => COVER_FONT_TABLE.find((row) => row.value === value) ?? loadedRows.get(value);

/** The files of `faces` that hold a character of `text`. */
export function facesForText(faces: CoverFontFace[], text: string): CoverFontFace[] {
  const codes = Array.from(text, (ch) => ch.codePointAt(0) ?? 0);
  return faces.filter(({ range }) => range.split(',').some((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/i, '').split('-');
    const low = parseInt(from.replace(/\?/g, '0'), 16);
    const high = parseInt(to.replace(/\?/g, 'F'), 16);
    return codes.some((code) => code >= low && code <= high);
  }));
}

const parsed = new Map<CoverFontRow, number[]>();

/** The width of `text` set in `row` at `size`, from the measured glyph widths. A character outside the table counts as the widest glyph. */
export function textWidth(text: string, row: CoverFontRow, size: number): number {
  if (typeof row.widths === 'function') return (row.widths(text) * size) / 1000;
  if (typeof row.widths === 'number') return (Array.from(text).length * row.widths * size) / 1000;
  let table = parsed.get(row);
  if (!table) { table = row.widths.split(' ').map(Number); parsed.set(row, table); }
  const widest = Math.max(...table);
  let sum = 0;
  for (const ch of text) sum += table[(ch.codePointAt(0) ?? 0) - 32] ?? widest;
  return (sum * size) / 1000;
}

export interface FittedText { lines: string[]; size: number }

/**
 * `text` broken into at most `maxLines` lines at its spaces and set as large as fits `width` by `height`,
 * never above `maxSize`. Line height is `leading` times the size.
 */
export function fitText(text: string, row: CoverFontRow, width: number, height: number, maxSize: number, maxLines = 3, leading = 0.95): FittedText {
  const words = text.trim().split(/\s+/).filter(Boolean);
  let best: FittedText = { lines: [], size: maxSize };
  if (!words.length) return best;
  best = { lines: [], size: 0 };
  for (let count = 1; count <= Math.min(maxLines, words.length); count++) {
    // Fill each line up to an even share of the whole width, so the lines come out about equally long.
    const share = textWidth(words.join(' '), row, 1) / count;
    const lines: string[] = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && lines.length < count - 1 && textWidth(next, row, 1) > share * 1.08) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
    const widest = Math.max(...lines.map((l) => textWidth(l, row, 1)));
    const size = Math.min(maxSize, width / widest, height / (lines.length * leading));
    if (size > best.size * 1.02) best = { lines, size };
  }
  return best;
}
