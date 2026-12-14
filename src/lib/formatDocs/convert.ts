/**
 * Pure text conversion for the format-docs bundler (tools/bundle-format-docs.ts):
 * encoding, AmigaGuide, HTML to plain text, and the index.json entry shape.
 */

export interface FormatDocEntry {
  title: string;
  file: string;
  source: 'hdf' | 'web';
  language: 'en' | 'de';
}

/** Bytes to text: valid UTF-8 (incl. ASCII) stays, anything else is read as ISO-8859-1. */
export function decodeDoc(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('iso-8859-1').decode(bytes);
  }
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

/** AmigaGuide to plain text: drop @-command lines, keep the label of @{"label" ...} links. */
export function stripAmigaGuide(text: string): string {
  return text
    .split('\n')
    .filter((l) => !/^@[A-Za-z]+/.test(l))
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
