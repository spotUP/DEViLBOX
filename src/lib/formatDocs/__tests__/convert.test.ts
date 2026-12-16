import { describe, it, expect } from 'vitest';
import { decodeDoc, isAmigaGuide, stripAmigaGuide, htmlToText, addEntry, type FormatDocEntry } from '../convert';

describe('format docs conversion', () => {
  it('reads ISO-8859-1 as UTF-8 text and leaves valid UTF-8 alone', () => {
    expect(decodeDoc(Uint8Array.from([0x42, 0xe4, 0x72]))).toBe('Bär');
    expect(decodeDoc(new TextEncoder().encode('Bär\r\n'))).toBe('Bär\n');
  });
  it('reads DOS box-drawing text as CP437', () => {
    expect(decodeDoc(Uint8Array.from([0xda, 0xc4, 0xc4, 0xc4, 0xbf, 0x0a, 0xb3, 0x41, 0x82, 0xb3]))).toBe('┌───┐\n│Aé│');
    // Amiga Latin-1 bullets and superscripts sit in the same byte range but draw no rules
    expect(decodeDoc(Uint8Array.from([0xb7, 0x20, 0x41, 0xb9, 0xb2, 0x20, 0xc5]))).toBe('· A¹² Å');
    expect(decodeDoc(Uint8Array.from([0xdc, 0x62, 0x65, 0x72, 0x20, 0xe4]))).toBe('Über ä');
  });
  it('strips AmigaGuide commands', () => {
    const t = stripAmigaGuide('@database x\n@node main "Main"\nSee @{"the page" link page2} now\n@endnode');
    expect(t).toBe('See the page now');
  });
  it('finds and strips AmigaGuide after a prepended plain-text section', () => {
    const src = 'Tracker in DEViLBOX\n===\n\nMail me @ home.\n\n@database x\n@(c) "Copyright 1995"\n@$VER: X.guide 1.0\n@{"Intro" link intro}';
    expect(isAmigaGuide('X.Guide.txt', 'plain')).toBe(true);
    expect(isAmigaGuide('Formats.guide.txt', 'plain')).toBe(true);
    expect(isAmigaGuide('notes.txt', src)).toBe(true);
    expect(isAmigaGuide('sc68.txt', '@c texinfo\n@node Top')).toBe(false);
    expect(stripAmigaGuide(src)).toBe('Tracker in DEViLBOX\n===\n\nMail me @ home.\n\nIntro');
  });
  it('turns html into text without markup', () => {
    expect(htmlToText('<head><title>t</title></head><p>a &amp; b &#228;</p><script>x()</script><b>c</b>')).toBe('a & b ä\nc\n');
  });
  it('lists a file once per id', () => {
    const idx: Record<string, FormatDocEntry[]> = {};
    const e: FormatDocEntry = { title: 'T', file: 'a.txt', source: 'hdf', language: 'en' };
    addEntry(idx, 'x', e); addEntry(idx, 'x', e);
    expect(idx.x).toHaveLength(1);
  });
});
