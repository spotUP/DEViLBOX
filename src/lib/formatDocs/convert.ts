/**
 * Pure text conversion for the format-docs bundler (tools/bundle-format-docs.ts):
 * encoding, AmigaGuide, HTML to plain text, and the index.json entry shape.
 */

export interface FormatDocEntry {
  title: string;
  file: string;
  source: 'hdf' | 'web' | 'derived';
  language: 'en' | 'de';
  /** Derived doc with only partial confidence; the help UI shows a label. */
  partial?: boolean;
}

/** CP437 (DOS) bytes 0x80-0xFF; TextDecoder has no CP437. */
const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»' +
  '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
  'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';

/**
 * DOS text (PC tracker specs) draws tables with CP437 box bytes 0xB0-0xDF; in ISO-8859-1 that
 * range is mostly capital accented letters, rare next to the lower-case umlauts of Amiga docs.
 */
function looksCp437(bytes: Uint8Array): boolean {
  // Amiga Latin-1 docs also use 0xB0-0xDF (bullets, superscripts, Å); only DOS docs draw
  // horizontal rules, so also require a run of 3+ line/shade/block bytes (─ ═ ░ ▒ ▓ █ ▄ ▀).
  const RULE = new Set([0xc4, 0xcd, 0xb0, 0xb1, 0xb2, 0xdb, 0xdc, 0xdf]);
  let high = 0, box = 0, run = 0, ruled = false;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 0x80) { high++; if (b >= 0xb0 && b <= 0xdf) box++; }
    run = RULE.has(b) && b === bytes[i - 1] ? run + 1 : RULE.has(b) ? 1 : 0;
    if (run >= 3) ruled = true;
  }
  return ruled && box * 2 > high;
}

/** Bytes to text: valid UTF-8 (incl. ASCII) stays, DOS box-drawing text is read as CP437, anything else as ISO-8859-1. */
export function decodeDoc(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = looksCp437(bytes)
      ? Array.from(bytes, (b) => (b < 0x80 ? String.fromCharCode(b) : CP437_HIGH[b - 0x80])).join('')
      : new TextDecoder('iso-8859-1').decode(bytes);
  }
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

/**
 * AmigaGuide by name (".guide", any case, also "X.Guide.txt") or content: an "@database" line anywhere,
 * since adapted docs put a plain-text section before it. Not "@node": texinfo uses that too.
 */
export function isAmigaGuide(name: string, text: string): boolean {
  return /\.guide(\.txt)?$/i.test(name) || /^@database\b/im.test(text);
}

/** AmigaGuide to plain text: drop @-command lines (@node, @(c), @$VER, ...), keep the label of @{"label" ...} links. */
export function stripAmigaGuide(text: string): string {
  return text
    .split('\n')
    .filter((l) => !/^@[^{\s]/.test(l))
    .map((l) => l.replace(/@\{"([^"]*)"[^}]*\}/g, '$1').replace(/@\{[^}]*\}/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', copy: '(c)', mdash: '-', ndash: '-', hellip: '...',
};

/** HTML to readable plain text; the result is only ever shown as text, never as markup. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|h[1-6]|tr|table|pre|ul|ol)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n* ')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim() + '\n';
}

export function htmlTitle(html: string): string | null {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const t = m ? htmlToText(m[1]).trim() : '';
  return t || null;
}

/** Add an entry to the index; the same file is listed once per id. */
export function addEntry(index: Record<string, FormatDocEntry[]>, id: string, e: FormatDocEntry): void {
  const list = (index[id] ??= []);
  if (!list.some((x) => x.file === e.file)) list.push(e);
}

export interface DocSection {
  title: string;
  /** Index of the heading line in `text.split('\n')`. */
  line: number;
  /** 1 for top-level (markdown `#`, `=` underline), 2 for the rest. */
  level: 1 | 2;
}

const blank = (l: string | undefined): boolean => l === undefined || l.trim() === '';
const norm = (t: string): string => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Lines outside fenced code, with their index. */
function proseLines(lines: string[]): [string, number][] {
  const out: [string, number][] = [];
  let fence = false;
  lines.forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return; }
    if (!fence) out.push([l, i]);
  });
  return out;
}

/** Underlined and markdown headings. */
function regularSections(lines: string[]): DocSection[] {
  const out: DocSection[] = [];
  for (const [l, i] of proseLines(lines)) {
    const md = /^(#{1,3})\s+(\S.*?)\s*#*$/.exec(l);
    if (md) { out.push({ title: md[2], line: i, level: md[1].length === 1 ? 1 : 2 }); continue; }
    const title = l.trim();
    const under = lines[i + 1]?.trim() ?? '';
    if (title.length < 3 || title.length > 80 || /^[-=~*_#\s]+$/.test(title) || /^\d+[-=]/.test(title)) continue;
    if (i > 0 && lines[i - 1].trim() !== '') continue;
    if (!/^(-{3,}|={3,})$/.test(under) || under.length < title.length - 2 || under.length > title.length + 4) continue;
    out.push({ title, line: i, level: under[0] === '=' ? 1 : 2 });
  }
  return out;
}

/** Dotted-leader table of contents ("Title ..... 12"): headings are the later lines repeating a TOC title. */
function tocSections(lines: string[]): DocSection[] {
  const titles = new Map<string, string>();
  let lastToc = -1;
  lines.forEach((l, i) => {
    const m = /^\s*(\S.{1,70}?)\s*(?:\.\s?){4,}\s*\d+\s*$/.exec(l);
    if (m) { titles.set(norm(m[1]), m[1].trim()); lastToc = i; }
  });
  if (titles.size < 2) return [];
  const out: DocSection[] = [];
  const seen = new Set<string>();
  for (const [l, i] of proseLines(lines)) {
    if (i <= lastToc || l.length > 80) continue;
    const key = norm(l);
    const t = titles.get(key);
    if (!t || seen.has(key) || !blank(lines[i - 1]) || !blank(lines[i + 1])) continue;
    seen.add(key);
    out.push({ title: l.trim(), line: i, level: 1 });
  }
  return out;
}

/** Numbered headings ("3.2 Effects", "Chapter 4") set apart by blank lines on both sides. */
function numberedSections(lines: string[]): DocSection[] {
  const out: DocSection[] = [];
  for (const [l, i] of proseLines(lines)) {
    const m = /^(?:(\d{1,2}(?:\.\d{1,2}){0,2})\.?|(?:Chapter|CHAPTER|Section|SECTION)\s+\d{1,2}[.:]?) ([A-Z][^.!?|\t]{2,58})$/.exec(l.trim());
    if (!m || /\s{2,}|\S\s*[,;:]$/.test(l.trim()) || m[2].split(' ').length > 7) continue;
    if (!blank(lines[i - 1]) || !blank(lines[i + 1])) continue;
    out.push({ title: l.trim(), line: i, level: m[1] && m[1].includes('.') ? 2 : 1 });
  }
  return out;
}

/** ALL-CAPS lines alone between blank lines ("SEQUENCER"), two or more words or five or more letters. */
function capsSections(lines: string[]): DocSection[] {
  const out: DocSection[] = [];
  for (const [l, i] of proseLines(lines)) {
    const t = l.trim();
    if (!/^[A-Z][A-Z0-9 &'/-]{3,48}[A-Z0-9]$/.test(t) || /\s{3,}/.test(t) || (t.match(/[A-Z]/g) ?? []).length < 5) continue;
    if (!blank(lines[i - 1]) || !blank(lines[i + 1])) continue;
    out.push({ title: t, line: i, level: 1 });
  }
  return out.length >= 3 ? out : []; // two lone capitals are too often table or code lines
}

/**
 * Sidebar sections of a plain-text doc: markdown `#` headings and underlined headings
 * (a short line after a blank line, followed by a line of `-` or `=` about as long).
 * A doc without those falls back to the first irregular style that finds two or more headings:
 * dotted-leader table of contents, numbered headings, ALL-CAPS headings (AmigaGuide `@node`
 * lines do not survive in the converted texts). Docs without two or more headings return [].
 */
export function docSections(text: string): DocSection[] {
  const lines = text.split('\n');
  for (const detect of [regularSections, tocSections, numberedSections, capsSections]) {
    const out = detect(lines);
    if (out.length >= 2) return out;
  }
  return [];
}
